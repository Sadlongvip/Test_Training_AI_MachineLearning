"""Đọc cấu hình từ config.json và biến môi trường."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_MODEL = "gemini-4-hydrogen"


@dataclass(frozen=True)
class TrendConfig:
    enabled: bool = True
    window: int = 3
    min_relative_change: float = 0.05


@dataclass(frozen=True)
class Settings:
    model: str = DEFAULT_MODEL
    temperature: float = 0.0
    seed: int | None = 42
    max_output_tokens: int = 1024
    max_retries: int = 2
    history_limit: int = 5
    exceedance_trigger_count: int = 3
    nurse_log_lookback_hours: int = 12
    trend: TrendConfig = field(default_factory=TrendConfig)
    log_path: Path = PROJECT_ROOT / "logs" / "evaluations.jsonl"

    @classmethod
    def load(cls, path: str | Path | None = None) -> "Settings":
        """Đọc config JSON; biến môi trường được ưu tiên hơn file."""
        try:
            from dotenv import load_dotenv

            load_dotenv(PROJECT_ROOT / ".env")
        except ImportError:
            # python-dotenv là tùy chọn; vẫn chạy được nếu đã export biến môi trường.
            pass

        raw: dict[str, Any] = {}
        config_path = Path(path) if path else PROJECT_ROOT / "config.json"
        if config_path.exists():
            raw = json.loads(config_path.read_text(encoding="utf-8"))

        trend_raw = raw.get("trend", {})
        trend = TrendConfig(
            enabled=bool(trend_raw.get("enabled", True)),
            window=int(trend_raw.get("window", 3)),
            min_relative_change=float(trend_raw.get("min_relative_change", 0.05)),
        )

        model = os.getenv("GEMINI_MODEL") or raw.get("model") or DEFAULT_MODEL
        temperature = float(raw.get("temperature", 0.0))
        seed_raw = raw.get("seed", 42)
        seed = None if seed_raw is None else int(seed_raw)
        max_output_tokens = int(raw.get("max_output_tokens", 1024))
        max_retries = int(raw.get("max_retries", 2))
        history_limit = int(raw.get("history_limit", 5))
        exceedance_trigger_count = int(raw.get("exceedance_trigger_count", 3))
        nurse_log_lookback_hours = int(raw.get("nurse_log_lookback_hours", 12))

        log_path_raw = (
            os.getenv("HEALTH_MONITOR_LOG_PATH")
            or raw.get("log_path")
            or "logs/evaluations.jsonl"
        )
        log_path = Path(log_path_raw)
        if not log_path.is_absolute():
            log_path = PROJECT_ROOT / log_path

        if not 0.0 <= temperature <= 2.0:
            raise ValueError("temperature phải trong khoảng 0.0–2.0")
        if max_retries < 0:
            raise ValueError("max_retries phải >= 0")
        if trend.window < 2:
            raise ValueError("trend.window phải >= 2")
        if trend.min_relative_change <= 0:
            raise ValueError("trend.min_relative_change phải > 0")
        if history_limit < 0:
            raise ValueError("history_limit phải >= 0")
        if exceedance_trigger_count < 1:
            raise ValueError("exceedance_trigger_count phải >= 1")
        if nurse_log_lookback_hours < 0:
            raise ValueError("nurse_log_lookback_hours phải >= 0")

        return cls(
            model=model,
            temperature=temperature,
            seed=seed,
            max_output_tokens=max_output_tokens,
            max_retries=max_retries,
            history_limit=history_limit,
            exceedance_trigger_count=exceedance_trigger_count,
            nurse_log_lookback_hours=nurse_log_lookback_hours,
            trend=trend,
            log_path=log_path,
        )
