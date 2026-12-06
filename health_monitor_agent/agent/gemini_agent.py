"""Lớp 2: gọi Gemini API với System Instructions + Structured Outputs.

Các cấu hình chống ảo giác theo note:
- Không truyền tools/google_search -> ngắt Internet.
- temperature = 0, seed cố định -> kết quả nhất quán.
- response_schema = HealthCheckResult -> JSON đúng cấu trúc.
- System prompt cấm dùng kiến thức y khoa ngoài dữ liệu.
"""

from __future__ import annotations

import json
import os
import time
from collections.abc import Sequence
from typing import Any

from .prompts import SYSTEM_PROMPT
from .schemas import (
    HealthCheckResult,
    NurseLog,
    Patient,
    Reading,
    RuleEngineResult,
)

try:
    from google import genai
    from google.genai import types
except ImportError:  # vẫn cho phép chạy Lớp 1 nếu chưa cài SDK
    genai = None
    types = None


class GeminiAgentError(RuntimeError):
    """Lỗi khi gọi hoặc parse kết quả Gemini."""


def _usage_to_dict(usage: Any) -> dict[str, int]:
    if usage is None:
        return {}
    if hasattr(usage, "model_dump"):
        raw = usage.model_dump()
    elif isinstance(usage, dict):
        raw = usage
    else:
        raw = {}
    return {
        key: value
        for key, value in raw.items()
        if isinstance(value, int) and not isinstance(value, bool)
    }


class GeminiHealthAgent:
    def __init__(
        self,
        model: str,
        *,
        temperature: float = 0.0,
        seed: int | None = 42,
        max_output_tokens: int = 1024,
        max_retries: int = 2,
        history_limit: int = 5,
        api_key: str | None = None,
    ) -> None:
        self.model = model
        self.temperature = temperature
        self.seed = seed
        self.max_output_tokens = max_output_tokens
        self.max_retries = max_retries
        self.history_limit = history_limit
        self.api_key = api_key
        self._client: Any = None

    @property
    def available(self) -> bool:
        if genai is None:
            return False
        if self.api_key:
            return True
        if os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY"):
            return True
        if os.getenv("GOOGLE_GENAI_USE_ENTERPRISE"):
            return True
        return False

    def _get_client(self) -> Any:
        if genai is None:
            raise GeminiAgentError(
                "Chưa cài google-genai. Chạy: pip install -r requirements.txt"
            )
        if self._client is None:
            if self.api_key:
                self._client = genai.Client(api_key=self.api_key)
            else:
                self._client = genai.Client()
        return self._client

    @staticmethod
    def build_payload(
        patient: Patient,
        reading: Reading,
        history: Sequence[Reading],
        rule_result: RuleEngineResult,
        history_limit: int = 5,
        nurse_logs: Sequence[NurseLog] = (),
    ) -> dict[str, Any]:
        recent_history = list(history)[-history_limit:] if history_limit else []
        return {
            # Không gửi họ tên ra API bên ngoài; chỉ gửi dữ liệu cần cho
            # việc đối chiếu ngưỡng và bệnh nền.
            "benh_nhan": {
                "patient_id": patient.patient_id,
                "tuoi": patient.age,
                "gioi_tinh": patient.sex,
                "medical_notes": patient.medical_notes,
                "nguong_ca_nhan": {
                    name: threshold.model_dump(exclude_none=True)
                    for name, threshold in patient.thresholds.items()
                },
            },
            "thoi_diem_do": reading.timestamp.isoformat(),
            "du_lieu_iot_hien_tai": reading.metrics,
            "lich_su_gan_nhat": [
                {
                    "thoi_diem": item.timestamp.isoformat(),
                    "chi_so": item.metrics,
                }
                for item in recent_history
            ],
            "nhat_ky_dieu_duong": [
                {
                    "thoi_diem": log.timestamp.isoformat(),
                    "thuoc_da_uong": [
                        med.model_dump(exclude_none=True)
                        for med in log.medications
                    ],
                    "mon_an": [
                        meal.model_dump(exclude_none=True)
                        for meal in log.meals
                    ],
                    "ghi_chu": log.nurse_note,
                }
                for log in nurse_logs
            ],
            "ket_qua_lop_1": {
                "any_trigger": rule_result.any_trigger,
                "accumulated_exceedances": rule_result.accumulated_exceedances,
                "exceedance_trigger_count": rule_result.exceedance_trigger_count,
                "max_status": rule_result.max_status,
                "unknown_metrics": rule_result.unknown_metrics,
                "findings": [
                    finding.model_dump() for finding in rule_result.findings
                ],
            },
        }

    def analyze(
        self,
        patient: Patient,
        reading: Reading,
        history: Sequence[Reading],
        rule_result: RuleEngineResult,
        nurse_logs: Sequence[NurseLog] = (),
    ) -> tuple[HealthCheckResult, dict[str, int], float]:
        """Gọi Gemini và trả về (kết quả, usage, thời gian gọi ms)."""
        if genai is None or types is None:
            raise GeminiAgentError(
                "Chưa cài google-genai. Chạy: pip install -r requirements.txt"
            )

        payload = self.build_payload(
            patient,
            reading,
            history,
            rule_result,
            self.history_limit,
            nurse_logs=nurse_logs,
        )
        contents = json.dumps(payload, ensure_ascii=False)

        last_error: Exception | None = None
        for attempt in range(self.max_retries + 1):
            started = time.perf_counter()
            try:
                # Không truyền tools/google_search: cắt Internet theo đúng note.
                response = self._get_client().models.generate_content(
                    model=self.model,
                    contents=contents,
                    config=types.GenerateContentConfig(
                        system_instruction=SYSTEM_PROMPT,
                        temperature=self.temperature,
                        seed=self.seed,
                        max_output_tokens=self.max_output_tokens,
                        response_mime_type="application/json",
                        response_schema=HealthCheckResult,
                    ),
                )
                ai_latency_ms = (time.perf_counter() - started) * 1000
                text = getattr(response, "text", None)
                if not text:
                    raise GeminiAgentError(
                        "Gemini trả về nội dung rỗng (có thể bị safety filter chặn)."
                    )
                result = HealthCheckResult.model_validate_json(text)
                usage = _usage_to_dict(getattr(response, "usage_metadata", None))
                return result, usage, ai_latency_ms
            except Exception as exc:  # SDK có nhiều loại exception khác nhau
                last_error = exc
                if attempt < self.max_retries:
                    time.sleep(min(2**attempt, 8))

        raise GeminiAgentError(
            f"Gọi Gemini thất bại sau {self.max_retries + 1} lần: {last_error}"
        ) from last_error
