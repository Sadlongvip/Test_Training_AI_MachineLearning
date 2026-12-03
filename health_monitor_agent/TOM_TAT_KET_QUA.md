# TÓM TẮT KẾT QUẢ — Health Monitor Agent

## 1. Mục tiêu

Xây dựng agent giám sát chỉ số sinh tồn cho người cao tuổi trong bệnh viện:

- Nhận dữ liệu IoT mô phỏng từ file JSON/CSV.
- So sánh với ngưỡng cá nhân của từng bệnh nhân.
- Cảnh báo cho bác sĩ/điều dưỡng khi có bất thường.
- Dùng Google AI API (Gemini) nhưng **không thay thế bác sĩ**.

---

## 2. Kiến trúc 2 lớp

### Lớp 1 — Deterministic (`agent/rules.py`)

- So sánh trực tiếp số liệu với ngưỡng cá nhân.
- Trả về một trong các trạng thái:
  - `NORMAL`
  - `WARNING`
  - `CRITICAL`
  - `UNKNOWN_THRESHOLD` — chỉ số chưa có ngưỡng cấu hình.
- Phát hiện xu hướng tăng/giảm liên tục để cảnh báo sớm dù chưa vượt ngưỡng.
- Kiểm tra cấu hình ngưỡng hợp lệ:
  - `min <= max`
  - `critical_min < min`
  - `critical_max > max`

### Lớp 2 — Gemini (`agent/gemini_agent.py`)

- Chỉ gọi khi Lớp 1 phát hiện:
  - Chỉ số vượt ngưỡng, hoặc
  - Có xu hướng bất thường.
- Nhận dữ liệu: hồ sơ bệnh nhân, ngưỡng cá nhân, lượt đo hiện tại, lịch sử gần nhất, kết quả Lớp 1.
- Trả về JSON đúng schema:
  - `is_exceeded`
  - `overall_severity`
  - `alerts`
  - `caregiver_message`

### Guardrail (`agent/guardrails.py`)

Sau khi Gemini trả kết quả, code kiểm tra lại:

- Không cho AI hạ mức `CRITICAL`/`WARNING` của Lớp 1.
- Bỏ cảnh báo cho chỉ số AI tự bịa.
- Chuẩn hóa lại giá trị, ngưỡng và trạng thái theo dữ liệu thật.
- Bổ sung cảnh báo mà AI bỏ sót.
- Nếu AI trả thông báo rỗng, dùng thông báo deterministic từ Lớp 1.

---

## 3. Các biện pháp chống ảo giác

1. Không truyền `tools`/`google_search` → Gemini không có Internet.
2. Dùng `response_schema=HealthCheckResult` → bắt buộc JSON đúng cấu trúc.
3. Đưa thẳng bảng ngưỡng cá nhân vào prompt.
4. System prompt cấm:
   - Dùng kiến thức y khoa bên ngoài.
   - Tự đặt ngưỡng mới.
   - Chẩn đoán bệnh, kê đơn hoặc đề xuất thuốc.
5. `temperature = 0`, `seed = 42` → giảm dao động kết quả.
6. Guardrail tất định kiểm tra chéo kết quả AI.
7. Fallback về Lớp 1 nếu thiếu API key, hết quota hoặc Gemini lỗi.

---

## 4. Dữ liệu mẫu và kịch bản kiểm thử

| Lượt đo | Bệnh nhân | Kịch bản |
|---|---|---|
| R001 | P001 | Bình thường → không gọi Gemini |
| R002 | P001 | Nhịp tim/SpO2/huyết áp vượt ngưỡng → WARNING |
| R003 | P001 | Nhiều chỉ số vượt ngưỡng nguy kịch → CRITICAL |
| R004 | P002 (COPD) | SpO2 90% vẫn bình thường theo ngưỡng COPD |
| R005 | P002 (COPD) | SpO2 87% → WARNING theo ngưỡng COPD |
| R006–R008 | P003 | Nhịp tim 72 → 88 → 97, phát hiện xu hướng tăng |
| R008 | P003 | Có `respiratory_rate_rpm` nhưng chưa có ngưỡng → UNKNOWN_THRESHOLD |

Điểm quan trọng: **cùng một giá trị SpO2 90%** là bình thường với bệnh nhân COPD P002 nhưng sẽ là cảnh báo với bệnh nhân thường. Đây là lý do phải dùng ngưỡng cá nhân thay vì một ngưỡng chung.

---

## 5. Cấu trúc project

```text
health_monitor_agent/
├── main.py
├── config.json
├── requirements.txt
├── .env.example
├── README.md
├── TOM_TAT_KET_QUA.md
├── agent/
│   ├── schemas.py
│   ├── rules.py
│   ├── gemini_agent.py
│   ├── prompts.py
│   ├── guardrails.py
│   ├── pipeline.py
│   ├── notifier.py
│   ├── loaders.py
│   ├── messages.py
│   ├── formatting.py
│   └── config.py
├── data/
│   ├── patients.json
│   ├── readings.json
│   └── readings.csv
└── tests/
    ├── test_rules.py
    ├── test_pipeline.py
    └── test_loaders.py
```

---

## 6. Cách chạy

```powershell
cd "D:\FPT\Đồ án\health_monitor_agent"

# Tạo file .env và điền API key
Copy-Item .env.example .env
notepad .env
```

```dotenv
GEMINI_API_KEY=your_api_key_here
```

Các lệnh chính:

```powershell
# Chạy toàn bộ dữ liệu mẫu
python main.py

# Chạy không cần API key
python main.py --no-ai

# Chỉ một bệnh nhân
python main.py --patient-id P001

# Đọc từ CSV
python main.py --readings data/readings.csv

# Xuất JSONL ra stdout
python main.py --json

# Bắt buộc phải gọi được Gemini
python main.py --require-ai
```

---

## 7. Kết quả kiểm thử

- **20/20 unit test pass**.
- Đã chạy demo thực tế với cả JSON và CSV.
- Các nhóm test chính:
  - So sánh ngưỡng thường/nguy kịch.
  - Ngưỡng cá nhân COPD.
  - Phát hiện xu hướng tăng/giảm.
  - Chỉ số chưa có ngưỡng.
  - Guardrail: không hạ mức, không bịa chỉ số, không bỏ sót cảnh báo.
  - Fallback khi thiếu API key hoặc Gemini lỗi.
  - Kiểm tra request Gemini: không có tools, temperature 0, structured schema.

---

## 8. Trạng thái API key

Môi trường hiện tại **chưa có `GEMINI_API_KEY`**, nên chưa gọi Gemini thật.

- Phần gọi API đã được kiểm tra bằng mock client.
- Khi thêm API key vào `.env`, Lớp 2 sẽ gọi Gemini thật.
- Nếu không có key, agent vẫn chạy ở chế độ chỉ Lớp 1 và ghi rõ `engine: fallback_rules`.

Model mặc định: `gemini-4-hydrogen`. Có thể đổi bằng:

```powershell
python main.py --model gemini-3.8-flash
```

hoặc sửa `model` trong `config.json` / biến môi trường `GEMINI_MODEL`.

---

## 9. Cảnh báo y tế

Đây là công cụ **hỗ trợ ra quyết định**, không phải thiết bị y tế đã được chứng nhận và **không thay thế bác sĩ**.

- Ngưỡng trong `data/` chỉ là ví dụ.
- Bác sĩ điều trị phải đặt và phê duyệt ngưỡng thật cho từng bệnh nhân.
- Không dùng để chẩn đoán, kê đơn hoặc tự động xử trí.
- Trước khi triển khai thật cần kiểm thử lâm sàng, audit và tuân thủ quy định bảo mật dữ liệu y tế.
