"""In kết quả ra console và ghi log JSONL."""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import TextIO

from .formatting import fmt_num
from .schemas import DISCLAIMER, AgentResult

_SEVERITY_LABEL = {
    "NORMAL": "BÌNH THƯỜNG",
    "WARNING": "CẢNH BÁO",
    "CRITICAL": "NGUY HIỂM",
}

_ENGINE_LABEL = {
    "gemini": "Gemini",
    "rules_only": "chỉ Lớp 1 (không cần AI)",
    "rules_only_forced": "chỉ Lớp 1 (--no-ai)",
    "fallback_rules": "dự phòng Lớp 1",
}


class AlertLogger:
    def __init__(self, path: Path) -> None:
        self.path = path

    def log(self, result: AgentResult) -> Path:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        record = result.model_dump(mode="json")
        # Không ghi họ tên bệnh nhân vào log để giảm rò rỉ dữ liệu y tế.
        record.pop("patient_name", None)
        record["logged_at"] = datetime.now(timezone.utc).isoformat()
        with self.path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
        return self.path


def _print_rule_findings(result: AgentResult) -> None:
    rule = result.rule_result
    print(
        f"[Lớp 1] {_SEVERITY_LABEL[rule.max_status]} "
        f"(vượt ngưỡng tích lũy: {rule.accumulated_exceedances}/{rule.exceedance_trigger_count} | "
        f"{len(rule.findings)} chỉ số, {len(rule.unknown_metrics)} chưa có ngưỡng)"
    )
    for finding in rule.findings:
        unit = f" {finding.unit}" if finding.unit else ""
        trend = ""
        if finding.trend == "rising":
            trend = " [xu hướng tăng]"
        elif finding.trend == "falling":
            trend = " [xu hướng giảm]"
        if finding.status == "UNKNOWN_THRESHOLD":
            range_text = "chưa cấu hình ngưỡng cá nhân"
        else:
            range_text = f"ngưỡng {finding.allowed_range}"
        print(
            f"  - {finding.label}: {fmt_num(finding.measured_value)}{unit} "
            f"| {finding.status} | {range_text}{trend}"
        )
        if finding.status in ("WARNING", "CRITICAL"):
            print(f"    lý do: {finding.reason}")


def _print_ai_layer(result: AgentResult, log_path: Path) -> None:
    health = result.health_check
    severity = _SEVERITY_LABEL[health.overall_severity]

    if result.engine == "gemini":
        model = result.model or "?"
        tokens = ""
        if result.usage.get("total_token_count") is not None:
            tokens = f" | tokens={result.usage['total_token_count']}"
        print(
            f"[Lớp 2 - Gemini] {severity} | action={health.monitoring_action} | "
            f"alert={'CÓ' if health.should_alert else 'KHÔNG'} | "
            f"model={model} | {result.ai_latency_ms:.0f} ms{tokens}"
        )
        if health.predicted_risks:
            print("  Dự đoán nguy cơ (tham khảo):")
            for risk in health.predicted_risks:
                print(f"    * {risk}")
        print(f"  Thông báo bác sĩ / Care Manager: {health.caregiver_message}")
    elif result.engine == "rules_only":
        print(
            "[Lớp 2] Bỏ qua vì chưa đủ số lần vượt ngưỡng tích lũy "
            "(tiết kiệm chi phí, không gọi API)."
        )
        print(f"  Thông báo: {health.caregiver_message}")
    elif result.engine == "rules_only_forced":
        print("[Lớp 2] Đã tắt AI theo tùy chọn --no-ai.")
        print(f"  Dùng kết quả Lớp 1: {health.caregiver_message}")
    else:
        reason = result.ai_error or "không rõ lý do"
        print(f"[Lớp 2] Không dùng được Gemini ({reason})")
        print(f"  Dùng kết quả Lớp 1: {health.caregiver_message}")

    if result.guardrails_applied:
        print("[Guardrail]")
        for note in result.guardrails_applied:
            print(f"  - {note}")

    print(f"[Log] {log_path}")


def print_result(result: AgentResult, log_path: Path) -> None:
    print("=" * 78)
    print(
        f"Bệnh nhân: {result.patient_name} ({result.patient_id}) | "
        f"lượt đo: {result.reading_id} | {result.timestamp.isoformat()}"
    )
    _print_rule_findings(result)
    _print_ai_layer(result, log_path)
    print(
        f"Tổng thời gian xử lý: {result.latency_ms:.0f} ms | "
        f"engine: {_ENGINE_LABEL[result.engine]}"
    )


def print_summary(results: list[AgentResult]) -> None:
    if not results:
        print("Không có lượt đo nào được đánh giá.")
        return

    counts = {"NORMAL": 0, "WARNING": 0, "CRITICAL": 0}
    engines = {
        "gemini": 0,
        "rules_only": 0,
        "rules_only_forced": 0,
        "fallback_rules": 0,
    }
    for result in results:
        counts[result.health_check.overall_severity] += 1
        engines[result.engine] += 1

    print("=" * 78)
    print("TỔNG KẾT")
    print(
        f"  Đã đánh giá {len(results)} lượt đo | "
        f"NGUY HIỂM: {counts['CRITICAL']} | "
        f"CẢNH BÁO: {counts['WARNING']} | "
        f"BÌNH THƯỜNG: {counts['NORMAL']}"
    )
    print(
        f"  Gemini: {engines['gemini']} | "
        f"chỉ Lớp 1: {engines['rules_only']} | "
        f"tắt AI: {engines['rules_only_forced']} | "
        f"dự phòng: {engines['fallback_rules']}"
    )
    print("=" * 78)


def print_disclaimer(file: TextIO | None = None) -> None:
    print(f"[Lưu ý] {DISCLAIMER}", file=file or sys.stdout)
