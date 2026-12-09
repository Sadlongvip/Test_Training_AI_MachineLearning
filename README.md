<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/1fb09403-26e0-4cc6-857f-6bba579d52f3

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Cấu hình theo dõi sinh tồn

Các giá trị trong [`config/monitoring.json`](config/monitoring.json) là **giá trị minh họa, chưa duyệt**. Tệp chứa ngưỡng cho hồ sơ mới và dữ liệu mẫu, tham số xu hướng, trọng số và mốc điểm bất thường, ngưỡng Z-score, thời gian chống lặp và thời gian leo thang cảnh báo.

Chỉnh tệp rồi khởi động lại máy chủ để áp dụng cấu hình cho lượt đo và cảnh báo mới. Với bệnh nhân đã có hồ sơ, chỉnh ngưỡng trong tab hồ sơ bệnh nhân. Các lượt đo và cảnh báo đã lưu giữ kết quả tại thời điểm tạo.
