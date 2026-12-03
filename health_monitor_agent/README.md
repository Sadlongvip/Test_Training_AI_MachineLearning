# Health Monitor Agent — giám sát chỉ số sinh tồn cho người cao tuổi

Agent 2 lớp dùng **Google AI API (Gemini)** để đo, kiểm tra và cảnh báo khi chỉ số
sinh tồn vượt ngưỡng cá nhân của từng bệnh nhân. Project bám sát note
`Phuong_phap_ML_dung_API-Google.md`:

- **Lớp 1 — deterministic:** code Python so sánh trực tiếp số liệu IoT với bảng
  ngưỡng riêng của bệnh nhân. Chạy cực nhanh, miễn phí, không ảo giác.
- **Lớp 2 — Gemini:** chỉ gọi khi Lớp 1 phát hiện vượt ngưỡng hoặc có chuỗi biến
  động bất thường. Gemini đối chiếu đa chỉ số + bệnh nền, phân loại mức độ và
  tạo thông báo dễ hiểu cho điều dưỡng/người thân.
- **Guardrail:** sau khi Gemini trả kết quả, code kiểm tra lại: không cho AI hạ
  mức nguy hiểm, không cho bịa chỉ số, không bỏ sót cảnh báo của Lớp 1.

> ⚠️ **Lưu ý y tế:** Đây là công cụ hỗ trợ ra quyết định, **không phải thiết bị
> y tế đã được chứng nhận** và không thay thế bác sĩ. Ngưỡng trong `data/` chỉ là
> ví dụ; bác sĩ điều trị phải đặt và phê duyệt ngưỡng thật cho từng bệnh nhân.
> Không dùng để chẩn đoán, kê đơn hoặc tự động xử trí. Trước khi triển khai
> thật, cần kiểm thử lâm sàng, audit và tuân thủ quy định bảo mật dữ liệu y tế.

---

## 1. Kiến trúc

```
Dữ liệu IoT / file JSON-CSV
          │
          ▼
┌──────────────────────────────────────────────┐
│ LỚP 1 — rules.py                             │
│ - So sánh từng chỉ số với ngưỡng cá nhân      │
│ - Phát hiện xu hướng tăng/giảm liên tục       │
│ - Trả về NORMAL / WARNING / CRITICAL /        │
│   UNKNOWN_THRESHOLD                           │
└──────────────────┬───────────────────────────┘
                   │ có vượt ngưỡng hoặc trend?
          ┌────────┴────────┐
          │ Không           │ Có
          ▼                 ▼
   Không gọi Gemini   ┌──────────────────────────────┐
   (tiết kiệm chi phí)│ LỚP 2 — Gemini               │
                      │ - System Instructions chặt   │
                      │ - temperature = 0, seed cố định│
                      │ - response_schema bắt buộc   │
                      │ - KHÔNG bật google_search    │
                      └──────────────┬───────────────┘
                                     ▼
                      ┌──────────────────────────────┐
                      │ GUARDRAIL — guardrails.py    │
                      │ - Không hạ mức Lớp 1         │
                      │ - Bỏ chỉ số AI tự bịa       │
                      │ - Bổ sung cảnh báo bị sót    │
                      └──────────────┬───────────────┘
                                     ▼
                      Console + log JSONL (logs/)
```

---

## 2. Cài đặt

Yêu cầu: Python 3.10+.

```powershell
cd "D:\FPT\Đồ án\health_monitor_agent"
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Tạo file `.env` từ mẫu và điền API key:

```powershell
Copy-Item .env.example .env
notepad .env
```

```dotenv
GEMINI_API_KEY=your_api_key_here
```

Lấy key tại <https://aistudio.google.com/app/apikey>.

> Không commit file `.env` hoặc log chứa dữ liệu bệnh nhân lên Git.

---

## 3. Chạy demo

```powershell
# Chạy toàn bộ dữ liệu mẫu
python main.py

# Chỉ một bệnh nhân
python main.py --patient-id P001

# Chạy không cần API key / không gọi Gemini
python main.py --no-ai

# Đọc lượt đo từ CSV
python main.py --readings data/readings.csv

# Xuất JSONL (mỗi lượt một dòng) ra stdout để pipe/sang hệ thống khác
python main.py --json

# Bắt buộc phải gọi được Gemini cho các lượt có bất thường (dùng trong CI)
python main.py --require-ai
```

Nếu chưa có `GEMINI_API_KEY`, agent vẫn chạy được ở chế độ **chỉ Lớp 1** và ghi
rõ `engine: fallback_rules` trong log. Đây là chế độ an toàn để demo.

### Dữ liệu mẫu có gì?

| Lượt đo | Bệnh nhân | Kịch bản |
|---|---|---|
| R001 | P001 | Bình thường → không gọi Gemini |
| R002 | P001 | Nhịp tim/SpO2/huyết áp vượt ngưỡng → WARNING |
| R003 | P001 | Nhiều chỉ số vượt ngưỡng nguy kịch → CRITICAL |
| R004 | P002 (COPD) | SpO2 90% vẫn bình thường theo ngưỡng COPD |
| R005 | P002 (COPD) | SpO2 87% → WARNING theo ngưỡng COPD |
| R006–R008 | P003 | Nhịp tim 72 → 88 → 97, phát hiện xu hướng tăng |
| R008 | P003 | Có `respiratory_rate_rpm` nhưng chưa có ngưỡng → UNKNOWN_THRESHOLD |

Điểm quan trọng: **cùng một giá trị SpO2 90%** là bình thường với bệnh nhân COPD
P002 nhưng sẽ là cảnh báo với bệnh nhân thường. Đây chính là lý do phải dùng
ngưỡng cá nhân thay vì một ngưỡng chung.

---

## 4. Cấu hình ngưỡng cá nhân

Sửa `data/patients.json`. Mỗi bệnh nhân có bảng `nguong_ca_nhan`:

```json
{
  "patient_id": "P001",
  "full_name": "Nguyễn Văn A",
  "age": 78,
  "medical_notes": "Tăng huyết áp, COPD nhẹ",
  "nguong_ca_nhan": {
    "spo2_percent": {
      "label": "SpO2",
      "unit": "%",
      "min": 90,
      "critical_min": 88
    },
    "heart_rate_bpm": {
      "label": "Nhịp tim",
      "unit": "bpm",
      "min": 55,
      "max": 100,
      "critical_max": 120
    }
  }
}
```

Quy tắc trạng thái:

| Điều kiện | Trạng thái |
|---|---|
| Có `critical_min` và giá trị nhỏ hơn | `CRITICAL` |
| Có `critical_max` và giá trị lớn hơn | `CRITICAL` |
| Có `min` và giá trị nhỏ hơn | `WARNING` |
| Có `max` và giá trị lớn hơn | `WARNING` |
| Không có ngưỡng cho chỉ số | `UNKNOWN_THRESHOLD` |
| Còn lại | `NORMAL` |

Khi nạp dữ liệu, agent kiểm tra tính hợp lý của ngưỡng: `min <= max`,
`critical_min < min` và `critical_max > max`. Cấu hình sai sẽ báo lỗi ngay thay
vì âm thầm tạo cảnh báo sai.

Lớp 1 cũng phát hiện **xu hướng**: nếu 3 lần đo liên tiếp tăng dần (hoặc giảm
dần) và mức thay đổi tương đối vượt `trend.min_relative_change` trong
`config.json`, chỉ số bị nâng lên `WARNING` dù chưa vượt ngưỡng cứng. Trường
`is_exceeded` chỉ phản ánh việc **vượt ngưỡng cứng**; cảnh báo do trend được ghi
riêng trong `alerts` với `status = WARNING`.

---

## 5. Định dạng dữ liệu đầu vào

### 5.1 JSON — `data/readings.json`

```json
[
  {
    "reading_id": "R002",
    "patient_id": "P001",
    "timestamp": "2026-12-03T08:00:00+07:00",
    "metrics": {
      "heart_rate_bpm": 112,
      "spo2_percent": 89,
      "systolic_bp_mmhg": 150
    }
  }
]
```

### 5.2 CSV — `data/readings.csv`

Ba cột bắt buộc: `reading_id`, `patient_id`, `timestamp`. Mọi cột còn lại là chỉ
số số. Các cột metadata được bỏ qua: `device_id`, `source`, `note`.

```csv
reading_id,patient_id,timestamp,heart_rate_bpm,spo2_percent,systolic_bp_mmhg
R002,P001,2026-12-03T08:00:00+07:00,112,89,150
```

---

## 6. Các biện pháp chống ảo giác đã áp dụng

Đúng theo note:

1. **Không bật `google_search`** — request Gemini không truyền `tools`, nên mô
   hình không có đường truy cập Internet.
2. **Structured Outputs** — `response_schema=HealthCheckResult` (Pydantic), buộc
   Gemini trả JSON đúng cấu trúc `is_exceeded`, `overall_severity`, `alerts`,
   `caregiver_message`.
3. **Ngưỡng cá nhân + System Instructions** — bảng `nguong_ca_nhan` của từng
   bệnh nhân được đính kèm thẳng vào prompt. System prompt cấm dùng kiến thức y
   khoa ngoài, cấm tự đặt ngưỡng, cấm chẩn đoán/kê đơn.
4. **Negative constraints** — nếu chỉ số không có trong bảng ngưỡng, bắt buộc
   đánh dấu `UNKNOWN_THRESHOLD`.
5. **temperature = 0, seed cố định** — cùng một bộ số liệu cho kết quả nhất quán.
6. **Guardrail tất định** — sau khi Gemini trả kết quả:
   - Không cho hạ `CRITICAL`/`WARNING` của Lớp 1.
   - Bỏ cảnh báo cho chỉ số không hề có trong dữ liệu đo.
   - Chuẩn hóa lại `measured_value`, `allowed_range`, `status` theo Lớp 1.
   - Bổ sung cảnh báo mà AI bỏ sót.
   - Nếu AI trả message rỗng, dùng thông báo deterministic từ Lớp 1.
7. **Fallback** — nếu thiếu API key, hết quota hoặc Gemini lỗi, agent vẫn trả
   kết quả từ Lớp 1 và ghi rõ lý do trong log. Không bao giờ im lặng bỏ qua cảnh
   báo.

---

## 7. Cấu hình `config.json`

```json
{
  "model": "gemini-4-hydrogen",
  "temperature": 0.0,
  "seed": 42,
  "max_output_tokens": 1024,
  "max_retries": 2,
  "history_limit": 5,
  "trend": {
    "enabled": true,
    "window": 3,
    "min_relative_change": 0.05
  },
  "log_path": "logs/evaluations.jsonl"
}
```

- `model`: đổi sang model mà tài khoản của bạn có quyền dùng, ví dụ
  `gemini-3.8-flash` hoặc `gemini-3.5-flash-lite`.
- `temperature`: giữ `0.0` để ổn định.
- `seed`: đặt `null` nếu model không hỗ trợ seed.
- `history_limit`: số lượt đo gần nhất gửi kèm Gemini.
- `trend`: cấu hình phát hiện xu hướng ở Lớp 1.
- `log_path`: nơi ghi JSONL.

> Note gốc dùng `gemini-2.5-flash`. Tại thời điểm project này được tạo, model đó
> đã deprecated và tự động route sang model khác. Vì vậy project mặc định dùng
> `gemini-4-hydrogen`; bạn có thể đổi bằng `config.json`, biến môi trường
> `GEMINI_MODEL`, hoặc `--model`.

---

## 8. Log và quyền riêng tư

Mỗi lượt đo được ghi một dòng JSON vào `logs/evaluations.jsonl`, gồm kết quả
Lớp 1, kết quả cuối, engine, guardrail, latency và token usage.

- Trường họ tên **không được gửi tới Gemini** và **không được ghi vào log**;
  payload gửi API và log chỉ dùng `patient_id`.
- Mỗi bản ghi có trường `disclaimer` nhắc rằng công cụ chỉ hỗ trợ, không thay
  thế bác sĩ.
- `caregiver_message` và `medical_notes` vẫn có thể chứa thông tin lâm sàng,
  nên file log vẫn phải được bảo vệ như dữ liệu y tế.

Trong môi trường thật, nên:

- Thay file JSON bằng database bệnh viện.
- Mã hóa log/ổ đĩa, phân quyền truy cập.
- Không ghi số điện thoại, địa chỉ, số CCCD vào prompt/log.
- Có cơ chế retention và audit trail theo quy định.

---

## 9. Cấu trúc project

```
health_monitor_agent/
├── main.py                  # CLI
├── config.json              # model, trend, log
├── requirements.txt
├── .env.example
├── agent/
│   ├── schemas.py           # Pydantic input + output schema
│   ├── rules.py             # Lớp 1 deterministic
│   ├── gemini_agent.py      # Lớp 2 gọi Gemini
│   ├── prompts.py           # System Instructions
│   ├── guardrails.py        # Kiểm tra chéo kết quả AI
│   ├── pipeline.py          # Ghép 2 lớp
│   ├── messages.py          # Thông báo deterministic
│   ├── formatting.py        # Format số/ngưỡng
│   ├── loaders.py           # Đọc JSON/CSV
│   ├── notifier.py          # Console + log JSONL
│   └── config.py            # Settings
├── data/
│   ├── patients.json        # Hồ sơ + ngưỡng cá nhân
│   ├── readings.json        # Dữ liệu mẫu
│   └── readings.csv         # Dữ liệu mẫu dạng CSV
└── tests/
    ├── test_rules.py        # Test Lớp 1 + guardrail
    ├── test_pipeline.py     # Test định tuyến 2 lớp, fallback, request Gemini
    └── test_loaders.py      # Test đọc dữ liệu
```

Chạy test:

```powershell
python -m unittest discover -s tests -v
```

---

## 10. Mở rộng thành hệ thống thật

- **Nguồn dữ liệu:** thay `load_readings()` bằng consumer MQTT/WebSocket/HTTP từ
  thiết bị IoT hoặc HIS/EMR.
- **Database:** lưu hồ sơ, ngưỡng, lượt đo trong PostgreSQL; truy vấn ngưỡng
  theo `patient_id` trước khi gọi pipeline.
- **Cảnh báo:** thêm Telegram/webhook/SMS trong `notifier.py` khi
  `overall_severity != NORMAL`; chỉ gửi một lần cho mỗi sự kiện để tránh spam.
- **Chống trùng cảnh báo:** thêm cooldown theo `(patient_id, metric, severity)`.
- **Dashboard:** đọc `logs/evaluations.jsonl` hoặc database để hiển thị realtime.
- **Đo lường chất lượng:** theo dõi tỷ lệ false alarm, thời gian phản hồi, tỷ lệ
  Gemini phải fallback; định kỳ rà soát ngưỡng với bác sĩ.
- **Bảo mật:** API key trong secret manager; không đưa dữ liệu bệnh nhân thật
  vào môi trường demo.

---

## 11. Troubleshooting

| Lỗi | Cách xử lý |
|---|---|
| `Chưa cấu hình GEMINI_API_KEY` | Tạo `.env` từ `.env.example`, điền key, kiểm tra `GEMINI_API_KEY` hoặc `GOOGLE_API_KEY`. |
| `404 model not found` | Đổi `model` trong `config.json` sang model tài khoản có quyền, hoặc dùng `--model`. |
| `429 quota exceeded` | Chờ quota reset, giảm tần suất, hoặc dùng model Flash-Lite. |
| Gemini trả JSON sai | Kiểm tra `response_schema`, thử lại; agent đã có retry + fallback Lớp 1. |
| Tiếng Việt bị lỗi font trên Windows | Chạy trong Windows Terminal/PowerShell 7; `main.py` đã cố gắng đặt UTF-8. |
| `ModuleNotFoundError: google` | Chạy `pip install -r requirements.txt` trong đúng virtualenv. |
