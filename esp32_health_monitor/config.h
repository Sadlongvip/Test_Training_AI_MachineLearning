#ifndef CONFIG_H
#define CONFIG_H

// ==================== CẤU HÌNH WI-FI ====================
#define WIFI_SSID       "YOUR_WIFI_SSID"
#define WIFI_PASSWORD   "YOUR_WIFI_PASSWORD"

// ==================== CẤU HÌNH MQTT BROKER ====================
// IP máy tính chạy Mosquitto / MQTT Broker (hoặc domain broker)
#define MQTT_BROKER     "192.168.1.100"
#define MQTT_PORT       1883
#define MQTT_USER       ""      // Để trống nếu broker không yêu cầu user
#define MQTT_PASSWORD   ""      // Để trống nếu broker không yêu cầu pass

// ==================== THÔNG TIN THIẾT BỊ & BỆNH NHÂN ====================
#define PATIENT_ID      "P001"
#define DEVICE_ID       "ESP32_01"

// Topic gửi dữ liệu chỉ số sinh tồn (Publish)
#define MQTT_TOPIC_READING  "health/patients/" PATIENT_ID "/readings"
// Topic nhận cảnh báo từ server nếu cần (Subscribe)
#define MQTT_TOPIC_ALERT    "health/patients/" PATIENT_ID "/alerts"

// Chu kỳ đọc và gửi dữ liệu (ms) - mặc định 5000 ms (5 giây)
#define SEND_INTERVAL_MS    5000

// ==================== CHẾ ĐỘ CẢM BIẾN ====================
// true  = Dùng dữ liệu mô phỏng để test gửi MQTT ngay (chưa cần gắn cảm biến)
// false = Đọc từ cảm biến thật (MAX30102 + DS18B20)
#define USE_MOCK_SENSORS    true

// Chân kết nối phần cứng (khi USE_MOCK_SENSORS = false)
#define I2C_SDA_PIN         21   // MAX30102 SDA
#define I2C_SCL_PIN         22   // MAX30102 SCL
#define ONE_WIRE_TEMP_PIN   4    // DS18B20 DATA

#endif // CONFIG_H
