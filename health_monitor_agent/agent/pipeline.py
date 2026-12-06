"""Pipeline 2 lớp: Lớp 1 deterministic -> Lớp 2 Gemini (chỉ khi cần)."""

from __future__ import annotations

import time
from collections.abc import Sequence

from .config import Settings
from .gemini_agent import GeminiHealthAgent
from .guardrails import apply_guardrails
from .loaders import filter_recent_nurse_logs
from .messages import build_rules_message
from .rules import evaluate_thresholds
from .schemas import (
    AgentResult,
    HealthCheckResult,
    MetricAlert,
    NurseLog,
    Patient,
    Reading,
    RuleEngineResult,
)


def build_rule_only_result(rule_result: RuleEngineResult) -> HealthCheckResult:
    """Tạo kết quả cuối cùng chỉ từ Lớp 1 (không có AI)."""
    alerts = [
        MetricAlert(
            metric_name=finding.metric_name,
            measured_value=finding.measured_value,
            allowed_range=finding.allowed_range,
            status=finding.status,
        )
        for finding in rule_result.findings
        if finding.status != "NORMAL"
    ]
    return HealthCheckResult(
        is_exceeded=rule_result.threshold_exceeded,
        overall_severity=rule_result.max_status,
        should_alert=False,
        monitoring_action=(
            "MONITOR" if rule_result.threshold_exceeded else "NO_ACTION"
        ),
        alerts=alerts,
        predicted_risks=[],
        caregiver_message=build_rules_message(rule_result),
    )


class HealthMonitorPipeline:
    def __init__(self, settings: Settings, *, use_ai: bool = True) -> None:
        self.settings = settings
        self.use_ai = use_ai
        self._pending_exceedances: dict[str, int] = {}
        self.gemini = GeminiHealthAgent(
            model=settings.model,
            temperature=settings.temperature,
            seed=settings.seed,
            max_output_tokens=settings.max_output_tokens,
            max_retries=settings.max_retries,
            history_limit=settings.history_limit,
        )

    def evaluate(
        self,
        patient: Patient,
        reading: Reading,
        history: Sequence[Reading] = (),
        nurse_logs: Sequence[NurseLog] = (),
    ) -> AgentResult:
        started = time.perf_counter()

        prior_exceedances = self._pending_exceedances.get(patient.patient_id, 0)
        rule_result = evaluate_thresholds(
            patient,
            reading,
            history,
            trend_enabled=self.settings.trend.enabled,
            trend_window=self.settings.trend.window,
            min_relative_change=self.settings.trend.min_relative_change,
            prior_exceedances=prior_exceedances,
            exceedance_trigger_count=self.settings.exceedance_trigger_count,
        )
        self._pending_exceedances[patient.patient_id] = (
            rule_result.accumulated_exceedances
        )

        ai_called = False
        ai_error: str | None = None
        guardrails_applied: list[str] = []
        usage: dict[str, int] = {}
        model: str | None = None
        ai_latency_ms = 0.0

        if not rule_result.any_trigger:
            # Chưa đủ số lần vượt ngưỡng tích lũy -> không gọi Gemini.
            health_check = build_rule_only_result(rule_result)
            engine = "rules_only"
        elif not self.use_ai:
            health_check = build_rule_only_result(rule_result)
            engine = "rules_only_forced"
            ai_error = "Đã tắt AI bằng tùy chọn --no-ai."
        elif not self.gemini.available:
            health_check = build_rule_only_result(rule_result)
            engine = "fallback_rules"
            ai_error = (
                "Chưa cấu hình GEMINI_API_KEY/GOOGLE_API_KEY; "
                "đang dùng kết quả Lớp 1."
            )
        else:
            model = self.gemini.model
            recent_nurse_logs = filter_recent_nurse_logs(
                list(nurse_logs),
                patient.patient_id,
                reading.timestamp,
                self.settings.nurse_log_lookback_hours,
            )
            try:
                ai_result, usage, ai_latency_ms = self.gemini.analyze(
                    patient,
                    reading,
                    history,
                    rule_result,
                    nurse_logs=recent_nurse_logs,
                )
                health_check, guardrails_applied = apply_guardrails(
                    ai_result, rule_result
                )
                engine = "gemini"
                ai_called = True
                # Đã được AI xử lý xong -> đặt lại bộ đếm tích lũy cho chu kỳ mới.
                self._pending_exceedances[patient.patient_id] = 0
            except Exception as exc:
                health_check = build_rule_only_result(rule_result)
                engine = "fallback_rules"
                ai_error = str(exc)

        total_latency_ms = (time.perf_counter() - started) * 1000

        return AgentResult(
            patient_id=patient.patient_id,
            patient_name=patient.full_name,
            reading_id=reading.reading_id,
            timestamp=reading.timestamp,
            rule_result=rule_result,
            health_check=health_check,
            engine=engine,  # type: ignore[arg-type]
            model=model,
            ai_called=ai_called,
            ai_error=ai_error,
            guardrails_applied=guardrails_applied,
            latency_ms=round(total_latency_ms, 2),
            ai_latency_ms=round(ai_latency_ms, 2),
            usage=usage,
        )
