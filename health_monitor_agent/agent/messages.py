"""Tạo thông báo deterministic từ kết quả Lớp 1.

Dùng khi không cần gọi AI, khi AI lỗi, hoặc khi AI trả về message rỗng.
"""

from __future__ import annotations

from .formatting import fmt_num
from .schemas import RuleEngineResult


def build_rules_message(rule_result: RuleEngineResult) -> str:
    abnormal = [
        finding
        for finding in rule_result.findings
        if finding.status in ("WARNING", "CRITICAL")
    ]
    unknown = [
        finding
        for finding in rule_result.findings
        if finding.status == "UNKNOWN_THRESHOLD"
    ]

    parts: list[str] = []

    if rule_result.max_status == "CRITICAL":
        parts.append("NGUY HIỂM:")
    elif rule_result.max_status == "WARNING":
        parts.append("CẢNH BÁO:")
    elif unknown:
        parts.append("LƯU Ý:")

    if abnormal:
        items = []
        for finding in abnormal:
            unit = f" {finding.unit}" if finding.unit else ""
            if finding.trend and not finding.exceeds_threshold:
                trend_text = "tăng" if finding.trend == "rising" else "giảm"
                items.append(
                    f"{finding.label} {fmt_num(finding.measured_value)}{unit} "
                    f"có xu hướng {trend_text} liên tục "
                    f"(ngưỡng {finding.allowed_range})"
                )
            else:
                items.append(
                    f"{finding.label} {fmt_num(finding.measured_value)}{unit} "
                    f"(ngưỡng {finding.allowed_range})"
                )
        parts.append("; ".join(items) + ".")

    if unknown:
        names = ", ".join(finding.label for finding in unknown)
        parts.append(f"Chưa có ngưỡng cá nhân cho: {names}.")

    if abnormal:
        if rule_result.max_status == "CRITICAL":
            parts.append("Cần báo bác sĩ/điều dưỡng ngay để kiểm tra và xử trí.")
        else:
            parts.append("Vui lòng liên hệ điều dưỡng/bác sĩ để kiểm tra.")
    elif unknown:
        parts.append("Vui lòng bổ sung ngưỡng cá nhân trước khi đánh giá các chỉ số này.")
    else:
        parts.append("Các chỉ số hiện tại đều trong ngưỡng an toàn đã cấu hình.")

    return " ".join(parts)


def build_normal_message() -> str:
    return "Các chỉ số hiện tại đều trong ngưỡng an toàn đã cấu hình."
