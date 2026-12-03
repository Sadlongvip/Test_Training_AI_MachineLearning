"""Hàm định dạng số và khoảng ngưỡng dùng chung."""

from __future__ import annotations

from .schemas import Threshold


def fmt_num(value: float | None) -> str:
    """Định dạng số gọn: 112.0 -> '112', 36.8 -> '36.8'."""
    if value is None:
        return "?"
    if abs(value - round(value)) < 1e-9:
        return str(int(round(value)))
    return f"{value:.1f}".rstrip("0").rstrip(".")


def format_allowed_range(threshold: Threshold) -> str:
    """Tạo chuỗi mô tả khoảng an toàn để đưa vào alert/message."""
    unit = f" {threshold.unit}" if threshold.unit else ""

    if threshold.min is not None and threshold.max is not None:
        return f"{fmt_num(threshold.min)}–{fmt_num(threshold.max)}{unit}"
    if threshold.min is not None:
        return f"≥ {fmt_num(threshold.min)}{unit}"
    if threshold.max is not None:
        return f"≤ {fmt_num(threshold.max)}{unit}"

    if (
        threshold.critical_min is not None
        and threshold.critical_max is not None
    ):
        return (
            "Chưa đặt ngưỡng bình thường; nguy kịch < "
            f"{fmt_num(threshold.critical_min)} hoặc > "
            f"{fmt_num(threshold.critical_max)}{unit}"
        )
    if threshold.critical_min is not None:
        return (
            "Chưa đặt ngưỡng bình thường; nguy kịch < "
            f"{fmt_num(threshold.critical_min)}{unit}"
        )
    if threshold.critical_max is not None:
        return (
            "Chưa đặt ngưỡng bình thường; nguy kịch > "
            f"{fmt_num(threshold.critical_max)}{unit}"
        )
    return "Chưa cấu hình ngưỡng"
