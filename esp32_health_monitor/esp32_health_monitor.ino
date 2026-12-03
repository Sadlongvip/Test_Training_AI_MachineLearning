/*
 * ESP32 Health Monitor - MQTT Telemetry Publisher (Arduino IDE)
 *
 * Thứ tự đo chỉ số theo yêu cầu:
 *   1. Nhịp tim (heart_rate_bpm)
 *   2. Nhiệt độ (temperature_c)
 *   3. SpO2 (spo2_percent)
 *   4. Các chỉ số khác theo schema dữ liệu (huyết áp, nhịp thở nếu có)
 *
 * Mục tiêu giai đoạn 1: Đảm bảo ESP32 đọc tuần tự và gửi JSON qua MQTT thành công.
 */

#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include "config.h"

#if !USE_MOCK_SENSORS
  #include <Wire.h>
  #include "MAX30105.h"         // Thư viện SparkFun MAX3010x
  #include "heartRate.h"
  #include "spo2_algorithm.h"
  #include <OneWire.h>
  #include <DallasTemperature.h>

  MAX30105 particleSensor;
  OneWire oneWire(ONE_WIRE_TEMP_PIN);
  DallasTemperature tempSensor(&oneWire);
#endif

WiFiClient espClient;
PubSubClient mqttClient(espClient);

unsigned long lastSendTime = 0;
unsigned long readingCounter = 0;

// Cấu trúc chứa dữ liệu 1 lượt đo (khớp với schema của health_monitor_agent)
struct VitalMetrics {
  bool hasHeartRate = false;
  float heartRateBpm = 0.0f;

  bool hasTemperature = false;
  float temperatureC = 0.0f;

  bool hasSpO2 = false;
  float spo2Percent = 0.0f;

  // Các chỉ số mở rộng theo data (bật has* = true khi có module đo tương ứng)
  bool hasBloodPressure = false;
  float systolicBpMmhg = 0.0f;
  float diastolicBpMmhg = 0.0f;

  bool hasRespiratoryRate = false;
  float respiratoryRateRpm = 0.0f;
};

// ==================== KẾT NỐI WI-FI & MQTT ====================

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }

  Serial.print("[WiFi] Đang kết nối tới ");
  Serial.println(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }

  Serial.println();
  Serial.print("[WiFi] Đã kết nối! IP: ");
  Serial.println(WiFi.localIP());
}

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  Serial.print("[MQTT] Nhận phản hồi từ topic [");
  Serial.print(topic);
  Serial.print("]: ");
  for (unsigned int i = 0; i < length; i++) {
    Serial.print((char)payload[i]);
  }
  Serial.println();
}

void connectMQTT() {
  while (!mqttClient.connected()) {
    Serial.print("[MQTT] Đang kết nối broker ");
    Serial.print(MQTT_BROKER);
    Serial.print(":");
    Serial.println(MQTT_PORT);

    String clientId = String(DEVICE_ID) + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);

    bool connected = false;
    if (strlen(MQTT_USER) > 0) {
      connected = mqttClient.connect(clientId.c_str(), MQTT_USER, MQTT_PASSWORD);
    } else {
      connected = mqttClient.connect(clientId.c_str());
    }

    if (connected) {
      Serial.println("[MQTT] Kết nối thành công!");
      mqttClient.subscribe(MQTT_TOPIC_ALERT);
    } else {
      Serial.print("[MQTT] Lỗi kết nối, rc=");
      Serial.print(mqttClient.state());
      Serial.println(" -> thử lại sau 3 giây...");
      delay(3000);
    }
  }
}

// ==================== HÀM ĐỌC CẢM BIẾN THEO THỨ TỰ ====================

// Bước 1: Đo nhịp tim (heart_rate_bpm)
bool readHeartRate(float& outBpm) {
#if USE_MOCK_SENSORS
  outBpm = 75.0f + random(-5, 15);
  return true;
#else
  long irValue = particleSensor.getIR();
  if (irValue < 50000) {
    Serial.println("[Sensor] Không phát hiện ngón tay trên MAX30102.");
    return false;
  }

  // Lấy trung bình nhanh vài nhịp hợp lệ
  const byte RATE_SIZE = 4;
  byte rates[RATE_SIZE] = {0};
  byte rateSpot = 0;
  long lastBeat = 0;
  float beatAvg = 0.0f;
  unsigned long startMs = millis();

  while (millis() - startMs < 4000) {
    long ir = particleSensor.getIR();
    if (checkForBeat(ir)) {
      long delta = millis() - lastBeat;
      lastBeat = millis();
      float bpm = 60.0f / (delta / 1000.0f);
      if (bpm > 30.0f && bpm < 220.0f) {
        rates[rateSpot++] = (byte)bpm;
        rateSpot %= RATE_SIZE;
        int sum = 0;
        byte count = 0;
        for (byte i = 0; i < RATE_SIZE; i++) {
          if (rates[i] > 0) {
            sum += rates[i];
            count++;
          }
        }
        if (count > 0) {
          beatAvg = (float)sum / count;
        }
      }
    }
    delay(10);
  }

  if (beatAvg <= 0.0f) {
    return false;
  }
  outBpm = beatAvg;
  return true;
#endif
}

// Bước 2: Đo nhiệt độ (temperature_c)
bool readTemperature(float& outTempC) {
#if USE_MOCK_SENSORS
  outTempC = 36.6f + (random(-3, 8) / 10.0f);
  return true;
#else
  tempSensor.requestTemperatures();
  float t = tempSensor.getTempCByIndex(0);
  if (t == DEVICE_DISCONNECTED_C || t < 25.0f || t > 45.0f) {
    Serial.println("[Sensor] Không đọc được cảm biến nhiệt độ DS18B20.");
    return false;
  }
  outTempC = t;
  return true;
#endif
}

// Bước 3: Đo SpO2 (spo2_percent)
bool readSpO2(float& outSpO2) {
#if USE_MOCK_SENSORS
  outSpO2 = 96.0f + random(-2, 3);
  return true;
#else
  const int BUFFER_LEN = 100;
  uint32_t irBuffer[BUFFER_LEN];
  uint32_t redBuffer[BUFFER_LEN];

  for (int i = 0; i < BUFFER_LEN; i++) {
    while (!particleSensor.available()) {
      particleSensor.check();
    }
    redBuffer[i] = particleSensor.getRed();
    irBuffer[i] = particleSensor.getIR();
    particleSensor.nextSample();
  }

  int32_t spo2 = 0;
  int8_t validSPO2 = 0;
  int32_t heartRate = 0;
  int8_t validHeartRate = 0;

  maxim_heart_rate_and_oxygen_saturation(
    irBuffer, BUFFER_LEN, redBuffer,
    &spo2, &validSPO2, &heartRate, &validHeartRate
  );

  if (validSPO2 == 1 && spo2 >= 50 && spo2 <= 100) {
    outSpO2 = (float)spo2;
    return true;
  }
  Serial.println("[Sensor] Giá trị SpO2 chưa ổn định.");
  return false;
#endif
}

// Bước 4: Đọc các chỉ số khác theo schema data (nếu có cảm biến bổ sung)
void readOtherMetrics(VitalMetrics& metrics) {
#if USE_MOCK_SENSORS
  // Mặc định tắt huyết áp / nhịp thở nếu chưa cần mô phỏng;
  // đổi thành true nếu bạn muốn gửi đầy đủ các trường như readings.csv
  metrics.hasBloodPressure = false;
  metrics.hasRespiratoryRate = false;
#else
  // Chỗ gắn cảm biến huyết áp / nhịp thở thực tế sau này
  metrics.hasBloodPressure = false;
  metrics.hasRespiratoryRate = false;
#endif
}

VitalMetrics collectVitalsInOrder() {
  VitalMetrics m;

  // 1. Nhịp tim trước
  Serial.println("[Measure] 1/4 Đang đo nhịp tim...");
  m.hasHeartRate = readHeartRate(m.heartRateBpm);

  // 2. Nhiệt độ tiếp theo
  Serial.println("[Measure] 2/4 Đang đo nhiệt độ...");
  m.hasTemperature = readTemperature(m.temperatureC);

  // 3. SpO2
  Serial.println("[Measure] 3/4 Đang đo SpO2...");
  m.hasSpO2 = readSpO2(m.spo2Percent);

  // 4. Các chỉ số khác theo data
  Serial.println("[Measure] 4/4 Đang kiểm tra các chỉ số khác...");
  readOtherMetrics(m);

  return m;
}

// ==================== ĐÓNG GÓI & GỬI MQTT ====================

bool publishVitals(const VitalMetrics& m) {
  if (!m.hasHeartRate && !m.hasTemperature && !m.hasSpO2 &&
      !m.hasBloodPressure && !m.hasRespiratoryRate) {
    Serial.println("[MQTT] Không có chỉ số hợp lệ nào để gửi.");
    return false;
  }

  readingCounter++;
  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  doc["patient_id"] = PATIENT_ID;
  doc["reading_seq"] = readingCounter;

  JsonObject metrics = doc["metrics"].to<JsonObject>();
  if (m.hasHeartRate) {
    metrics["heart_rate_bpm"] = round(m.heartRateBpm * 10.0f) / 10.0f;
  }
  if (m.hasTemperature) {
    metrics["temperature_c"] = round(m.temperatureC * 10.0f) / 10.0f;
  }
  if (m.hasSpO2) {
    metrics["spo2_percent"] = round(m.spo2Percent * 10.0f) / 10.0f;
  }
  if (m.hasBloodPressure) {
    metrics["systolic_bp_mmhg"] = m.systolicBpMmhg;
    metrics["diastolic_bp_mmhg"] = m.diastolicBpMmhg;
  }
  if (m.hasRespiratoryRate) {
    metrics["respiratory_rate_rpm"] = m.respiratoryRateRpm;
  }

  char payload[512];
  size_t len = serializeJson(doc, payload, sizeof(payload));

  bool ok = mqttClient.publish(MQTT_TOPIC_READING, (const uint8_t*)payload, len, false);
  if (ok) {
    Serial.print("[MQTT] Đã gửi -> ");
    Serial.print(MQTT_TOPIC_READING);
    Serial.print(" | ");
    Serial.println(payload);
  } else {
    Serial.println("[MQTT] Gửi thất bại!");
  }
  return ok;
}

// ==================== SETUP & LOOP ====================

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n=== ESP32 Health Monitor (MQTT) ===");

#if !USE_MOCK_SENSORS
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) {
    Serial.println("[Sensor] LỖI: Không tìm thấy MAX30102!");
  } else {
    particleSensor.setup();
    particleSensor.setPulseAmplitudeRed(0x0A);
    particleSensor.setPulseAmplitudeGreen(0);
  }
  tempSensor.begin();
#else
  Serial.println("[Mode] Đang chạy chế độ DỮ LIỆU MÔ PHỎNG (USE_MOCK_SENSORS = true)");
#endif

  connectWiFi();
  mqttClient.setServer(MQTT_BROKER, MQTT_PORT);
  mqttClient.setBufferSize(512);
  mqttClient.setCallback(onMqttMessage);
  connectMQTT();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    connectWiFi();
  }
  if (!mqttClient.connected()) {
    connectMQTT();
  }
  mqttClient.loop();

  unsigned long now = millis();
  if (now - lastSendTime >= SEND_INTERVAL_MS) {
    lastSendTime = now;
    VitalMetrics vitals = collectVitalsInOrder();
    publishVitals(vitals);
  }
}
