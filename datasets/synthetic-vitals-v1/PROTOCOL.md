# Protocol chấm điểm bộ dữ liệu sinh tồn giả lập v1

## Nguồn và phân bố

Bộ dữ liệu được sinh từ các kịch bản mô phỏng theo dõi tại cơ sở chăm sóc người cao tuổi. Mỗi cư dân ảo có mức nền riêng và lịch nghỉ, vận động nhẹ theo giờ Việt Nam. Nguồn duy nhất là generator và [cấu hình kịch bản](scenarios.json). Các tham số hỗ trợ kiểm thử phần mềm, chưa được hiệu chuẩn trên dân số người cao tuổi. Chạy `npm run generate:dataset` từ thư mục gốc để tái tạo CSV.

| Nhãn | Số lượt | Tỷ lệ |
| --- | ---: | ---: |
| `NORMAL` | 19.392 | 90,18% |
| `HEALTH_PATTERN_ANOMALY` | 1.472 | 6,85% |
| `DATA_QUALITY_ANOMALY` | 640 | 2,98% |

Tỷ lệ từng kịch bản bằng `expected_rows` của kịch bản chia cho `expected_rows` của bộ dữ liệu. Nhãn được lấy từ lịch các đợt đã chọn trước khi biến đổi số đo. Ca giảm dần hoặc lệch đồng thời có thể nằm trong ngưỡng hiện tại. Xung nhiễu dạng số có thể vượt ngưỡng và vẫn mang nhãn lỗi dữ liệu.

## Phát lại và chấm điểm

1. Đọc CSV UTF-8 theo từng cư dân và theo thứ tự thời gian UTC. Dùng cặp `patient_id`, `timestamp` để ghép đúng một dự đoán nhị phân với mỗi lượt đo. Khởi tạo lịch sử rỗng cho mỗi cư dân và chỉ cung cấp các lượt trước đó của chính cư dân này. Chấm cả 32 lượt bình thường đầu tiên của mỗi cư dân. Nếu cần khớp tham số, dùng dữ liệu ngoài tập chấm rồi cố định phương pháp trước khi phát lại.
2. Cung cấp cùng dữ liệu quan sát cho mọi phương pháp. Đọc ô trống là thiếu và bỏ khóa tương ứng trong payload. Giữ `ERR` dưới dạng chuỗi không hợp lệ, các ô số dưới dạng số và giữ nguyên xung nhiễu. Cho mọi lượt đi qua luồng phát lại, kể cả lượt lỗi dữ liệu. Chỉ bộ chấm được đọc `label` và `scenario_type`; việc chuẩn hóa của phương pháp chỉ được dựa trên dữ liệu quan sát. Khi chạy Lớp 1 hiện tại, dùng ngưỡng mặc định và lấy `rule_result.any_trigger` làm dự đoán.
3. Với điểm sức khỏe, dùng `HEALTH_PATTERN_ANOMALY` làm dương tính và `NORMAL` làm âm tính. Tính TP, FP, TN và FN trên 20.864 lượt thuộc hai nhãn này. Tính precision = TP/(TP+FP), recall = TP/(TP+FN) và F1 = 2TP/(2TP+FP+FN). Ghi `N/A` khi mẫu số bằng 0.
4. Báo cáo riêng các lượt `DATA_QUALITY_ANOMALY`. Với mỗi phương pháp và mỗi kịch bản lỗi dữ liệu, báo cáo số lượt bị dự đoán là bất thường sức khỏe và tỷ lệ trên toàn bộ số lượt của kịch bản đó. Dùng cùng cách tính cho mọi phương pháp và kiểm tra đủ dự đoán trước khi tổng hợp.

## Ví dụ kiểm tra

| Nhãn | Kịch bản | Phương pháp A | Phương pháp B |
| --- | --- | ---: | ---: |
| `NORMAL` | `daily_variation` | 1 | 0 |
| `NORMAL` | `daily_variation` | 0 | 0 |
| `HEALTH_PATTERN_ANOMALY` | `systolic_drift` | 1 | 1 |
| `HEALTH_PATTERN_ANOMALY` | `joint_vital_shift` | 0 | 1 |
| `DATA_QUALITY_ANOMALY` | `sensor_noise_spike` | 1 | 0 |
| `DATA_QUALITY_ANOMALY` | `missing_spo2` | 0 | 1 |

Trên bốn lượt được chấm điểm sức khỏe, A có TP = 1, FP = 1, TN = 1, FN = 1 và ba điểm đều bằng 0,5. B có TP = 2, FP = 0, TN = 2, FN = 0 và ba điểm đều bằng 1. Báo cáo riêng cho A ghi xung nhiễu 1/1 và thiếu SpO₂ 0/1. Báo cáo tương ứng cho B ghi 0/1 và 1/1.
