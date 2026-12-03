# Cơ chế phân công & leo thang khi không có ai nhận cảnh báo

> Ghi chú: Trong mã nguồn hiện tại (`agent/notifier.py` và `data/patients.json`), hệ thống mới chỉ in cảnh báo ra console và lưu log JSONL, chưa triển khai cơ chế xác nhận (`ACK`) và leo thang tự động. Tài liệu này mô tả thiết kế đề xuất khi không có người nhận cảnh báo.

## 1. Theo dõi trạng thái xác nhận (`ACK`)

Mỗi cảnh báo phát ra có một mã sự cố (`alert_id`) và vòng đời:

- `NEW` → `NOTIFIED` (đã gửi) → `ACK` (có người bấm **"Tôi nhận xử lý"**) → `RESOLVED` (đã xử lý xong).
- Chỉ cần **1 người bấm `ACK`**, hệ thống dừng leo thang để tránh làm phiền nhiều người cùng lúc (và hiển thị rõ *ai đang xử lý*).

## 2. Phân công theo tầng (Escalation Tiers) dựa trên ca trực

Hệ thống cần một bảng danh sách **ca trực hiện tại** (điều dưỡng phụ trách, bác sĩ trực, trưởng ca) và đếm thời gian chờ theo mức độ:

- **Với mức `WARNING` (cảnh báo sớm):**
  - **Tầng 1 (0 phút):** Gửi cho **điều dưỡng phụ trách** bệnh nhân đó (hoặc người trực chính trong ca).
  - **Tầng 2 (sau 3–5 phút chưa `ACK`):** Tự động chuyển tiếp cho **điều dưỡng dự phòng / bác sĩ trực**.
  - **Tầng 3 (sau 10 phút chưa `ACK`):** Gửi đồng loạt cho **nhóm trực khoa / trưởng ca**.

- **Với mức `CRITICAL` (nguy kịch):**
  - **Tầng 1 (0 phút):** Gửi **đồng thời** cho cả điều dưỡng phụ trách + bác sĩ trực (không chờ từng bước).
  - **Tầng 2 (sau 1–2 phút chưa `ACK`):** Leo thang ngay lên **tất cả bác sĩ trong ca + trưởng khoa** và kích hoạt **báo động tại trạm điều dưỡng** (còi/màn hình trung tâm).

## 3. Khi không ai có mặt / mất kết nối

- Nếu hết tất cả các tầng vẫn không có `ACK`, hệ thống đánh dấu trạng thái `UNACKNOWLEDGED` trong log, giữ cảnh báo đỏ trên màn hình giám sát trung tâm và phát âm thanh tại chỗ để bất kỳ nhân viên nào ở gần đều thấy.
- Nếu dùng cho mô hình **tại nhà** thay vì bệnh viện, tầng cuối có thể tự động gọi/nhắn cho `caregiver` đã lưu sẵn trong `data/patients.json` hoặc người thân dự phòng.
