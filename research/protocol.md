# Protocol đánh giá phát hiện bất thường sinh tồn

So sánh ba phương pháp trên [bộ dữ liệu giả lập v1](../datasets/synthetic-vitals-v1/readings.csv) gồm 32 cư dân, 672 lượt mỗi cư dân, cách nhau 15 phút trong 7 ngày. Sinh lại CSV bằng `npm run generate:dataset` với seed `20261210`. Các kết quả đo hiệu năng trên kịch bản mô phỏng.

## Nhãn và kịch bản

| Nhãn | Định nghĩa và kịch bản | Số lượt |
| --- | --- | ---: |
| `NORMAL` | Dao động sinh hoạt, gồm nghỉ và vận động nhẹ quanh mức nền cá nhân. | 19.392 |
| `HEALTH_PATTERN_ANOMALY` | Nhịp tim tăng đột ngột, huyết áp tâm thu giảm dần, hoặc nhịp tim, SpO₂ và huyết áp tâm thu cùng lệch. | 1.472 |
| `DATA_QUALITY_ANOMALY` | Xung nhiễu nhịp tim dạng số, cảm biến giữ giá trị, thiếu SpO₂ hoặc nhiệt độ lỗi `ERR`. | 640 |

Generator gán nhãn từ lịch kịch bản trước khi biến đổi số đo. Vì vậy, một lượt giảm dần hay lệch đồng thời có thể còn trong ngưỡng và xung nhiễu vượt ngưỡng vẫn là lỗi dữ liệu. [Cấu hình kịch bản](../datasets/synthetic-vitals-v1/scenarios.json) ghi số đợt, độ dài, biên độ và số lượt của từng loại.

## Chia dữ liệu và phát lại

- Chia theo cư dân. Dùng `SYN-001`–`SYN-016` để phát triển, `SYN-017`–`SYN-024` để xác nhận, và `SYN-025`–`SYN-032` để kiểm thử. Giữ nguyên chuỗi 7 ngày của mỗi cư dân. Chốt quy tắc và tham số trước khi xem kết quả tập kiểm thử. Báo cáo chính dùng 5.376 lượt kiểm thử, gồm 5.216 lượt chấm sức khỏe và 160 lượt lỗi dữ liệu.
- Phát lại theo thứ tự thời gian UTC, với lịch sử riêng cho từng cư dân. Mỗi phương pháp trả đúng một dự đoán nhị phân trên mỗi cặp `patient_id`, `timestamp`. Chỉ bộ chấm đọc `label` và `scenario_type`. Dữ liệu đầu vào và cách xử lý lỗi tuân theo [protocol phát lại CSV](../datasets/synthetic-vitals-v1/PROTOCOL.md).

## Đặc trưng và baseline cá nhân

- Dùng năm số đo quan sát hiện tại gồm nhịp tim, SpO₂, huyết áp tâm thu, huyết áp tâm trương và nhiệt độ. A dùng giá trị hiện tại và dự báo xu hướng Lớp 1 từ tối đa hai số đo hợp lệ trước đó cho từng chỉ số. B dùng độ lệch chuẩn hóa từng chỉ số, chuỗi lệch cùng chiều và số chỉ số cùng lệch trong một lượt.
- Với B, dùng 32 lượt đầu của từng cư dân để hiệu chuẩn, kể cả cư dân thuộc tập kiểm thử. Tính riêng mỗi chỉ số từ các giá trị số hữu hạn. Lấy `m = median(x)`, `MAD = median(|x − m|)` và `s = max(1,4826 × MAD, s_min)`. Theo thứ tự năm chỉ số trên, đặt `s_min` lần lượt là 2 bpm, 0,5 điểm phần trăm, 2 mmHg, 2 mmHg và 0,1 °C. Yêu cầu ít nhất 16 giá trị hợp lệ trên mỗi chỉ số.
- Chốt baseline sau lượt 32. Từ lượt 33, tính `z = (x − m) / s` cho giá trị hiện tại có baseline. Ô trống, `ERR` hoặc chỉ số chưa đủ mẫu không tạo z-score và ngắt chuỗi lệch của chỉ số đó. B trả 0 trong 32 lượt hiệu chuẩn. Cả ba phương pháp đều được chấm trên các lượt này. Báo cáo thêm kết quả sức khỏe từ lượt 33 để đối chiếu sau hiệu chuẩn.

## Quy tắc phát hiện

| Phương pháp | Báo bất thường sức khỏe khi |
| --- | --- |
| **A — Lớp 1** | `rule_result.any_trigger` là `true`, gồm vượt ngưỡng hiện tại hoặc dự báo vượt ngưỡng theo [cấu hình mặc định](../config/monitoring.json). |
| **B — Baseline cá nhân** | Có một chỉ số với \|z\| ≥ 4 ở lượt hiện tại, **hoặc** một chỉ số với \|z\| ≥ 2,5 và cùng dấu qua ba lượt liên tiếp tính đến lượt hiện tại, **hoặc** ít nhất hai chỉ số với \|z\| ≥ 2 ở cùng lượt. |
| **Hybrid — A hoặc B** | Ít nhất một trong A và B báo bất thường. Trong giai đoạn hiệu chuẩn, kết quả bằng A. |

Chấm tín hiệu trên từng lượt trước khi áp dụng cooldown hay tạo ticket. Cố định các ngưỡng nghiên cứu nêu trên cho lần chạy v1. Cả ba phương pháp nhận xung nhiễu dạng số như đã quan sát.

## Phát hiện đúng và metric

- **Theo lượt.** TP là báo bất thường ở lượt `HEALTH_PATTERN_ANOMALY`, FN là bỏ qua lượt đó, FP là báo bất thường ở lượt `NORMAL` và TN là bỏ qua lượt bình thường. Báo cáo TP, FP, TN, FN, precision = TP/(TP+FP), recall = TP/(TP+FN), F1 = 2TP/(2TP+FP+FN) và FPR = FP/(FP+TN). Báo thêm recall theo từng kịch bản sức khỏe và trên các lượt sức khỏe có cả năm giá trị vẫn trong ngưỡng mặc định.
- **Theo đợt.** Một đợt gồm các lượt sức khỏe liền nhau của cùng cư dân và cùng kịch bản. Phát hiện đúng đợt khi có ít nhất một TP từ lượt đầu đến lượt cuối của đợt, kể cả hai đầu. Báo cáo tỷ lệ đợt được phát hiện và trung vị độ trễ tính bằng phút từ đầu đợt đến TP đầu tiên, trên các đợt được phát hiện.
- **Lỗi dữ liệu.** Giữ toàn bộ lượt lỗi trong luồng phát lại. Bộ chấm loại các lượt này khỏi ma trận nhầm lẫn sức khỏe cho mọi phương pháp và báo riêng số, tỷ lệ bị báo bất thường theo từng kịch bản lỗi. Ghi `N/A` khi mẫu số bằng 0 hoặc không có đợt được phát hiện để tính độ trễ.
