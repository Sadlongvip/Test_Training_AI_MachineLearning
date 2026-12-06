"""Đọc dữ liệu bệnh nhân và lượt đo từ JSON/CSV."""

from __future__ import annotations

import csv
import json
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from .schemas import NurseLog, Patient, Reading

CSV_META_COLUMNS = {"reading_id", "patient_id", "timestamp", "device_id", "source", "note"}


def _load_json(path: Path) -> Any:
    if not path.exists():
        raise FileNotFoundError(f"Không tìm thấy file: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def _as_list(data: Any, key: str) -> list[Any]:
    if isinstance(data, dict):
        if key in data:
            data = data[key]
        else:
            data = [data]
    if not isinstance(data, list):
        raise ValueError(f"Dữ liệu phải là một object hoặc một mảng {key}.")
    return data


def load_patients(path: str | Path) -> list[Patient]:
    """Đọc danh sách bệnh nhân từ JSON."""
    path = Path(path)
    items = _as_list(_load_json(path), "patients")
    patients = [Patient.model_validate(item) for item in items]
    if not patients:
        raise ValueError("File bệnh nhân không có dữ liệu.")
    return patients


def _load_readings_csv(path: Path) -> list[Reading]:
    readings: list[Reading] = []
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        fieldnames = set(reader.fieldnames or [])
        missing = {"reading_id", "patient_id", "timestamp"} - fieldnames
        if missing:
            raise ValueError(
                "File CSV thiếu cột bắt buộc: " + ", ".join(sorted(missing))
            )

        for line_no, row in enumerate(reader, start=2):
            metrics: dict[str, float] = {}
            for column, raw_value in row.items():
                if not column or column in CSV_META_COLUMNS:
                    continue
                text = (raw_value or "").strip()
                if not text:
                    continue
                try:
                    metrics[column] = float(text)
                except ValueError as exc:
                    raise ValueError(
                        f"Dòng {line_no}: cột '{column}' không phải số: {text!r}"
                    ) from exc

            readings.append(
                Reading.model_validate(
                    {
                        "reading_id": (row.get("reading_id") or "").strip(),
                        "patient_id": (row.get("patient_id") or "").strip(),
                        "timestamp": (row.get("timestamp") or "").strip(),
                        "metrics": metrics,
                    }
                )
            )
    return readings


def load_readings(path: str | Path) -> list[Reading]:
    """Đọc lượt đo từ JSON hoặc CSV (tự nhận theo đuôi file)."""
    path = Path(path)
    if path.suffix.lower() == ".csv":
        if not path.exists():
            raise FileNotFoundError(f"Không tìm thấy file: {path}")
        return _load_readings_csv(path)

    items = _as_list(_load_json(path), "readings")
    readings = [Reading.model_validate(item) for item in items]
    if not readings:
        raise ValueError("File lượt đo không có dữ liệu.")
    return readings


def index_patients(patients: list[Patient]) -> dict[str, Patient]:
    result: dict[str, Patient] = {}
    for patient in patients:
        if patient.patient_id in result:
            raise ValueError(f"Trùng patient_id: {patient.patient_id}")
        result[patient.patient_id] = patient
    return result


def group_readings_by_patient(
    readings: list[Reading],
) -> dict[str, list[Reading]]:
    grouped: dict[str, list[Reading]] = defaultdict(list)
    seen: set[str] = set()
    for reading in readings:
        if reading.reading_id in seen:
            raise ValueError(f"Trùng reading_id: {reading.reading_id}")
        seen.add(reading.reading_id)
        grouped[reading.patient_id].append(reading)

    for patient_readings in grouped.values():
        patient_readings.sort(key=lambda item: item.timestamp)
    return dict(grouped)


def load_nurse_logs(path: str | Path, *, missing_ok: bool = True) -> list[NurseLog]:
    """Đọc nhật ký điều dưỡng (thuốc đã uống, món đã ăn) từ file JSON riêng."""
    path = Path(path)
    if not path.exists():
        if missing_ok:
            return []
        raise FileNotFoundError(f"Không tìm thấy file nhật ký điều dưỡng: {path}")

    items = _as_list(_load_json(path), "nurse_logs")
    logs = [NurseLog.model_validate(item) for item in items]
    logs.sort(key=lambda item: item.timestamp)
    return logs


def filter_recent_nurse_logs(
    nurse_logs: list[NurseLog],
    patient_id: str,
    up_to: datetime,
    lookback_hours: int = 12,
) -> list[NurseLog]:
    """Lấy các ghi nhận của điều dưỡng cho một bệnh nhân trong cửa sổ thời gian trước lượt đo."""
    if not nurse_logs:
        return []
    lower_bound = up_to - timedelta(hours=lookback_hours)
    matched = [
        log
        for log in nurse_logs
        if log.patient_id == patient_id and lower_bound <= log.timestamp <= up_to
    ]
    matched.sort(key=lambda item: item.timestamp)
    return matched


def sort_readings(readings: list[Reading]) -> list[Reading]:
    return sorted(readings, key=lambda item: item.timestamp)
