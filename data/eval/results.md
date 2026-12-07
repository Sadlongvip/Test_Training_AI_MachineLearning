# So sánh Rule-based vs ML-only vs Hybrid (Safety-OR)

- Run ID: EVAL-1796651201587
- Generated at: 2026-12-07T13:46:41.587Z
- Dataset: synthetic_vitals_scenario_dataset_v1 (seed=20260407)
- Samples: total=794, positive=534, negative=260
- Split: train=572, test=222 (by sequence)

## Bảng so sánh

| Method | Precision | Recall | F1 | TP | FP | TN | FN |
|---|---:|---:|---:|---:|---:|---:|---:|
| Rule-based (ngưỡng) | 1.0000 | 0.7473 | 0.8554 | 139 | 0 | 36 | 47 |
| ML-only (Logistic Regression) | 1.0000 | 0.8602 | 0.9249 | 160 | 0 | 36 | 26 |
| Hybrid (Safety-OR) | 1.0000 | 0.8710 | 0.9310 | 162 | 0 | 36 | 24 |

## Ghi chú

- Rule-based: vượt ngưỡng cá nhân (Layer 1).
- ML-only: Logistic Regression (features: value, delta, z-score, abnormal_count_prev_window).
- Hybrid: Safety-OR = rule_abnormal OR ml_abnormal.
- Kết quả đánh giá dựa trên dataset kịch bản giả lập (synthetic) để so sánh phương pháp, không phải bằng chứng hiệu năng lâm sàng thực tế.
