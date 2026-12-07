# Tài liệu Đặc tả Dữ liệu Đầu vào & Đầu ra (`vital_alert_ai`)

Tài liệu này mô tả chi tiết cấu trúc dữ liệu **bệnh nhân**, **dữ liệu đầu vào (readings / ESP32)**, **dữ liệu đầu ra (evaluation / alerts)** và **HTTP API** của `vital_alert_ai` để làm chuẩn xây dựng giao diện Web.

---

## 1. Dữ liệu cần có của Bệnh nhân (`data/patients.json`)

Mỗi bệnh nhân là một object trong mảng JSON (được chuẩn hóa qua `loadPatients()` trong `src/loaders.mjs`).

### Cấu trúc trường dữ liệu

| Trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `patient_id` | `string` | Có | Mã định danh duy nhất (VD: `"P001"`). Không được rỗng hoặc trùng. |
| `full_name` | `string` | Có | Họ và tên bệnh nhân (VD: `"Nguyễn Văn A"`). |
| `age` | `number` | Không | Tuổi (mặc định `0` nếu thiếu). |
| `sex` | `string \| null` | Không | Giới tính (VD: `"male"`, `"female"`). |
| `room` | `string \| null` | Không | Phòng / giường bệnh (VD: `"Lão khoa - Giường 01"`). |
| `medical_notes` | `string` | Không | Tiền sử bệnh lý / ghi chú lâm sàng (VD: COPD, tăng huyết áp). |
| `caregiver` | `object \| null` | Không | Thông tin người chăm sóc: `{ name, relationship, phone }`. |
| `nguong_ca_nhan` (hoặc `thresholds`) | `object` | Có | Bảng ngưỡng cá nhân theo từng chỉ số sinh tồn. |

### Cấu trúc từng chỉ số trong `nguong_ca_nhan`

Key là tên chỉ số (VD: `heart_rate_bpm`, `spo2_percent`, `systolic_bp_mmhg`, `diastolic_bp_mmhg`, `temperature_c`, `respiratory_rate_rpm`).

| Trường | Kiểu | Mô tả |
| :--- | :--- | :--- |
| `label` | `string` | Tên hiển thị tiếng Việt (VD: `"Nhịp tim"`). |
| `unit` | `string` | Đơn vị đo (VD: `"bpm"`, `"%"`, `"mmHg"`, `"°C"`). |
| `min` | `number` (tùy chọn) | Ngưỡng dưới mức bình thường (vượt xuống dưới → `WARNING`). |
| `max` | `number` (tùy chọn) | Ngưỡng trên mức bình thường (vượt lên trên → `WARNING`). |
| `critical_min` | `number` (tùy chọn) | Ngưỡng dưới nguy kịch (phải `< min`). |
| `critical_max` | `number` (tùy chọn) | Ngưỡng trên nguy kịch (phải `> max`). |

### Ví dụ mẫu bệnh nhân

```json
{
  "patient_id": "P001",
  "full_name": "Nguyễn Văn A",
  "age": 78,
  "sex": "male",
  "room": "Lão khoa - Giường 01",
  "medical_notes": "Tiền sử tăng huyết áp, COPD nhẹ.",
  "caregiver": {
    "name": "Nguyễn Thị H",
    "relationship": "Con gái",
    "phone": "0900000001"
  },
  "nguong_ca_nhan": {
    "heart_rate_bpm": {
      "label": "Nhịp tim",
      "unit": "bpm",
      "min": 55,
      "max": 100,
      "critical_min": 40,
      "critical_max": 120
    },
    "spo2_percent": {
      "label": "SpO2",
      "unit": "%",
      "min": 90,
      "critical_min": 88
    }
  }
}
```

> **Lưu ý:** Khi gửi lên Gemini (Lớp 3), `full_name` và `caregiver.phone` được ẩn để bảo vệ riêng tư, nhưng vẫn có mặt trong dữ liệu nội bộ và API `/api/state` cho Web Dashboard.

---

## 2. Dữ liệu Đầu vào lượt đo (Input Reading)

Hỗ trợ gửi từ **file JSON/CSV** hoặc **payload MQTT từ ESP32** hoặc **POST `/api/readings`** (chuẩn hóa bởi `normalizeReading()` trong `src/loaders.mjs`).

### Cấu trúc trường dữ liệu

| Trường | Kiểu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `patient_id` | `string` | Có | Mã bệnh nhân (phải tồn tại trong `patients.json`). |
| `metrics` | `object` | Có | Object chứa ít nhất 1 cặp `{ "<tên_chỉ_số>": number }`. |
| `reading_id` | `string` | Không | Mã lượt đo. Nếu thiếu sẽ tự sinh từ `reading_seq` (`<device_id>_SEQ_<seq>`) hoặc `R_0001`. |
| `device_id` | `string \| null` | Không | Mã thiết bị ESP32 (VD: `"ESP32_01"`). |
| `reading_seq` | `number` | Không | Số thứ tự gói tin từ ESP32 (dùng tạo `reading_id` nếu thiếu). |
| `timestamp` | `string` (ISO 8601) | Không | Thời gian đo. Nếu thiếu sẽ lấy thời điểm hiện tại (`new Date().toISOString()`). |

### Ví dụ đầu vào chuẩn (`data/readings.json`)

```json
{
  "reading_id": "R002",
  "patient_id": "P001",
  "timestamp": "2026-12-03T08:00:00+07:00",
  "metrics": {
    "heart_rate_bpm": 112,
    "spo2_percent": 89,
    "systolic_bp_mmhg": 150,
    "diastolic_bp_mmhg": 92,
    "temperature_c": 37.1
  }
}
```

### Ví dụ đầu vào từ ESP32 MQTT (`--esp32` hoặc `POST /api/readings`)

```json
{
  "device_id": "ESP32_01",
  "patient_id": "P001",
  "reading_seq": 1,
  "metrics": {
    "heart_rate_bpm": 122,
    "spo2_percent": 87,
    "temperature_c": 38.6
  }
}
```

---

## 3. Dữ liệu Đầu ra (Output Evaluation & Alert Ticket)

Khi xử lý một lượt đo qua `VitalAlertPipeline.evaluate()` và `AlertManager.recordEvaluation()`, hệ thống trả về object kết quả gồm `evaluation`, `alertTicket`, và `suppressedByCooldown`.

### 3.1. Object `evaluation` (Kết quả đánh giá 3 lớp)

| Trường | Kiểu | Mô tả |
| :--- | :--- | :--- |
| `patient_id` | `string` | Mã bệnh nhân. |
| `reading_id` | `string` | Mã lượt đo đã chuẩn hóa. |
| `device_id` | `string \| null` | Mã thiết bị (nếu có). |
| `timestamp` | `string` | Thời gian đo (ISO 8601). |
| `metrics` | `object` | Các chỉ số đã chuẩn hóa dạng số. |
| `rule_result` | `object` | Kết quả từ Lớp 1 (`thresholdEngine.mjs`). |
| `local_risk` | `object` | Kết quả chấm điểm rủi ro từ Lớp 2 (`aiScoring.mjs`). |
| `health_check` | `object` | Kết luận tổng hợp cuối cùng (từ Local AI hoặc Gemini + Guardrails). |
| `engine` | `string` | Engine thực tế đã chạy: `"rules_only"`, `"local_ai"`, `"local_ai_fallback"`, hoặc `"gemini+guardrails"`. |
| `model` | `string \| null` | Tên model Gemini (VD: `"gemini-4-hydrogen"`) hoặc `null`. |
| `ai_called` | `boolean` | `true` nếu đã gọi Gemini API thành công. |
| `ai_error` | `string \| null` | Thông báo lỗi hoặc lý do fallback (nếu có). |
| `guardrails_applied` | `string[]` | Danh sách quy tắc guardrail đã can thiệp (nếu có). |
| `latency_ms` | `number` | Tổng thời gian xử lý (ms). |
| `ai_latency_ms` | `number` | Thời gian gọi Gemini API (ms). |
| `usage` | `object` | Thông tin token usage từ Gemini (nếu gọi). |
| `disclaimer` | `string` | Khuyến cáo y tế bắt buộc. |

#### Chi tiết `health_check` (Dữ liệu chính để render cảnh báo trên Web)

```json
{
  "is_exceeded": true,
  "overall_severity": "CRITICAL",
  "alerts": [
    {
      "metric_name": "spo2_percent",
      "measured_value": 86,
      "allowed_range": ">= 90 (nguy kịch < 88)",
      "status": "CRITICAL"
    }
  ],
  "caregiver_message": "Thông báo tổng hợp cho người chăm sóc / điều dưỡng..."
}
```
- `overall_severity`: `"NORMAL"` | `"WARNING"` | `"CRITICAL"` | `"UNKNOWN_THRESHOLD"`.

#### Chi tiết `local_risk` (Dữ liệu cho biểu đồ điểm rủi ro & AI Insights)

```json
{
  "risk_score": 85,
  "risk_level": "CRITICAL",
  "patterns": [
    {
      "code": "HYPOXIA_TACHYCARDIA",
      "description": "SpO2 giảm kèm nhịp tim tăng...",
      "bonus": 15
    }
  ],
  "z_anomalies": [
    {
      "metric_name": "heart_rate_bpm",
      "label": "Nhịp tim",
      "z_score": 2.45,
      "baseline_mean": 82.5,
      "measured_value": 125
    }
  ],
  "insights": [
    "Dự báo xu hướng: Nhịp tim có thể đạt ~132 bpm ở lượt đo kế tiếp."
  ]
}
```
- `risk_score`: Số nguyên `0–100`.
- `risk_level`: `"LOW"` | `"MODERATE"` | `"HIGH"` | `"CRITICAL"`.

#### Chi tiết `rule_result.findings[]` (Dữ liệu chi tiết từng chỉ số)

Mỗi phần tử trong mảng `findings`:
- `metric_name`, `label`, `measured_value`, `unit`, `allowed_range`
- `status`: `"NORMAL"` | `"WARNING"` | `"CRITICAL"` | `"UNKNOWN_THRESHOLD"`
- `reason`: Giải thích cụ thể lý do vượt ngưỡng / xu hướng
- `trend`: `"rising"` | `"falling"` | `null`
- `projected_next`: `number | null` (giá trị dự báo lượt kế tiếp)
- `projected_crossing`: `boolean` (`true` nếu dự báo sẽ vượt ngưỡng)
- `exceeds_threshold`: `boolean`

---

### 3.2. Object `alertTicket` (Ticket quản lý cảnh báo)

Được tạo ra khi `overall_severity !== "NORMAL"` hoặc `alerts.length > 0` (và không bị chặn bởi cooldown).

| Trường | Kiểu | Mô tả |
| :--- | :--- | :--- |
| `alert_id` | `string` | Mã ticket (VD: `"ALT-A1B2C3D4"`). |
| `patient_id` | `string` | Mã bệnh nhân. |
| `room` | `string \| null` | Phòng/giường bệnh. |
| `reading_id` | `string` | Mã lượt đo gây ra cảnh báo. |
| `severity` | `string` | `"WARNING"` hoặc `"CRITICAL"`. |
| `risk_score` | `number` | Điểm rủi ro `0–100`. |
| `status` | `string` | Trạng thái vòng đời: `"NOTIFIED"` → `"ACK"` → `"RESOLVED"`. |
| `created_at` | `string` | Thời điểm tạo (ISO 8601). |
| `ack_by` | `string \| null` | Người xác nhận đã tiếp nhận cảnh báo. |
| `ack_at` | `string \| null` | Thời điểm xác nhận (ISO 8601). |
| `resolved_at` | `string \| null` | Thời điểm đóng cảnh báo (ISO 8601). |
| `resolution_note` | `string` (tùy chọn) | Ghi chú xử lý khi resolve. |
| `alerts` | `array` | Danh sách chỉ số bất thường (giống `health_check.alerts`). |
| `caregiver_message` | `string` | Nội dung thông báo. |
| `escalation` | `object` | Kế hoạch leo thang: `{ tier, target, escalate_after_minutes, next_tier_target }`. |

---

## 4. Hợp đồng HTTP API cho Web (`src/server.mjs`)

Khi chạy `node cli.mjs --serve`, server mặc định chạy tại `http://127.0.0.1:8787`:

| Method & Endpoint | Request Body | Response Output | Mục đích trên Web |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | — | `{ ok, gemini_available, model }` | Kiểm tra trạng thái server & Gemini. |
| `GET /api/state` | — | `{ patients, evaluations, alerts, config }` | Lấy toàn bộ danh sách bệnh nhân, lịch sử đánh giá (`evaluations[patient_id]`), danh sách `alerts`, và cấu hình để render Dashboard. |
| `POST /api/readings` | Input Reading JSON (xem mục 2) | `201`: `{ evaluation, alertTicket, suppressedByCooldown }` | Gửi lượt đo mới (từ form mô phỏng hoặc ESP32 gateway) và nhận kết quả phân tích realtime. |
| `POST /api/replay` | `{ source?: "json" \| "csv" }` | `200`: `{ replayed: number }` | Chạy lại bộ dữ liệu mẫu (`readings.json` hoặc `readings.csv`). |
| `POST /api/alerts/:id/ack` | `{ actor?: string }` | `200`: `{ alert: alertTicket }` | Điều dưỡng xác nhận đã xem cảnh báo (`NOTIFIED` → `ACK`). |
| `POST /api/alerts/:id/resolve` | `{ note?: string }` | `200`: `{ alert: alertTicket }` | Đánh dấu đã xử lý xong cảnh báo (`RESOLVED`). |

---

## 5. Tích hợp AI (Local AI + Gemini Cloud + Guardrails)

Hệ thống kết hợp **Local AI** (`src/aiScoring.mjs`) và **Gemini Cloud** (`src/geminiAdvisor.mjs`) kèm lớp bảo vệ **Guardrails** (`src/guardrails.mjs`) theo luồng trong `src/pipeline.mjs`:

### 5.1. Khi nào AI được gọi & cơ chế Fallback

- **Lớp 1 (`rules_only`)**: Nếu tất cả chỉ số đều bình thường (`rule_result.any_trigger === false`), hệ thống **không** gọi Gemini để tiết kiệm chi phí và độ trễ; `engine = "rules_only"`.
- **Lớp 2 (`local_ai`)**: Luôn chạy để tính `local_risk` (`risk_score`, `risk_level`, `patterns`, `z_anomalies`, `insights`). Nếu tắt Gemini (`useGemini: false` / `--no-gemini`), dừng ở đây với `engine = "local_ai"`.
- **Lớp 3 (`gemini+guardrails`)**: Chỉ kích hoạt khi `rule_result.any_trigger === true`, `useGemini === true`, và có `GEMINI_API_KEY` (hoặc `GOOGLE_API_KEY`) hợp lệ.
- **Fallback (`local_ai_fallback`)**: Nếu thiếu API key, key chưa cấu hình, hoặc gọi Gemini lỗi/timeout (20s, retry tối đa `max_retries`), hệ thống tự động dùng kết quả từ Lớp 1 + Local AI và ghi lý do vào `evaluation.ai_error`.

### 5.2. Dữ liệu gửi lên Gemini (`GeminiAdvisor.buildPayload`)

Để bảo vệ quyền riêng tư, `full_name` và `caregiver.phone` **không** được gửi ra ngoài. Payload gửi lên Gemini gồm:

```json
{
  "benh_nhan": {
    "patient_id": "P001",
    "tuoi": 78,
    "gioi_tinh": "male",
    "medical_notes": "Tiền sử tăng huyết áp, COPD nhẹ.",
    "nguong_ca_nhan": { "...": "..." }
  },
  "du_lieu_iot_hien_tai": {
    "reading_id": "R002",
    "timestamp": "2026-12-03T08:00:00.000Z",
    "metrics": { "heart_rate_bpm": 112, "spo2_percent": 89 }
  },
  "lich_su_gan_nhat": [ "...tối đa history_limit lượt đo gần nhất..." ],
  "ket_qua_lop_1": { "...rule_result..." },
  "danh_gia_rui_ro_cuc_bo": { "...local_risk..." }
}
```

### 5.3. Schema đầu ra của Gemini & Guardrails hậu kiểm

Gemini được gọi với `temperature: 0.0`, `responseMimeType: "application/json"`, và bắt buộc trả về đúng `RESPONSE_SCHEMA`:
- `is_exceeded` (`boolean`)
- `overall_severity` (`"NORMAL" | "WARNING" | "CRITICAL"`)
- `alerts` (`[{ metric_name, measured_value, allowed_range, status }]`)
- `caregiver_message` (`string` — tiếng Việt, tối đa 3 câu, không nhắc họ tên bệnh nhân)

Sau khi Gemini trả về, `applyGuardrails()` (`src/guardrails.mjs`) thực hiện 5 kiểm tra tất định và ghi lại các can thiệp vào `evaluation.guardrails_applied`:
1. **Không cho hạ mức nghiêm trọng**: `overall_severity` không thể thấp hơn mức của Lớp 1 / Local AI.
2. **Loại bỏ chỉ số bịa đặt / `NORMAL`**: Bỏ các cảnh báo không có trong dữ liệu đo hoặc có trạng thái `NORMAL`.
3. **Chuẩn hóa số liệu theo Lớp 1**: Ép `measured_value`, `allowed_range`, `status`, `is_exceeded` khớp với sự thật từ Lớp 1.
4. **Bổ sung cảnh báo bị sót**: Tự thêm lại các chỉ số bất thường từ Lớp 1 nếu AI bỏ quên.
5. **Đảm bảo `caregiver_message` không rỗng**: Nếu AI trả về rỗng, tự động fallback sang thông báo của Local AI.

### 5.4. Các trường AI cần hiển thị trên Web Dashboard

- **Trạng thái cấu hình AI chung** (từ `GET /api/state` → `config` hoặc `GET /api/health`):
  - `config.model`: Tên model đang cấu hình (VD: `"gemini-4-hydrogen"`).
  - `config.gemini_available`: `true/false` (đã có `GEMINI_API_KEY` hợp lệ hay chưa).
  - `config.use_gemini`: `true/false` (pipeline có đang bật Gemini hay không).
- **Thông tin AI trên từng lượt đánh giá** (`evaluation`):
  - `engine`: Badge hiển thị nguồn đánh giá (`"gemini+guardrails"`, `"local_ai"`, `"local_ai_fallback"`, `"rules_only"`).
  - `ai_called`, `ai_latency_ms`, `usage`: Hiển thị có gọi Gemini hay không, độ trễ AI và token tiêu thụ.
  - `ai_error`: Hiển thị cảnh báo nhẹ/trạng thái fallback khi chưa có key hoặc mất kết nối Gemini.
  - `guardrails_applied`: Danh sách log các lần Guardrail chỉnh sửa câu trả lời của AI.
  - `local_risk`: Hiển thị điểm rủi ro `risk_score` (0–100), `risk_level`, tổ hợp bệnh lý `patterns`, bất thường `z_anomalies` và dự báo `insights`.
