"""CLI cho agent giám sát chỉ số sinh tồn người cao tuổi.

Ví dụ:
    python main.py
    python main.py --patient-id P001
    python main.py --no-ai
    python main.py --readings data/readings.csv
    python main.py --require-ai
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from dataclasses import replace
from pathlib import Path

from agent.config import PROJECT_ROOT, Settings
from agent.loaders import (
    index_patients,
    load_nurse_logs,
    load_patients,
    load_readings,
    sort_readings,
)
from agent.notifier import (
    AlertLogger,
    print_disclaimer,
    print_result,
    print_summary,
)
from agent.pipeline import HealthMonitorPipeline
from agent.schemas import Reading


def configure_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Agent 2 lớp giám sát chỉ số sinh tồn: Lớp 1 so sánh ngưỡng "
            "deterministic, Lớp 2 dùng Gemini khi có bất thường."
        )
    )
    parser.add_argument(
        "--config",
        default=str(PROJECT_ROOT / "config.json"),
        help="Đường dẫn config.json (mặc định: config.json).",
    )
    parser.add_argument(
        "--patients",
        default=str(PROJECT_ROOT / "data" / "patients.json"),
        help="File JSON hồ sơ bệnh nhân + ngưỡng cá nhân.",
    )
    parser.add_argument(
        "--readings",
        default=str(PROJECT_ROOT / "data" / "readings.json"),
        help="File JSON/CSV các lượt đo.",
    )
    parser.add_argument(
        "--nurse-logs",
        default=str(PROJECT_ROOT / "data" / "nurse_logs.json"),
        help="File JSON nhật ký điều dưỡng (thuốc đã uống, món đã ăn).",
    )
    parser.add_argument(
        "--patient-id",
        default=None,
        help="Chỉ xử lý một bệnh nhân, ví dụ P001.",
    )
    parser.add_argument(
        "--no-ai",
        action="store_true",
        help="Chỉ chạy Lớp 1, không gọi Gemini.",
    )
    parser.add_argument(
        "--require-ai",
        action="store_true",
        help="Trả mã lỗi nếu có lượt đo cần AI nhưng không gọi được Gemini.",
    )
    parser.add_argument(
        "--model",
        default=None,
        help="Ghi đè model Gemini, ví dụ gemini-3.8-flash.",
    )
    parser.add_argument(
        "--log-path",
        default=None,
        help="Ghi đè đường dẫn log JSONL.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="In JSONL (mỗi lượt một dòng) ra stdout thay vì báo cáo.",
    )
    return parser


def run(args: argparse.Namespace) -> int:
    settings = Settings.load(args.config)
    if args.model:
        settings = replace(settings, model=args.model)
    if args.log_path:
        settings = replace(settings, log_path=Path(args.log_path).resolve())

    patients = load_patients(Path(args.patients))
    patient_map = index_patients(patients)
    readings = load_readings(Path(args.readings))
    nurse_logs = load_nurse_logs(Path(args.nurse_logs), missing_ok=True)

    if args.patient_id:
        if args.patient_id not in patient_map:
            raise ValueError(f"Không tìm thấy bệnh nhân: {args.patient_id}")
        readings = [
            reading
            for reading in readings
            if reading.patient_id == args.patient_id
        ]

    if not readings:
        raise ValueError("Không có lượt đo nào để xử lý.")

    unknown_patients = sorted(
        {reading.patient_id for reading in readings} - set(patient_map)
    )
    if unknown_patients:
        raise ValueError(
            "Lượt đo tham chiếu bệnh nhân không tồn tại: "
            + ", ".join(unknown_patients)
        )

    readings = sort_readings(readings)
    pipeline = HealthMonitorPipeline(settings, use_ai=not args.no_ai)
    logger = AlertLogger(settings.log_path)

    if args.json:
        # Giữ stdout sạch để pipe/sang chương trình khác; lời nhắc y tế
        # vẫn hiện ra trên stderr.
        print_disclaimer(file=sys.stderr)
    else:
        print_disclaimer()
        print(
            f"[Cấu hình] model={settings.model} | "
            f"AI={'bật' if not args.no_ai else 'tắt'} | "
            f"log={settings.log_path}"
        )
        print(
            f"[Dữ liệu] {len(patient_map)} bệnh nhân | "
            f"{len(readings)} lượt đo | "
            f"{len(nurse_logs)} nhật ký điều dưỡng | "
            f"ngưỡng gọi AI={settings.exceedance_trigger_count} lần tích lũy"
        )

    results = []
    history_by_patient: dict[str, list[Reading]] = defaultdict(list)

    for reading in readings:
        patient = patient_map[reading.patient_id]
        history = history_by_patient[reading.patient_id]
        result = pipeline.evaluate(
            patient, reading, history, nurse_logs=nurse_logs
        )
        results.append(result)

        log_path = logger.log(result)
        if args.json:
            # JSONL: mỗi lượt đo là một dòng JSON độc lập.
            print(
                json.dumps(
                    result.model_dump(mode="json"),
                    ensure_ascii=False,
                )
            )
        else:
            print_result(result, log_path)

        history.append(reading)

    if not args.json:
        print_summary(results)

    if args.require_ai:
        missing_ai = [
            result
            for result in results
            if result.rule_result.any_trigger and result.engine != "gemini"
        ]
        if missing_ai:
            print(
                "[LỖI] --require-ai được bật nhưng có lượt đo cần AI mà không "
                "gọi được Gemini: "
                + ", ".join(result.reading_id for result in missing_ai),
                file=sys.stderr,
            )
            return 1

    return 0


def main(argv: list[str] | None = None) -> int:
    configure_utf8()
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return run(args)
    except (FileNotFoundError, ValueError, json.JSONDecodeError) as exc:
        print(f"[LỖI] {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
