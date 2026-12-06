s# ESP32 Health Monitor (Arduino IDE + MQTT)

Code firmware cho ESP32 đọc chỉ số sinh tồn theo thứ tự và gửi dữ liệu JSON qua **MQTT** để kết nối với hệ thống `health_monitor_agent`.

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
- `PATIENT_ID`: mã bệnh nhân khớp với `health_monitor_agent/data/patients.json` (mặc định `"P001"`).
- `USE_MOCK_SENSORS`:
  - `true`: chạy dữ liệu mô phỏng để test gửi MQTT ngay.
  - `false`: đọc trực tiếp từ cảm biến MAX30102 (I2C: SDA=21, SCL=22) và DS18B20 (GPIO 4).

## 4. Định dạng JSON gửi qua MQTT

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
