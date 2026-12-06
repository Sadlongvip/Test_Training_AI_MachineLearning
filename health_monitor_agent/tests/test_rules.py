"""Test Lớp 1 và guardrail (không cần gọi Gemini)."""

from __future__ import annotations

import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from agent.guardrails import apply_guardrails
from agent.rules import evaluate_thresholds
from agent.schemas import (
    HealthCheckResult,
    MetricAlert,
    Patient,
    Reading,
)


def make_patient(
    thresholds: dict | None = None,
    *,
    patient_id: str = "P001",
) -> Patient:
    return Patient.model_validate(
        {
            "patient_id": patient_id,
            "full_name": "Bệnh nhân test",
            "age": 78,
            "nguong_ca_nhan": thresholds
            or {
                "heart_rate_bpm": {
                    "label": "Nhịp tim",
                    "unit": "bpm",
                    "min": 55,
                    "max": 100,
                    "critical_min": 40,
                    "critical_max": 120,
                },
                "spo2_percent": {
                    "label": "SpO2",
                    "unit": "%",
                    "min": 90,
                    "critical_min": 88,
                },
            },
        }
    )


def make_reading(
    metrics: dict[str, float],
    *,
    reading_id: str = "R001",
    hour: int = 9,
    patient_id: str = "P001",
) -> Reading:
    return Reading(
        reading_id=reading_id,
        patient_id=patient_id,
        timestamp=datetime(2026, 12, 3, hour, 0, tzinfo=timezone.utc),
        metrics=metrics,
    )


class RuleEngineTests(unittest.TestCase):
    def test_normal_reading_does_not_trigger(self) -> None:
        result = evaluate_thresholds(
            make_patient(),
            make_reading({"heart_rate_bpm": 80, "spo2_percent": 97}),
        )
        self.assertFalse(result.any_trigger)
        self.assertEqual(result.max_status, "NORMAL")
        self.assertTrue(all(f.status == "NORMAL" for f in result.findings))

    def test_layer1_never_outputs_critical(self) -> None:
        warning = evaluate_thresholds(
            make_patient(),
            make_reading({"heart_rate_bpm": 112, "spo2_percent": 89}),
            exceedance_trigger_count=1,
        )
        self.assertTrue(warning.any_trigger)
        self.assertEqual(warning.max_status, "WARNING")

        # Dù vượt critical_max/critical_min, Lớp 1 vẫn chỉ báo WARNING để AI tự quyết định CRITICAL.
        severe = evaluate_thresholds(
            make_patient(),
            make_reading({"heart_rate_bpm": 125, "spo2_percent": 86}),
            exceedance_trigger_count=1,
        )
        self.assertEqual(severe.max_status, "WARNING")
        statuses = {f.metric_name: f.status for f in severe.findings}
        self.assertEqual(statuses["heart_rate_bpm"], "WARNING")
        self.assertEqual(statuses["spo2_percent"], "WARNING")

    def test_accumulated_three_exceedances_required_to_trigger(self) -> None:
        patient = make_patient()
        r1 = evaluate_thresholds(
            patient,
            make_reading({"heart_rate_bpm": 112}, reading_id="R1"),
            prior_exceedances=0,
            exceedance_trigger_count=3,
        )
        self.assertEqual(r1.accumulated_exceedances, 1)
        self.assertFalse(r1.any_trigger)

        # Lượt bình thường giữ nguyên số lần tích lũy.
        r_ok = evaluate_thresholds(
            patient,
            make_reading({"heart_rate_bpm": 80}, reading_id="R2"),
            prior_exceedances=r1.accumulated_exceedances,
            exceedance_trigger_count=3,
        )
        self.assertEqual(r_ok.accumulated_exceedances, 1)
        self.assertFalse(r_ok.any_trigger)

        r2 = evaluate_thresholds(
            patient,
            make_reading({"heart_rate_bpm": 115}, reading_id="R3"),
            prior_exceedances=r_ok.accumulated_exceedances,
            exceedance_trigger_count=3,
        )
        self.assertEqual(r2.accumulated_exceedances, 2)
        self.assertFalse(r2.any_trigger)

        r3 = evaluate_thresholds(
            patient,
            make_reading({"heart_rate_bpm": 125}, reading_id="R4"),
            prior_exceedances=r2.accumulated_exceedances,
            exceedance_trigger_count=3,
        )
        self.assertEqual(r3.accumulated_exceedances, 3)
        self.assertTrue(r3.any_trigger)

    def test_personalized_copd_threshold(self) -> None:
        normal_patient = make_patient(
            {
                "spo2_percent": {
                    "label": "SpO2",
                    "unit": "%",
                    "min": 90,
                    "critical_min": 88,
                }
            }
        )
        copd_patient = make_patient(
            {
                "spo2_percent": {
                    "label": "SpO2",
                    "unit": "%",
                    "min": 88,
                    "critical_min": 85,
                }
            },
            patient_id="P002",
        )
        reading = make_reading({"spo2_percent": 89})

        normal_result = evaluate_thresholds(normal_patient, reading)
        copd_result = evaluate_thresholds(copd_patient, reading)

        self.assertEqual(normal_result.findings[0].status, "WARNING")
        self.assertEqual(copd_result.findings[0].status, "NORMAL")

    def test_unknown_threshold(self) -> None:
        result = evaluate_thresholds(
            make_patient(),
            make_reading({"respiratory_rate_rpm": 22}),
        )
        self.assertFalse(result.any_trigger)
        self.assertEqual(result.max_status, "NORMAL")
        self.assertEqual(result.findings[0].status, "UNKNOWN_THRESHOLD")
        self.assertIn("respiratory_rate_rpm", result.unknown_metrics)

    def test_trend_detection(self) -> None:
        patient = make_patient()
        history = [
            make_reading({"heart_rate_bpm": 72}, reading_id="R001", hour=7),
            make_reading({"heart_rate_bpm": 88}, reading_id="R002", hour=8),
        ]
        current = make_reading(
            {"heart_rate_bpm": 97}, reading_id="R003", hour=9
        )

        result = evaluate_thresholds(
            patient, current, history, exceedance_trigger_count=1
        )

        self.assertFalse(result.any_trigger)
        self.assertEqual(result.max_status, "WARNING")
        self.assertFalse(result.threshold_exceeded)
        finding = result.findings[0]
        self.assertEqual(finding.status, "WARNING")
        self.assertFalse(finding.exceeds_threshold)
        self.assertEqual(finding.trend, "rising")
        self.assertIn("tăng liên tục", finding.reason)

    def test_trend_only_is_not_is_exceeded(self) -> None:
        from agent.pipeline import build_rule_only_result

        patient = make_patient()
        history = [
            make_reading({"heart_rate_bpm": 72}, reading_id="R001", hour=7),
            make_reading({"heart_rate_bpm": 88}, reading_id="R002", hour=8),
        ]
        current = make_reading(
            {"heart_rate_bpm": 97}, reading_id="R003", hour=9
        )
        rule_result = evaluate_thresholds(patient, current, history)
        final = build_rule_only_result(rule_result)

        self.assertEqual(final.overall_severity, "WARNING")
        self.assertFalse(final.is_exceeded)
        self.assertEqual(final.alerts[0].status, "WARNING")

class GuardrailTests(unittest.TestCase):
    def setUp(self) -> None:
        self.patient = make_patient()
        self.reading = make_reading(
            {"heart_rate_bpm": 125, "spo2_percent": 86}
        )
        self.rule_result = evaluate_thresholds(
            self.patient, self.reading, exceedance_trigger_count=1
        )

    def test_ai_cannot_downgrade_warning_and_critical_forces_alert(self) -> None:
        ai_result = HealthCheckResult(
            is_exceeded=False,
            overall_severity="NORMAL",
            should_alert=False,
            monitoring_action="NO_ACTION",
            alerts=[],
            predicted_risks=["Nguy cơ rối loạn nhịp tim"],
            caregiver_message="",
        )
        final, notes = apply_guardrails(ai_result, self.rule_result)

        self.assertEqual(final.overall_severity, "WARNING")
        self.assertTrue(final.is_exceeded)
        self.assertEqual(len(final.alerts), 2)
        self.assertEqual(final.predicted_risks, ["Nguy cơ rối loạn nhịp tim"])
        self.assertTrue(final.caregiver_message)
        self.assertTrue(notes)

        # Nếu AI chọn CRITICAL nhưng quên bật should_alert -> guardrail tự bật.
        critical_ai = HealthCheckResult(
            is_exceeded=True,
            overall_severity="CRITICAL",
            should_alert=False,
            monitoring_action="MONITOR",
            alerts=[],
            predicted_risks=["Suy hô hấp cấp"],
            caregiver_message="Cần báo bác sĩ ngay.",
        )
        final_crit, _ = apply_guardrails(critical_ai, self.rule_result)
        self.assertEqual(final_crit.overall_severity, "CRITICAL")
        self.assertTrue(final_crit.should_alert)
        self.assertEqual(final_crit.monitoring_action, "ALERT")

    def test_ai_cannot_downgrade_metric_status(self) -> None:
        ai_result = HealthCheckResult(
            is_exceeded=True,
            overall_severity="CRITICAL",
            should_alert=True,
            monitoring_action="ALERT",
            alerts=[
                MetricAlert(
                    metric_name="heart_rate_bpm",
                    measured_value=125,
                    allowed_range="55–100 bpm",
                    status="NORMAL",
                )
            ],
            caregiver_message="Cần theo dõi.",
        )
        final, notes = apply_guardrails(ai_result, self.rule_result)

        statuses = {alert.metric_name: alert.status for alert in final.alerts}
        self.assertEqual(statuses["heart_rate_bpm"], "WARNING")
        self.assertEqual(statuses["spo2_percent"], "WARNING")
        self.assertTrue(any("Chuẩn hóa trạng thái" in note for note in notes))

    def test_normal_metric_is_not_an_alert(self) -> None:
        reading = make_reading(
            {"heart_rate_bpm": 80, "spo2_percent": 89}
        )
        rule_result = evaluate_thresholds(self.patient, reading)
        ai_result = HealthCheckResult(
            is_exceeded=False,
            overall_severity="WARNING",
            alerts=[
                MetricAlert(
                    metric_name="heart_rate_bpm",
                    measured_value=80,
                    allowed_range="55–100 bpm",
                    status="NORMAL",
                ),
                MetricAlert(
                    metric_name="spo2_percent",
                    measured_value=89,
                    allowed_range="≥ 90 %",
                    status="WARNING",
                ),
            ],
            caregiver_message="SpO2 thấp.",
        )
        final, notes = apply_guardrails(ai_result, rule_result)

        names = {alert.metric_name for alert in final.alerts}
        self.assertNotIn("heart_rate_bpm", names)
        self.assertIn("spo2_percent", names)
        self.assertTrue(any("NORMAL" in note for note in notes))

    def test_ai_cannot_invent_metric(self) -> None:
        ai_result = HealthCheckResult(
            is_exceeded=True,
            overall_severity="CRITICAL",
            alerts=[
                MetricAlert(
                    metric_name="glucose_mgdl",
                    measured_value=250,
                    allowed_range="70–140 mg/dL",
                    status="CRITICAL",
                )
            ],
            caregiver_message="Đường huyết cao.",
        )
        final, notes = apply_guardrails(ai_result, self.rule_result)

        names = {alert.metric_name for alert in final.alerts}
        self.assertNotIn("glucose_mgdl", names)
        self.assertIn("heart_rate_bpm", names)
        self.assertIn("spo2_percent", names)
        self.assertTrue(any("không có trong dữ liệu đo" in note for note in notes))


if __name__ == "__main__":
    unittest.main()
