"""Lớp 1: so sánh ngưỡng deterministic, không gọi AI, không ảo giác."""

from __future__ import annotations

from collections.abc import Sequence

from .formatting import fmt_num, format_allowed_range
from .schemas import (
    MetricStatus,
    Patient,
    Reading,
    RuleEngineResult,
    RuleFinding,
    Threshold,
)

# Nhãn hiển thị cho các chỉ số phổ biến khi bệnh nhân chưa có ngưỡng cấu hình.
DEFAULT_LABELS = {
    "heart_rate_bpm": "Nhịp tim",
    "spo2_percent": "SpO2",
    "systolic_bp_mmhg": "Huyết áp tâm thu",
    "diastolic_bp_mmhg": "Huyết áp tâm trương",
    "temperature_c": "Nhiệt độ",
    "respiratory_rate_rpm": "Nhịp thở",
}


def _status_for_value(
    value: float, threshold: Threshold
) -> tuple[MetricStatus, str]:
    """So sánh một giá trị với ngưỡng cá nhân ở Lớp 1.

    Lớp 1 chỉ xác định có vượt ngưỡng hay không (WARNING/NORMAL);
    việc phân mức nguy kịch (CRITICAL) do Lớp 2 (AI) quyết định.
    """
    if not threshold.has_bounds:
        return (
            "UNKNOWN_THRESHOLD",
            "Chưa cấu hình ngưỡng cá nhân cho chỉ số này.",
        )

    label = threshold.label or "Chỉ số"
    unit = f" {threshold.unit}" if threshold.unit else ""

    if threshold.critical_min is not None and value < threshold.critical_min:
        return (
            "WARNING",
            f"{label} {fmt_num(value)}{unit} thấp hơn ngưỡng tối thiểu "
            f"{fmt_num(threshold.critical_min)}{unit}.",
        )
    if threshold.critical_max is not None and value > threshold.critical_max:
        return (
            "WARNING",
            f"{label} {fmt_num(value)}{unit} cao hơn ngưỡng tối đa "
            f"{fmt_num(threshold.critical_max)}{unit}.",
        )
    if threshold.min is not None and value < threshold.min:
        return (
            "WARNING",
            f"{label} {fmt_num(value)}{unit} thấp hơn ngưỡng an toàn tối thiểu "
            f"{fmt_num(threshold.min)}{unit}.",
        )
    if threshold.max is not None and value > threshold.max:
        return (
            "WARNING",
            f"{label} {fmt_num(value)}{unit} cao hơn ngưỡng an toàn tối đa "
            f"{fmt_num(threshold.max)}{unit}.",
        )
    return (
        "NORMAL",
        f"{label} {fmt_num(value)}{unit} trong ngưỡng an toàn.",
    )


def _detect_trend(
    metric_name: str,
    values: Sequence[float],
    threshold: Threshold,
    window: int,
    min_relative_change: float,
) -> tuple[str | None, str | None]:
    """Phát hiện chuỗi tăng/giảm liên tục tiến gần ngưỡng.

    Đây là heuristic deterministic, không dùng kiến thức y khoa bên ngoài.
    """
    if window < 2 or len(values) < window:
        return None, None

    recent = list(values[-window:])
    rising = all(b > a for a, b in zip(recent, recent[1:]))
    falling = all(b < a for a, b in zip(recent, recent[1:]))
    if not rising and not falling:
        return None, None

    direction = "rising" if rising else "falling"
    bound = threshold.max if rising else threshold.min
    if bound is None:
        bound = threshold.critical_max if rising else threshold.critical_min
    if bound is None:
        # Không có ngưỡng theo hướng biến động thì không coi là xu hướng xấu.
        return None, None

    first, last = recent[0], recent[-1]
    relative_change = abs(last - first) / max(abs(first), 1e-9)
    if relative_change < min_relative_change:
        return None, None

    label = threshold.label or metric_name
    unit = f" {threshold.unit}" if threshold.unit else ""
    arrow = " → ".join(fmt_num(value) for value in recent)
    trend_text = "tăng" if rising else "giảm"
    bound_text = "tối đa" if rising else "tối thiểu"

    if rising and last > bound:
        position = f"đã vượt ngưỡng {bound_text} {fmt_num(bound)}{unit}"
    elif falling and last < bound:
        position = f"đã xuống dưới ngưỡng {bound_text} {fmt_num(bound)}{unit}"
    else:
        position = f"tiến gần ngưỡng {bound_text} {fmt_num(bound)}{unit}"

    reason = (
        f"{label} {trend_text} liên tục {window} lần ({arrow}{unit}), "
        f"{position}."
    )
    return direction, reason


def _history_values(history: Sequence[Reading]) -> dict[str, list[float]]:
    values: dict[str, list[float]] = {}
    for reading in history:
        for metric_name, value in reading.metrics.items():
            values.setdefault(metric_name, []).append(value)
    return values


def evaluate_thresholds(
    patient: Patient,
    reading: Reading,
    history: Sequence[Reading] = (),
    *,
    trend_enabled: bool = True,
    trend_window: int = 3,
    min_relative_change: float = 0.05,
    prior_exceedances: int = 0,
    exceedance_trigger_count: int = 3,
) -> RuleEngineResult:
    """Chạy toàn bộ Lớp 1 cho một lượt đo."""
    history_by_metric = _history_values(history)
    findings: list[RuleFinding] = []
    unknown_metrics: list[str] = []
    trigger_reasons: list[str] = []

    for metric_name, value in reading.metrics.items():
        threshold = patient.thresholds.get(metric_name)
        if threshold is None or not threshold.has_bounds:
            label = (
                threshold.label
                if threshold and threshold.label
                else DEFAULT_LABELS.get(metric_name, metric_name)
            )
            unit = threshold.unit if threshold else ""
            finding = RuleFinding(
                metric_name=metric_name,
                label=label,
                measured_value=value,
                unit=unit,
                allowed_range="Chưa cấu hình ngưỡng",
                status="UNKNOWN_THRESHOLD",
                reason="Chưa cấu hình ngưỡng cá nhân cho chỉ số này.",
            )
            findings.append(finding)
            unknown_metrics.append(metric_name)
            continue

        status, reason = _status_for_value(value, threshold)
        exceeds_threshold = status in ("WARNING", "CRITICAL")
        trend: str | None = None

        if trend_enabled:
            series = history_by_metric.get(metric_name, []) + [value]
            trend, trend_reason = _detect_trend(
                metric_name,
                series,
                threshold,
                trend_window,
                min_relative_change,
            )
            if trend_reason:
                if status == "NORMAL":
                    status = "WARNING"
                    reason = trend_reason
                else:
                    reason = f"{reason} {trend_reason}"

        finding = RuleFinding(
            metric_name=metric_name,
            label=threshold.label or metric_name,
            measured_value=value,
            unit=threshold.unit,
            allowed_range=format_allowed_range(threshold),
            status=status,
            reason=reason,
            trend=trend,
            exceeds_threshold=exceeds_threshold,
        )
        findings.append(finding)

        if status in ("WARNING", "CRITICAL"):
            trigger_reasons.append(reason)

    statuses = [finding.status for finding in findings]
    max_status = "WARNING" if "WARNING" in statuses else "NORMAL"
    threshold_exceeded = any(finding.exceeds_threshold for finding in findings)
    accumulated_exceedances = prior_exceedances + (1 if threshold_exceeded else 0)
    any_trigger = accumulated_exceedances >= exceedance_trigger_count

    return RuleEngineResult(
        patient_id=patient.patient_id,
        reading_id=reading.reading_id,
        any_trigger=any_trigger,
        max_status=max_status,
        findings=findings,
        unknown_metrics=unknown_metrics,
        trigger_reasons=trigger_reasons,
        threshold_exceeded=threshold_exceeded,
        accumulated_exceedances=accumulated_exceedances,
        exceedance_trigger_count=exceedance_trigger_count,
    )
