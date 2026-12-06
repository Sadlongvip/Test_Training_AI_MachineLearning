"""Agent giám sát chỉ số sinh tồn cho người cao tuổi.

Kiến trúc 2 lớp:
- Lớp 1: so sánh ngưỡng cá nhân bằng code deterministic.
- Lớp 2: Gemini phân tích ngữ cảnh + structured output, chỉ gọi khi Lớp 1
  phát hiện chỉ số vượt ngưỡng hoặc có xu hướng bất thường.
"""

from .schemas import (
    AgentResult,
    HealthCheckResult,
    MealEntry,
    MedicationEntry,
    MetricAlert,
    NurseLog,
    Patient,
    Reading,
    RuleEngineResult,
    RuleFinding,
    Threshold,
)

__all__ = [
    "AgentResult",
    "HealthCheckResult",
    "MealEntry",
    "MedicationEntry",
    "MetricAlert",
    "NurseLog",
    "Patient",
    "Reading",
    "RuleEngineResult",
    "RuleFinding",
    "Threshold",
]
