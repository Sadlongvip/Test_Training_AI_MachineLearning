# ESP32 Health Monitor (Arduino IDE + MQTT)

Firmware gửi số đo sinh tồn dạng JSON qua **MQTT** đến máy chủ ANACARE.

## 1. Thứ tự đo chỉ số

Trong `esp32_health_monitor.ino`, hàm `collectVitalsInOrder()` thực hiện tuần tự:
1. **Nhịp tim** (`heart_rate_bpm`)
2. **Nhiệt độ** (`temperature_c`)
3. **SpO2** (`spo2_percent`)
4. **Các chỉ số khác** theo schema dữ liệu (`systolic_bp_mmhg`, `diastolic_bp_mmhg`, `respiratory_rate_rpm` — bật khi có cảm biến tương ứng)

## 2. Cài đặt trên Arduino IDE

1. Cài **Board ESP32** (Espressif Systems) trong *Boards Manager*.
2. Cài các thư viện bắt buộc trong *Library Manager*:
   - `PubSubClient` (Nick O'Leary)
   - `ArduinoJson` (Benoit Blanchon, bản 7.x)
3. *(Nếu dùng cảm biến thật, đặt `USE_MOCK_SENSORS false` trong `config.h` và cài thêm)*:
   - `SparkFun MAX3010x Pulse and Proximity Sensor Library` (cho MAX30102 đo nhịp tim & SpO2)
   - `OneWire` + `DallasTemperature` (cho DS18B20 đo nhiệt độ)

## 3. Cấu hình trước khi nạp code

Mở file `config.h` và sửa:
- `WIFI_SSID`, `WIFI_PASSWORD`: tên và mật khẩu Wi-Fi.
- `MQTT_BROKER`: địa chỉ IP máy tính chạy MQTT Broker (ví dụ Mosquitto) hoặc domain broker.
- `PATIENT_ID`: mã hồ sơ trong ANACARE (mặc định `"P001"`). Mã này xuất hiện trong cả topic và JSON.
- `USE_MOCK_SENSORS`:
  - `true`: chạy dữ liệu mô phỏng để test gửi MQTT ngay.
  - `false`: đọc trực tiếp từ cảm biến MAX30102 (I2C: SDA=21, SCL=22) và DS18B20 (GPIO 4).

## 4. Kết nối máy chủ ANACARE

Đặt `MQTT_URL` trong `.env` của ANACARE trỏ đến cùng broker với firmware, ví dụ `mqtt://192.168.1.100:1883`. Khi broker yêu cầu tài khoản, đặt `MQTT_USERNAME` và `MQTT_PASSWORD`. Sau khi khởi động lại ANACARE, kiểm tra `mqtt_status: "subscribed"` qua `/api/health`.

Máy chủ nhận số đo qua topic `health/patients/+/readings` và xử lý tại chỗ. Firmware có đăng ký topic phản hồi cảnh báo, nhưng ANACARE PoC hiện chỉ nhận số đo.

## 5. Định dạng JSON gửi qua MQTT

- **Topic Publish:** `health/patients/P001/readings`
- **Topic Subscribe (chờ cảnh báo từ server):** `health/patients/P001/alerts`
- **Payload mẫu:**

```json
{
  "device_id": "ESP32_01",
  "patient_id": "P001",
  "reading_seq": 1,
  "metrics": {
    "heart_rate_bpm": 82.0,
    "temperature_c": 36.8,
    "spo2_percent": 97.0
  }
}
```
