# Tài liệu Đặc tả Dữ liệu Đầu vào & Đầu ra (`vital_alert_ai`)

Tài liệu này mô tả chi tiết cấu trúc dữ liệu **bệnh nhân**, **dữ liệu đầu vào (readings / ESP32)**, **dữ liệu đầu ra (evaluation / alerts)** và **HTTP API** của `vital_alert_ai` để làm chuẩn xây dựng giao diện Web.

---

## 1. Dữ liệu hồ sơ chăm sóc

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

Các ngưỡng mẫu dưới đây là **giá trị minh họa, chưa duyệt**. Máy chủ lấy ngưỡng mặc định, tham số chấm điểm bất thường và thời gian cảnh báo từ `config/monitoring.json`. Lớp 1 đánh giá theo ngưỡng đã lưu trong hồ sơ từng bệnh nhân.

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

Máy chủ nhận số đo từ MQTT hoặc `POST /api/readings` và chuẩn hóa bằng `normalizeReading()` trong `server/pipeline.ts`. Bộ mô phỏng cũng có thể phát lại các lượt đo mẫu JSON/CSV.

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

### Ví dụ đầu vào từ ESP32 qua MQTT

Máy chủ đăng ký `health/patients/+/readings` khi `MQTT_URL` được cấu hình. `patient_id` trong JSON phải khớp đoạn mã trong topic. Payload từ thiết bị đi qua luồng đánh giá tại chỗ.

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
| `local_anomaly` | `object` | Tóm tắt bất thường của số đo từ Lớp 2. |
| `health_check` | `object` | Mức cảnh báo từ Lớp 1 và thông báo dựng từ các số đo. |
| `gemini_note` | `string` (tùy chọn) | Các số đo được Gemini chọn và máy chủ dựng lại từ Lớp 1. |
| `gemini_suggested_severity` | `string` (tùy chọn) | Mức cao hơn do Gemini đề xuất để điều dưỡng xem lại. |
| `engine` | `string` | Engine thực tế đã chạy: `"rules_only"`, `"local_ai"`, `"local_ai_gemini_disabled"`, `"local_ai_fallback"` hoặc `"gemini+guardrails"`. |
| `model` | `string \| null` | Tên model Gemini (VD: `"gemini-4-hydrogen"`) hoặc `null`. |
| `ai_pending` | `true` (tùy chọn) | Lượt đo và ticket đã lưu trong khi máy chủ chờ kết quả Gemini. |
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
- `data_issues` (tùy chọn) liệt kê `metric_name`, `label` và `kind` (`missing`, `invalid` hoặc `unknown_threshold`).

#### Chi tiết `local_anomaly`

```json
{
  "anomaly_score": 85,
  "attention_level": "VERY_HIGH",
  "patterns": [
    {
      "code": "LOW_SPO2_HIGH_HEART_RATE",
      "description": "SpO2 thấp (89%) đồng thời nhịp tim cao (125 bpm).",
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
- `anomaly_score` là điểm tổng hợp `0–100` của độ bất thường trong số đo, không phải xác suất nguy hiểm.
- `attention_level` mô tả mức cần chú ý (`LOW`, `MODERATE`, `HIGH`, `VERY_HIGH`).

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
| `device_id` | `string \| null` (tùy chọn) | Mã thiết bị của lượt đo. |
| `severity` | `string` | `"WARNING"` hoặc `"CRITICAL"`. |
| `anomaly_score` | `number` | Điểm bất thường `0–100`. |
| `status` | `string` | `NEW` → `UNDER_REVIEW` → `IN_PROGRESS` → `RESOLVED` → `CLOSED`. |
| `created_at` | `string` | Thời điểm tạo (ISO 8601). |
| `ack_by` | `string \| null` | Tên tự khai khi tiếp nhận cảnh báo. ACK giữ nguyên trạng thái vòng đời. |
| `ack_at` | `string \| null` | Thời điểm xác nhận (ISO 8601). |
| `resolved_at` | `string \| null` | Thời điểm đánh dấu đã xử lý (ISO 8601). |
| `resolution_note` | `string` (tùy chọn) | Ghi chú xử lý khi resolve. |
| `outcome` | `string \| null` | `CONFIRMED` (Xác nhận) hoặc `FALSE_ALARM` (Báo nhầm), bắt buộc khi đóng. |
| `closed_at` | `string \| null` | Thời điểm đóng cảnh báo (ISO 8601). |
| `closed_by` | `string \| null` | Tên tự khai của người đóng cảnh báo. |
| `alerts` | `array` | Danh sách chỉ số bất thường (giống `health_check.alerts`). |
| `caregiver_message` | `string` | Nội dung thông báo. |
| `gemini_note` | `string` (tùy chọn) | Số đo được chọn sau khi kiểm tra với Lớp 1. |
| `gemini_suggested_severity` | `string` (tùy chọn) | Mức đề xuất để điều dưỡng xem lại. |
| `escalation` | `object` | Kế hoạch leo thang: `{ tier, target, escalate_after_minutes, next_tier_target }`. |

---

## 4. Hợp đồng HTTP API cho Web (`server.ts`)

Khi chạy `node cli.mjs --serve`, server mặc định chạy tại `http://127.0.0.1:8787`:

| Method & Endpoint | Request Body | Response Output | Mục đích trên Web |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | — | `{ ok, model, use_gemini, gemini_available, gemini_status, gemini_issue, mqtt_status }` | Trạng thái máy chủ, kiểm tra model Gemini và đăng ký MQTT. |
| `GET /api/state` | — | `{ patients, evaluations, alerts, config }` | Lấy toàn bộ danh sách bệnh nhân, lịch sử đánh giá (`evaluations[patient_id]`), danh sách `alerts`, và cấu hình để render Dashboard. |
| `POST /api/readings` | Input Reading JSON (xem mục 2) | `201`: `{ evaluation, alertTicket, suppressedByCooldown }` | Gửi lượt đo mới (từ form mô phỏng hoặc ESP32 gateway) và nhận kết quả phân tích realtime. |
| `POST /api/replay` | `{ source?: "json" \| "csv" }` | `200`: `{ replayed: number }` | Chạy lại bộ dữ liệu mẫu (`readings.json` hoặc `readings.csv`). |
| `POST /api/alerts/:id/ack` | `{ actor: string }` | `200`: `{ alert: alertTicket }` | Ghi tên và thời điểm tiếp nhận, giữ nguyên `status`. |
| `PATCH /api/alerts/:id/status` | `{ status: string, note?: string, outcome?: string, actor?: string }` | `200`: `{ alert: alertTicket }` | Chuyển sang bước tiếp theo. Khi chuyển sang `CLOSED`, bắt buộc có `actor` và `outcome` hợp lệ. |
| `POST /api/alerts/:id/resolve` | `{ note?: string }` | `200`: `{ alert: alertTicket }` | Chuyển `IN_PROGRESS` thành `RESOLVED`. |

---

## 5. Tích hợp AI (Local AI + Gemini Cloud + Guardrails)

Luồng đánh giá và hậu kiểm nằm trong `server/pipeline.ts`.

### 5.1. Khi nào AI được gọi & cơ chế Fallback

- **Lớp 1 (`rules_only`)**: Nếu tất cả chỉ số đều bình thường (`rule_result.any_trigger === false`), hệ thống **không** gọi Gemini để tiết kiệm chi phí và độ trễ; `engine = "rules_only"`.
- **Lớp 2 (`local_ai`)** tính `local_anomaly` từ ngưỡng, tổ hợp số đo và độ lệch so với các lượt trước.
- **Lớp 3 (`gemini+guardrails`)** chỉ áp dụng cho số đo mô phỏng độc lập hoặc dữ liệu mẫu phát lại đã tạo ticket. Ticket `WARNING` và `CRITICAL` được lưu trước khi máy chủ gửi yêu cầu Gemini ở nền. Gemini mặc định tắt khi khởi động.
- **Fallback (`local_ai_fallback`)** dùng kết quả tại chỗ khi Gemini lỗi, thiếu API key hoặc quá thời gian chờ 18 giây. Máy chủ bỏ phản hồi đến sau timeout. Trường hợp tắt chủ động dùng `local_ai_gemini_disabled`.

### 5.2. Giới hạn quyền riêng tư của tích hợp Gemini

Số đo sinh tồn và bệnh sử là dữ liệu nhạy cảm. Bỏ tên và số điện thoại vẫn có thể để lại thông tin có khả năng liên kết với bệnh nhân. Vì vậy phạm vi thử nghiệm Gemini Cloud giới hạn ở dữ liệu mô phỏng độc lập với hồ sơ và lịch sử đo thật. Số đo từ API, biểu mẫu, ESP32 và kịch bản mô phỏng dựa trên ngưỡng của bệnh nhân đều được đánh giá tại chỗ. Giới hạn này áp dụng ngay cả khi Gemini đang bật.

`buildGeminiPayload` chỉ gửi giá trị số của các chỉ số mô phỏng được cho phép ở lượt hiện tại. Tuổi, giới, `patient_id`, `medical_notes`, mã lượt đo, dấu thời gian, lịch sử và kết quả đánh giá theo ngưỡng riêng được giữ tại máy chủ.

```json
{
  "simulated_metrics": { "heart_rate_bpm": 112, "spo2_percent": 89 }
}
```

### 5.3. Schema đầu ra của Gemini & Guardrails hậu kiểm

Gemini trả JSON gồm `overall_severity` (mức đề xuất) và `highlight_metric_names` (tối đa ba mã chỉ số cần chú ý). Prompt giới hạn phản hồi ở dữ liệu đo và cấm chẩn đoán, suy đoán nguyên nhân, chấm điểm nguy cơ y khoa, đề xuất thuốc hoặc hướng xử trí.

`applyGuardrails()` đối chiếu mã chỉ số với kết quả Lớp 1. Máy chủ bỏ phần bổ sung AI khi phản hồi sai schema hoặc có trường văn bản tự do, và dựng `gemini_note` từ nhãn và giá trị đã đo khi phản hồi hợp lệ. Lớp 1 quyết định mức cảnh báo, tuyến leo thang, danh sách chỉ số và thông báo gốc. Dashboard hiển thị ghi chú và mức đề xuất cao hơn của Gemini để điều dưỡng xem lại.

### 5.4. Các trường AI cần hiển thị trên Web Dashboard

- **Trạng thái cấu hình AI chung** (từ `GET /api/state` → `config` hoặc `GET /api/health`):
  - `config.model`: Tên model đang cấu hình (VD: `"gemini-4-hydrogen"`).
  - `config.gemini_available`: `true` khi model đã qua kiểm tra metadata và hỗ trợ tạo nội dung.
  - `config.gemini_status`: `disabled`, `checking`, `ready` hoặc `unavailable`. `config.gemini_issue` cung cấp lý do khi Gemini không khả dụng. Dashboard hiển thị thông báo đề xuất cho UC09/MSG15 cùng lý do và tiếp tục dùng đánh giá tại chỗ.
  - `config.use_gemini`: `true/false` (pipeline có đang bật Gemini hay không).
- **Thông tin AI trên từng lượt đánh giá** (`evaluation`):
  - `engine`: Badge hiển thị nguồn đánh giá (`"gemini+guardrails"`, `"local_ai"`, `"local_ai_fallback"`, `"rules_only"`).
  - `ai_called`, `ai_latency_ms`, `usage`: Hiển thị có gọi Gemini hay không, độ trễ AI và token tiêu thụ.
  - `ai_error`: Hiển thị cảnh báo nhẹ/trạng thái fallback khi chưa có key hoặc mất kết nối Gemini.
  - `guardrails_applied`: Danh sách log các lần Guardrail chỉnh sửa câu trả lời của AI.
  - `local_anomaly` hiển thị `anomaly_score` (0–100), `attention_level`, tổ hợp số đo `patterns`, độ lệch `z_anomalies` và dự báo xu hướng `insights`.
