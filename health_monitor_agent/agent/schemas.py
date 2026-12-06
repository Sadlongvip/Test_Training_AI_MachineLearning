"""Pydantic models cho dữ liệu đầu vào, kết quả Lớp 1 và structured output."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

MetricStatus = Literal["NORMAL", "WARNING", "CRITICAL", "UNKNOWN_THRESHOLD"]
OverallSeverity = Literal["NORMAL", "WARNING", "CRITICAL"]

DISCLAIMER = (
    "Công cụ hỗ trợ ra quyết định, KHÔNG thay thế bác sĩ. "
    "Ngưỡng cá nhân phải do bác sĩ điều trị đặt và phê duyệt."
)


class Threshold(BaseModel):
    """Ngưỡng cá nhân của một chỉ số.

    - min/max: khoảng an toàn bình thường.
    - critical_min/critical_max: ngưỡng nguy kịch (nếu có).
    """

    model_config = ConfigDict(extra="forbid")

    label: str | None = None
    unit: str = ""
    min: float | None = None
    max: float | None = None
    critical_min: float | None = None
    critical_max: float | None = None

    @property
    def has_bounds(self) -> bool:
        return any(
            value is not None
            for value in (
                self.min,
                self.max,
                self.critical_min,
                self.critical_max,
            )
        )

    @model_validator(mode="after")
    def check_bounds(self) -> "Threshold":
        """Chặn cấu hình ngưỡng vô lý trước khi đưa vào so sánh."""
        if self.min is not None and self.max is not None:
            if self.min > self.max:
                raise ValueError("min không được lớn hơn max")
        if (
            self.critical_min is not None
            and self.critical_max is not None
            and self.critical_min > self.critical_max
        ):
            raise ValueError(
                "critical_min không được lớn hơn critical_max"
            )
        if (
            self.critical_min is not None
            and self.min is not None
            and self.critical_min >= self.min
        ):
            raise ValueError(
                "critical_min phải nhỏ hơn ngưỡng an toàn tối thiểu (min)"
            )
        if (
            self.critical_max is not None
            and self.max is not None
            and self.critical_max <= self.max
        ):
            raise ValueError(
                "critical_max phải lớn hơn ngưỡng an toàn tối đa (max)"
            )
        return self


class Caregiver(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = None
    relationship: str | None = None
    phone: str | None = None


class Patient(BaseModel):
    """Hồ sơ bệnh nhân + bảng ngưỡng cá nhân (RAG profile)."""

    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    patient_id: str
    full_name: str
    age: int = Field(ge=0, le=130)
    sex: Literal["male", "female", "other"] | None = None
    medical_notes: str = ""
    caregiver: Caregiver | None = None
    thresholds: dict[str, Threshold] = Field(alias="nguong_ca_nhan")

    @field_validator("patient_id", "full_name")
    @classmethod
    def not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("không được để trống")
        return value


class Reading(BaseModel):
    """Một lượt đo chỉ số từ thiết bị IoT."""

    model_config = ConfigDict(extra="forbid")

    reading_id: str
    patient_id: str
    timestamp: datetime
    metrics: dict[str, float]

    @field_validator("reading_id", "patient_id")
    @classmethod
    def id_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("không được để trống")
        return value

    @field_validator("metrics")
    @classmethod
    def metrics_not_empty(cls, value: dict[str, float]) -> dict[str, float]:
        if not value:
            raise ValueError("metrics không được rỗng")
        return value


class MedicationEntry(BaseModel):
    """Thông tin thuốc điều dưỡng đã cho bệnh nhân uống."""

    model_config = ConfigDict(extra="forbid")

    name: str
    dose: str = ""
    note: str = ""


class MealEntry(BaseModel):
    """Thông tin món ăn/bữa ăn bệnh nhân đã dùng."""

    model_config = ConfigDict(extra="forbid")

    name: str
    portion: str = ""
    note: str = ""


class NurseLog(BaseModel):
    """Nhật ký chăm sóc do điều dưỡng (nurse) nhập riêng với dữ liệu ESP32."""

    model_config = ConfigDict(extra="forbid")

    log_id: str
    patient_id: str
    timestamp: datetime
    medications: list[MedicationEntry] = Field(default_factory=list)
    meals: list[MealEntry] = Field(default_factory=list)
    nurse_note: str = ""

    @field_validator("log_id", "patient_id")
    @classmethod
    def log_id_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("không được để trống")
        return value


class RuleFinding(BaseModel):
    """Kết quả so sánh deterministic của Lớp 1 cho một chỉ số."""

    metric_name: str
    label: str
    measured_value: float
    unit: str = ""
    allowed_range: str
    status: MetricStatus
    reason: str
    trend: Literal["rising", "falling"] | None = None
    # True nếu bản thân giá trị đã vượt ngưỡng (không tính trend-only).
    exceeds_threshold: bool = False


class RuleEngineResult(BaseModel):
    """Toàn bộ kết quả Lớp 1 cho một lượt đo."""

    patient_id: str
    reading_id: str
    any_trigger: bool
    max_status: OverallSeverity
    findings: list[RuleFinding]
    unknown_metrics: list[str] = Field(default_factory=list)
    trigger_reasons: list[str] = Field(default_factory=list)
    # True nếu có ít nhất một chỉ số vượt ngưỡng (trend-only không tính).
    threshold_exceeded: bool = False
    # Số lần vượt ngưỡng tích lũy chưa được AI xử lý.
    accumulated_exceedances: int = 0
    exceedance_trigger_count: int = 3


class MetricAlert(BaseModel):
    """Một cảnh báo theo đúng schema structured output trong note."""

    metric_name: str = Field(description="Tên chỉ số vượt ngưỡng")
    measured_value: float = Field(description="Giá trị đo được từ IoT")
    allowed_range: str = Field(description="Ngưỡng cho phép theo hồ sơ bệnh nhân")
    status: MetricStatus = Field(
        description="NORMAL, WARNING, CRITICAL hoặc UNKNOWN_THRESHOLD"
    )


MonitoringAction = Literal["NO_ACTION", "MONITOR", "ALERT"]


class HealthCheckResult(BaseModel):
    """Structured output bắt buộc của Gemini."""

    is_exceeded: bool = Field(description="True nếu có ít nhất 1 chỉ số vượt ngưỡng")
    overall_severity: OverallSeverity = Field(
        description="Mức độ nghiêm trọng tổng thể do AI quyết định (NORMAL/WARNING/CRITICAL)"
    )
    should_alert: bool = Field(
        default=False,
        description="True nếu AI quyết định cần phát cảnh báo cho bác sĩ/care manager",
    )
    monitoring_action: MonitoringAction = Field(
        default="NO_ACTION",
        description="Hành động khuyến nghị: NO_ACTION, MONITOR (theo dõi thêm), hoặc ALERT (cảnh báo)",
    )
    alerts: list[MetricAlert] = Field(description="Danh sách cảnh báo theo từng chỉ số")
    predicted_risks: list[str] = Field(
        default_factory=list,
        description="Dự đoán các nguy cơ/bệnh lý có thể xảy ra (chỉ mang tính tham khảo cho bác sĩ)",
    )
    caregiver_message: str = Field(
        description="Thông báo/nhận xét chi tiết gửi bác sĩ và care manager dựa trên chỉ số + thuốc/thức ăn"
    )


class AgentResult(BaseModel):
    """Kết quả cuối cùng của pipeline, dùng cho console và log JSONL."""

    patient_id: str
    patient_name: str
    reading_id: str
    timestamp: datetime
    rule_result: RuleEngineResult
    health_check: HealthCheckResult
    engine: Literal[
        "gemini",
        "rules_only",
        "rules_only_forced",
        "fallback_rules",
    ]
    model: str | None = None
    ai_called: bool = False
    ai_error: str | None = None
    guardrails_applied: list[str] = Field(default_factory=list)
    latency_ms: float = 0.0
    ai_latency_ms: float = 0.0
    usage: dict[str, int] = Field(default_factory=dict)
    disclaimer: str = DISCLAIMER
