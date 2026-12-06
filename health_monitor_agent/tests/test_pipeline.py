"""Test pipeline 2 lớp, fallback và cấu hình gọi Gemini (không cần API key)."""

from __future__ import annotations

import json
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from agent.config import Settings, TrendConfig
from agent.gemini_agent import GeminiHealthAgent, GeminiAgentError, genai
from agent.pipeline import HealthMonitorPipeline
from agent.schemas import (
    HealthCheckResult,
    MealEntry,
    MedicationEntry,
    MetricAlert,
    NurseLog,
    Patient,
    Reading,
)


def make_patient() -> Patient:
    return Patient.model_validate(
        {
            "patient_id": "P001",
            "full_name": "Bệnh nhân test",
            "age": 78,
            "nguong_ca_nhan": {
                "heart_rate_bpm": {
                    "label": "Nhịp tim",
                    "unit": "bpm",
                    "min": 55,
                    "max": 100,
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


def make_reading(metrics: dict[str, float]) -> Reading:
    return Reading(
        reading_id="R001",
        patient_id="P001",
        timestamp=datetime(2026, 12, 3, 8, 0, tzinfo=timezone.utc),
        metrics=metrics,
    )


def make_settings(*, exceedance_trigger_count: int = 3) -> Settings:
    return Settings(
        model="test-model",
        temperature=0.0,
        seed=42,
        max_output_tokens=512,
        max_retries=0,
        history_limit=5,
        exceedance_trigger_count=exceedance_trigger_count,
        nurse_log_lookback_hours=12,
        trend=TrendConfig(enabled=True, window=3, min_relative_change=0.05),
        log_path=Path("unused.jsonl"),
    )


class PipelineRoutingTests(unittest.TestCase):
    def setUp(self) -> None:
        self.patient = make_patient()
        self.pipeline = HealthMonitorPipeline(make_settings())

    def test_normal_reading_skips_ai(self) -> None:
        with patch.object(
            GeminiHealthAgent, "available", new=property(lambda self: True)
        ), patch.object(self.pipeline.gemini, "analyze") as analyze:
            result = self.pipeline.evaluate(
                self.patient,
                make_reading({"heart_rate_bpm": 80, "spo2_percent": 97}),
            )

        analyze.assert_not_called()
        self.assertEqual(result.engine, "rules_only")
        self.assertFalse(result.ai_called)
        self.assertIsNone(result.model)

    def test_accumulated_three_exceedances_triggers_ai_and_resets(self) -> None:
        ai_result = HealthCheckResult(
            is_exceeded=True,
            overall_severity="CRITICAL",
            should_alert=True,
            monitoring_action="ALERT",
            alerts=[],
            predicted_risks=["Nguy cơ cơn tăng nhịp tim / thiếu oxy máu"],
            caregiver_message="Cảnh báo Care Manager và bác sĩ kiểm tra ngay.",
        )
        nurse_logs = [
            NurseLog(
                log_id="N001",
                patient_id="P001",
                timestamp=datetime(2026, 12, 3, 7, 30, tzinfo=timezone.utc),
                medications=[MedicationEntry(name="Amlodipine", dose="5mg")],
                meals=[MealEntry(name="Cháo thịt bằm")],
            )
        ]

        with patch.object(
            GeminiHealthAgent, "available", new=property(lambda self: True)
        ), patch.object(
            self.pipeline.gemini,
            "analyze",
            return_value=(ai_result, {"total_token_count": 10}, 12.5),
        ) as analyze:
            # Lần 1 & 2 vượt ngưỡng -> chưa gọi AI.
            r1 = self.pipeline.evaluate(
                self.patient, make_reading({"heart_rate_bpm": 115}), nurse_logs=nurse_logs
            )
            r2 = self.pipeline.evaluate(
                self.patient, make_reading({"heart_rate_bpm": 118}), nurse_logs=nurse_logs
            )
            self.assertFalse(r1.ai_called)
            self.assertFalse(r2.ai_called)
            self.assertEqual(r2.rule_result.accumulated_exceedances, 2)
            analyze.assert_not_called()

            # Lần 3 vượt ngưỡng -> gọi AI và reset bộ đếm về 0.
            r3 = self.pipeline.evaluate(
                self.patient,
                make_reading({"heart_rate_bpm": 125, "spo2_percent": 86}),
                nurse_logs=nurse_logs,
            )
            analyze.assert_called_once()
            self.assertEqual(r3.engine, "gemini")
            self.assertTrue(r3.ai_called)
            self.assertEqual(r3.health_check.overall_severity, "CRITICAL")
            self.assertTrue(r3.health_check.should_alert)
            self.assertEqual(
                r3.health_check.predicted_risks,
                ["Nguy cơ cơn tăng nhịp tim / thiếu oxy máu"],
            )

            # Lần 4 vượt ngưỡng lại bắt đầu đếm từ 1 -> chưa gọi AI lại.
            r4 = self.pipeline.evaluate(
                self.patient, make_reading({"heart_rate_bpm": 120}), nurse_logs=nurse_logs
            )
            self.assertFalse(r4.ai_called)
            self.assertEqual(r4.rule_result.accumulated_exceedances, 1)
            analyze.assert_called_once()

    def test_ai_failure_falls_back_to_rules(self) -> None:
        pipeline = HealthMonitorPipeline(make_settings(exceedance_trigger_count=1))
        with patch.object(
            GeminiHealthAgent, "available", new=property(lambda self: True)
        ), patch.object(
            pipeline.gemini,
            "analyze",
            side_effect=GeminiAgentError("quota hết"),
        ):
            result = pipeline.evaluate(
                self.patient,
                make_reading({"heart_rate_bpm": 125, "spo2_percent": 86}),
            )

        self.assertEqual(result.engine, "fallback_rules")
        self.assertFalse(result.ai_called)
        self.assertIn("quota hết", result.ai_error or "")
        self.assertEqual(result.health_check.overall_severity, "WARNING")

    def test_missing_key_falls_back_to_rules(self) -> None:
        pipeline = HealthMonitorPipeline(make_settings(exceedance_trigger_count=1))
        with patch.object(
            GeminiHealthAgent, "available", new=property(lambda self: False)
        ):
            result = pipeline.evaluate(
                self.patient,
                make_reading({"heart_rate_bpm": 125}),
            )

        self.assertEqual(result.engine, "fallback_rules")
        self.assertFalse(result.ai_called)
        self.assertIn("GEMINI_API_KEY", result.ai_error or "")

    def test_use_ai_false_only_runs_layer_one(self) -> None:
        pipeline = HealthMonitorPipeline(
            make_settings(exceedance_trigger_count=1), use_ai=False
        )
        result = pipeline.evaluate(
            self.patient, make_reading({"heart_rate_bpm": 125})
        )
        self.assertEqual(result.engine, "rules_only_forced")
        self.assertFalse(result.ai_called)


@unittest.skipIf(genai is None, "chưa cài google-genai")
class GeminiRequestConfigTests(unittest.TestCase):
    def test_analyze_builds_structured_request_without_tools(self) -> None:
        captured: dict = {}

        ai_result = HealthCheckResult(
            is_exceeded=True,
            overall_severity="CRITICAL",
            alerts=[
                MetricAlert(
                    metric_name="heart_rate_bpm",
                    measured_value=125,
                    allowed_range="55–100 bpm",
                    status="CRITICAL",
                )
            ],
            caregiver_message="Nhịp tim 125 bpm vượt ngưỡng, cần báo bác sĩ.",
        )

        class FakeModels:
            def generate_content(self, **kwargs):
                captured.update(kwargs)
                return SimpleNamespace(
                    text=ai_result.model_dump_json(),
                    usage_metadata={
                        "prompt_token_count": 100,
                        "candidates_token_count": 50,
                        "total_token_count": 150,
                    },
                )

        agent = GeminiHealthAgent(
            "test-model",
            temperature=0.0,
            seed=42,
            max_output_tokens=512,
            max_retries=0,
        )
        agent._client = SimpleNamespace(models=FakeModels())

        patient = make_patient()
        from agent.rules import evaluate_thresholds

        reading = make_reading({"heart_rate_bpm": 125})
        rule_result = evaluate_thresholds(
            patient, reading, exceedance_trigger_count=1
        )
        nurse_logs = [
            NurseLog(
                log_id="N001",
                patient_id="P001",
                timestamp=datetime(2026, 12, 3, 7, 30, tzinfo=timezone.utc),
                medications=[MedicationEntry(name="Amlodipine", dose="5mg")],
                meals=[MealEntry(name="Cháo thịt bằm")],
            )
        ]
        result, usage, latency_ms = agent.analyze(
            patient, reading, [], rule_result, nurse_logs=nurse_logs
        )

        self.assertEqual(result.overall_severity, "CRITICAL")
        self.assertEqual(usage["total_token_count"], 150)
        self.assertGreaterEqual(latency_ms, 0.0)

        self.assertEqual(captured["model"], "test-model")
        config = captured["config"]
        self.assertEqual(config.temperature, 0.0)
        self.assertEqual(config.seed, 42)
        self.assertEqual(config.max_output_tokens, 512)
        self.assertEqual(config.response_mime_type, "application/json")
        self.assertIs(config.response_schema, HealthCheckResult)
        # Không truyền tools -> Gemini không có Google Search/Internet.
        self.assertFalse(getattr(config, "tools", None))
        self.assertIn("KHÔNG", config.system_instruction)

        payload = json.loads(captured["contents"])
        self.assertIn("nguong_ca_nhan", payload["benh_nhan"])
        self.assertNotIn("ho_ten", payload["benh_nhan"])
        self.assertEqual(payload["du_lieu_iot_hien_tai"]["heart_rate_bpm"], 125)
        self.assertTrue(payload["ket_qua_lop_1"]["any_trigger"])
        self.assertEqual(len(payload["nhat_ky_dieu_duong"]), 1)
        self.assertEqual(
            payload["nhat_ky_dieu_duong"][0]["thuoc_da_uong"][0]["name"],
            "Amlodipine",
        )
        self.assertEqual(
            payload["nhat_ky_dieu_duong"][0]["mon_an"][0]["name"],
            "Cháo thịt bằm",
        )


if __name__ == "__main__":
    unittest.main()
