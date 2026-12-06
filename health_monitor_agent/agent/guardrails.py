"""Guardrail tất định sau khi Gemini trả kết quả.

Mục tiêu: không cho AI hạ mức nguy hiểm, không bịa chỉ số, không bỏ sót cảnh
báo mà Lớp 1 đã phát hiện.
"""

from __future__ import annotations

from .messages import build_rules_message
from .schemas import (
    HealthCheckResult,
    MetricAlert,
    OverallSeverity,
    RuleEngineResult,
)

_SEVERITY_RANK: dict[OverallSeverity, int] = {
    "NORMAL": 0,
    "WARNING": 1,
    "CRITICAL": 2,
}
_STATUS_RANK = {
    "NORMAL": 0,
    "UNKNOWN_THRESHOLD": 0,
    "WARNING": 1,
    "CRITICAL": 2,
}


def _max_severity(
    left: OverallSeverity, right: OverallSeverity
) -> OverallSeverity:
    return left if _SEVERITY_RANK[left] >= _SEVERITY_RANK[right] else right


def apply_guardrails(
    ai_result: HealthCheckResult,
    rule_result: RuleEngineResult,
) -> tuple[HealthCheckResult, list[str]]:
    """Chuẩn hóa kết quả AI theo kết quả Lớp 1.

    Trả về (kết quả đã chuẩn hóa, danh sách ghi chú guardrail).
    """
    notes: list[str] = []
    rule_by_metric = {
        finding.metric_name: finding for finding in rule_result.findings
    }

    normalized_alerts: list[MetricAlert] = []
    for alert in ai_result.alerts:
        finding = rule_by_metric.get(alert.metric_name)
        if finding is None:
            notes.append(
                f"Bỏ cảnh báo cho chỉ số không có trong dữ liệu đo: "
                f"{alert.metric_name}"
            )
            continue

        if finding.status == "NORMAL":
            # `alerts` chỉ dành cho chỉ số bất thường; NORMAL đã có trong
            # phần findings của Lớp 1.
            notes.append(
                f"Bỏ cảnh báo NORMAL không cần thiết: {finding.metric_name}"
            )
            continue

        if alert.status != finding.status:
            notes.append(
                f"Chuẩn hóa trạng thái {finding.metric_name}: "
                f"AI={alert.status} -> Lớp 1={finding.status}"
            )
        if abs(alert.measured_value - finding.measured_value) > 1e-6:
            notes.append(
                f"Chuẩn hóa giá trị {finding.metric_name} theo dữ liệu IoT."
            )
        if alert.allowed_range != finding.allowed_range:
            notes.append(
                f"Chuẩn hóa ngưỡng {finding.metric_name} theo hồ sơ bệnh nhân."
            )

        normalized_alerts.append(
            MetricAlert(
                metric_name=finding.metric_name,
                measured_value=finding.measured_value,
                allowed_range=finding.allowed_range,
                status=finding.status,
            )
        )

    present = {alert.metric_name for alert in normalized_alerts}
    for finding in rule_result.findings:
        if finding.status != "NORMAL" and finding.metric_name not in present:
            normalized_alerts.append(
                MetricAlert(
                    metric_name=finding.metric_name,
                    measured_value=finding.measured_value,
                    allowed_range=finding.allowed_range,
                    status=finding.status,
                )
            )
            notes.append(
                f"Bổ sung cảnh báo bị AI bỏ sót: {finding.metric_name} "
                f"({finding.status})"
            )

    normalized_alerts.sort(
        key=lambda alert: (
            -_STATUS_RANK[alert.status],
            alert.metric_name,
        )
    )

    final_severity = _max_severity(
        ai_result.overall_severity, rule_result.max_status
    )
    if final_severity != ai_result.overall_severity:
        notes.append(
            f"Không cho AI hạ mức tổng thể: "
            f"AI={ai_result.overall_severity} -> Lớp 1={rule_result.max_status}"
        )

    rule_exceeded = rule_result.threshold_exceeded
    if ai_result.is_exceeded != rule_exceeded:
        notes.append(
            "Chuẩn hóa is_exceeded theo định nghĩa 'có ít nhất một chỉ số "
            f"vượt ngưỡng': AI={ai_result.is_exceeded} -> {rule_exceeded}"
        )

    caregiver_message = ai_result.caregiver_message.strip()
    if not caregiver_message:
        caregiver_message = build_rules_message(rule_result)
        notes.append(
            "AI trả về caregiver_message rỗng; dùng thông báo từ Lớp 1."
        )

    should_alert = ai_result.should_alert
    monitoring_action = ai_result.monitoring_action
    if final_severity == "CRITICAL" and not should_alert:
        should_alert = True
        monitoring_action = "ALERT"
        notes.append("Tự động bật should_alert vì mức độ tổng thể là CRITICAL.")

    predicted_risks = [
        risk.strip() for risk in ai_result.predicted_risks if risk.strip()
    ]

    return (
        HealthCheckResult(
            is_exceeded=rule_exceeded,
            overall_severity=final_severity,
            should_alert=should_alert,
            monitoring_action=monitoring_action,
            alerts=normalized_alerts,
            predicted_risks=predicted_risks,
            caregiver_message=caregiver_message,
        ),
        notes,
    )
