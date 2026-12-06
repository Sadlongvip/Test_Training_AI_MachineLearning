"""Test đọc JSON/CSV và nhóm lượt đo theo bệnh nhân."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from agent.loaders import (
    filter_recent_nurse_logs,
    group_readings_by_patient,
    load_nurse_logs,
    load_patients,
    load_readings,
)


PATIENT = {
    "patient_id": "P001",
    "full_name": "Nguyễn Văn A",
    "age": 78,
    "nguong_ca_nhan": {
        "heart_rate_bpm": {"label": "Nhịp tim", "unit": "bpm", "min": 55, "max": 100}
    },
}


class LoaderTests(unittest.TestCase):
    def test_load_patients_json(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "patients.json"
            path.write_text(
                json.dumps([PATIENT], ensure_ascii=False), encoding="utf-8"
            )
            patients = load_patients(path)
            self.assertEqual(len(patients), 1)
            self.assertEqual(patients[0].patient_id, "P001")
            self.assertIn("heart_rate_bpm", patients[0].thresholds)

    def test_load_readings_csv(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "readings.csv"
            path.write_text(
                "reading_id,patient_id,timestamp,heart_rate_bpm,spo2_percent\n"
                "R001,P001,2026-12-03T07:00:00+07:00,80,97\n"
                "R002,P001,2026-12-03T08:00:00+07:00,85,96\n",
                encoding="utf-8",
            )
            readings = load_readings(path)
            self.assertEqual(len(readings), 2)
            self.assertEqual(readings[0].metrics["heart_rate_bpm"], 80.0)
            self.assertEqual(readings[1].metrics["spo2_percent"], 96.0)

    def test_group_readings_by_patient_sorts_and_separates(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "readings.json"
            path.write_text(
                json.dumps(
                    [
                        {
                            "reading_id": "R002",
                            "patient_id": "P001",
                            "timestamp": "2026-12-03T09:00:00+07:00",
                            "metrics": {"heart_rate_bpm": 90},
                        },
                        {
                            "reading_id": "R003",
                            "patient_id": "P002",
                            "timestamp": "2026-12-03T07:30:00+07:00",
                            "metrics": {"heart_rate_bpm": 70},
                        },
                        {
                            "reading_id": "R001",
                            "patient_id": "P001",
                            "timestamp": "2026-12-03T08:00:00+07:00",
                            "metrics": {"heart_rate_bpm": 80},
                        },
                    ]
                ),
                encoding="utf-8",
            )
            readings = load_readings(path)
            grouped = group_readings_by_patient(readings)

            self.assertEqual([r.reading_id for r in grouped["P001"]], ["R001", "R002"])
            self.assertEqual([r.reading_id for r in grouped["P002"]], ["R003"])

    def test_duplicate_reading_id_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "readings.json"
            path.write_text(
                json.dumps(
                    [
                        {
                            "reading_id": "R001",
                            "patient_id": "P001",
                            "timestamp": "2026-12-03T08:00:00+07:00",
                            "metrics": {"heart_rate_bpm": 80},
                        },
                        {
                            "reading_id": "R001",
                            "patient_id": "P001",
                            "timestamp": "2026-12-03T09:00:00+07:00",
                            "metrics": {"heart_rate_bpm": 90},
                        },
                    ]
                ),
                encoding="utf-8",
            )
            readings = load_readings(path)
            with self.assertRaises(ValueError):
                group_readings_by_patient(readings)

    def test_load_and_filter_nurse_logs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "nurse_logs.json"
            path.write_text(
                json.dumps(
                    [
                        {
                            "log_id": "N001",
                            "patient_id": "P001",
                            "timestamp": "2026-12-03T07:00:00+07:00",
                            "medications": [{"name": "Amlodipine", "dose": "5mg"}],
                            "meals": [{"name": "Cháo thịt bằm"}],
                        },
                        {
                            "log_id": "N002",
                            "patient_id": "P002",
                            "timestamp": "2026-12-03T07:30:00+07:00",
                            "medications": [],
                            "meals": [{"name": "Sữa ấm"}],
                        },
                    ],
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            logs = load_nurse_logs(path)
            self.assertEqual(len(logs), 2)
            recent_p1 = filter_recent_nurse_logs(
                logs,
                "P001",
                datetime.fromisoformat("2026-12-03T09:00:00+07:00"),
                lookback_hours=12,
            )
            self.assertEqual(len(recent_p1), 1)
            self.assertEqual(recent_p1[0].medications[0].name, "Amlodipine")
            self.assertEqual(recent_p1[0].meals[0].name, "Cháo thịt bằm")


if __name__ == "__main__":
    unittest.main()
