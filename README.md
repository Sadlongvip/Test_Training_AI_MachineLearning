# VitalCare · Theo dõi sinh tồn và cảnh báo

VitalCare là bản mẫu web theo dõi chỉ số sinh tồn theo từng bệnh nhân. Dashboard nhận lượt đo từ biểu mẫu, JSON theo định dạng thiết bị hoặc bộ mô phỏng, với tùy chọn phát lại dữ liệu mẫu JSON và CSV. Hệ thống đối chiếu số đo với ngưỡng trong hồ sơ, hiển thị xu hướng và đưa các cảnh báo vào hàng đợi để điều dưỡng tiếp nhận, theo dõi và đóng. Dashboard cũng hỗ trợ quản lý hồ sơ bệnh nhân, ghi nhận lịch sử khám, cập nhật đơn thuốc và xác nhận cấp phát.

**Các ngưỡng sinh tồn, điểm bất thường và thời gian cảnh báo là giá trị minh họa, chưa duyệt.** Dự án dùng các giá trị này và dữ liệu mẫu để trình diễn luồng phần mềm.

## Hệ thống hoạt động như thế nào?

1. **Nhận lượt đo.** Máy chủ Express nhận JSON qua `POST /api/readings`. Lượt đo gồm mã bệnh nhân và các số đo như nhịp tim, SpO₂, huyết áp và nhiệt độ. Bộ mô phỏng trên máy chủ cũng đưa dữ liệu qua luồng xử lý này.
2. **Lớp 1 — Kiểm tra ngưỡng.** Máy chủ chuẩn hóa số đo, đối chiếu với ngưỡng trong hồ sơ bệnh nhân và kiểm tra xu hướng tiệm cận ngưỡng. Lớp 1 quyết định mức cảnh báo và tuyến leo thang. Hệ thống chống cảnh báo lặp theo thời gian cấu hình và cho phép tạo cảnh báo mới khi mức tăng từ `WARNING` lên `CRITICAL`.
3. **Lớp 2 — Tóm tắt bất thường tại chỗ.** Máy chủ tính `anomaly_score` từ 0 đến 100, xác định mức cần chú ý và hiển thị các tổ hợp số đo như SpO₂ thấp đồng thời nhịp tim cao. Điểm này tóm tắt độ bất thường của lượt đo, không phải xác suất nguy hiểm.
4. **Lớp 3 — Gemini và hậu kiểm.** Gemini tắt mặc định ở mỗi lần khởi động. Sau khi bật và cấu hình API key, chỉ các lượt mô phỏng do máy chủ tạo độc lập mới đủ điều kiện gọi Gemini khi lớp 1 ghi nhận dấu hiệu cần xem xét. Với cảnh báo `CRITICAL`, máy chủ tạo, lưu và trả cảnh báo ngay. Ghi chú hợp lệ được bổ sung sau nếu lượt đo đủ điều kiện gọi Gemini.

Dashboard React cập nhật qua `GET /api/state`. Máy chủ lưu hồ sơ, lượt đo, cảnh báo, lịch sử khám và đơn thuốc vào `data/clinical-state.json`. Khi khởi tạo dữ liệu mới, máy chủ dùng các hồ sơ và lượt đo mẫu trong `server/seedData.ts`.

### Vòng đời cảnh báo

Theo UC15–17, cảnh báo đi qua **Mới → Đang xem xét → Đang xử lý → Đã xử lý → Đã đóng**. Điều dưỡng có thể ghi nhận đã tiếp nhận (ACK) ở bất kỳ bước nào trước khi đóng. ACK chỉ lưu tên người tiếp nhận và thời điểm. Để đóng, người thao tác phải nhập tên và chọn **Xác nhận** hoặc **Báo nhầm**. Hệ thống lưu kết quả cùng tên và thời điểm đóng.

### Giới hạn truy cập của bản PoC

Bản PoC chưa có đăng nhập hoặc kiểm tra vai trò trên các API. Người truy cập được API có thể cập nhật cảnh báo, hồ sơ và đơn thuốc. Tên người thao tác là thông tin tự khai. Chỉ dùng bản này trong môi trường thử nghiệm và không đưa nguyên trạng vào hệ thống chính.

## Agent AI Gemini làm gì?

Máy chủ gọi Agent Gemini trên đám mây qua Google Gen AI SDK với model `gemini-4-hydrogen`. Payload chỉ chứa các giá trị số mô phỏng của lượt hiện tại, gồm nhịp tim, SpO₂, huyết áp và nhiệt độ. Hồ sơ bệnh nhân, tuổi, giới, bệnh sử, mã định danh và lịch sử đo được xử lý tại chỗ. [Tài liệu model của Google](https://aistudio.google.com/docs/models/gemini-4-hydrogen)

- Gemini có thể chọn tối đa ba mã chỉ số để nhấn mạnh. Máy chủ lọc các mã theo kết quả lớp 1 và dựng ghi chú từ nhãn, giá trị và đơn vị đo. Văn bản tự do từ mô hình bị loại bỏ.
- Khi Gemini đề xuất mức cao hơn lớp 1, dashboard hiển thị **“AI đề xuất – cần điều dưỡng xem lại”**. Mức cảnh báo và tuyến leo thang vẫn lấy từ lớp 1.
- Prompt giới hạn Gemini ở việc mô tả số đo và cấm chẩn đoán, suy đoán nguyên nhân, tính nguy cơ y khoa hoặc đề xuất thuốc. Nhân viên nhập và quản lý đơn thuốc qua giao diện riêng.
- Nếu chưa thiết lập API key, tắt Gemini hoặc yêu cầu Gemini lỗi hay quá 18 giây, máy chủ dùng kết quả đánh giá tại chỗ. Có thể bật hoặc tắt **Gemini Lớp 3** trong thanh bên.

## Chạy dự án trên máy local

**Yêu cầu** · Node.js 22.12 trở lên và npm. Chạy lệnh từ thư mục gốc chứa `package.json`.

### 1. Cài thư viện

```sh
npm ci
```

### 2. Gán API key Gemini vào `.env`

1. Đăng nhập Google AI Studio, tạo hoặc sao chép API key của dự án. [Trang quản lý API key](https://aistudio.google.com/apikey)
2. Nếu chưa có `.env`, sao chép từ mẫu. Nếu đã có `.env`, mở tệp hiện tại để thêm hoặc cập nhật khóa.

   **PowerShell**

   ```powershell
   Copy-Item .env.example .env
   ```

   **Bash hoặc Zsh**

   ```sh
   cp .env.example .env
   ```

3. Trong `.env` ở cùng cấp với `package.json`, thay chuỗi mẫu bằng khóa thật do Google cấp. `PORT` là tùy chọn và mặc định là `3000`.

   ```dotenv
   GEMINI_API_KEY="DAN_API_KEY_GOOGLE_VAO_DAY"
   PORT=3000
   ```

Máy chủ đọc `.env` khi khởi động. Giữ khóa trong tệp này và khởi động lại máy chủ sau khi đổi khóa. Git bỏ qua `.env`. Để chạy với hai lớp tại chỗ, bỏ trống `GEMINI_API_KEY` và tắt **Gemini Lớp 3** trên giao diện.

### 3. Khởi động web và thử một lượt đo

```sh
npm run dev
```

Mở [dashboard](http://localhost:3000). Chọn **Mô phỏng IoT & AI**, chọn bệnh nhân mẫu và gửi một lượt đo bất thường. Mở hàng đợi cảnh báo để xem kết quả, tiếp nhận hoặc đóng cảnh báo. Bộ mô phỏng tự động chạy khi máy chủ khởi động và có thể tạm dừng bằng nút **Tự động** trên dashboard.

Mở [API kiểm tra trạng thái](http://localhost:3000/api/health) để xem `model` và `gemini_available`. Giá trị `true` nghĩa là máy chủ đã nhận khóa theo kiểm tra cục bộ. Để kiểm tra Gemini, bật **Gemini Lớp 3** rồi dùng **Giả lập bất thường** hoặc phát lại dữ liệu mẫu JSON/CSV. Các lượt gửi từ biểu mẫu và **Payload ESP32 JSON** đi qua hai lớp tại chỗ, kể cả khi Gemini đang bật.

| Lệnh | Mục đích |
| --- | --- |
| `npm run dev` | Chạy Express và Vite để phát triển web lẫn API. |
| `npm run lint` | Kiểm tra kiểu TypeScript. |
| `npm run build` | Tạo bản dựng frontend trong `dist/`. |

## Cấu hình và cấu trúc mã nguồn

Chỉnh [`config/monitoring.json`](config/monitoring.json) để thay đổi ngưỡng mặc định, trọng số và mốc điểm bất thường, ngưỡng Z-score, thời gian chống lặp hoặc leo thang. Khởi động lại máy chủ để áp dụng cho lượt đo và cảnh báo mới. Với bệnh nhân đã có hồ sơ, chỉnh ngưỡng trực tiếp trong tab **Hồ sơ bệnh nhân**. Các lượt đo và cảnh báo đã lưu giữ kết quả tại thời điểm tạo.

| Vị trí | Vai trò |
| --- | --- |
| [`src/`](src/) | Dashboard React, giao diện mô phỏng, hồ sơ và hàng đợi cảnh báo. |
| [`server.ts`](server.ts) | Khởi động Express, cung cấp API và phục vụ giao diện. |
| [`server/pipeline.ts`](server/pipeline.ts) | Đánh giá ba lớp, gọi Gemini và lọc phản hồi. |
| [`server/store.ts`](server/store.ts) | Xử lý nghiệp vụ, lưu lượt đo, cảnh báo và hồ sơ. |
| [`server/simulator.ts`](server/simulator.ts) | Sinh số đo tự động và tạo các tình huống kiểm thử. |
| [`esp32_health_monitor/`](esp32_health_monitor/) | Firmware Arduino đọc cảm biến hoặc sinh dữ liệu mẫu rồi phát JSON qua MQTT. |

## Thử dữ liệu từ ESP32

Firmware gửi số đo lên broker MQTT. Web nhận số đo qua HTTP. Để thử nhanh, lấy JSON từ MQTT và dán vào mục **Payload ESP32 JSON** trong **Mô phỏng IoT & AI**. Để truyền tự động, cần một cầu nối đọc topic MQTT và chuyển JSON sang `POST /api/readings`. [Hướng dẫn cấu hình firmware](esp32_health_monitor/README.md)

Xem thêm [hợp đồng dữ liệu và HTTP API](public/assets/aistudio/WEB_DATA_SPEC_aebb0bc4.md).
