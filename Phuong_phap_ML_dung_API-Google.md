**Phuong\_phap\_ML\_dung\_API-Google**

\-------------------------------

Với đa số dự án phần mềm, kết hợp System Instructions + RAG đã giải quyết được hơn 90% nhu cầu mà chi phí và độ phức tạp thấp hơn nhiều.





2\. Gemini có bị lấy nhầm thông tin từ bên ngoài không?

* Câu trả lời phụ thuộc vào cách bạn cấu hình API. Có 2 nguồn "thông tin bên ngoài" dễ gây nhiễu:

  * **Dữ liệu trực tiếp từ Internet**: Mặc định khi gọi Gemini API thuần túy, mô hình không tự động truy cập Internet. Nó chỉ lấy thông tin từ web khi bạn chủ động bật công cụ google\_search (Grounding with Google Search) trong cấu hình request.
  * **Kiến thức nền có sẵn \& Ảo giác (Hallucination):** Đây mới là rủi ro lớn nhất. Vì mô hình đã được huấn luyện sẵn trên dữ liệu khổng lồ trước đó, nếu dữ liệu dự án bạn cung cấp bị thiếu hoặc người dùng hỏi câu nằm ngoài phạm vi tài liệu, Gemini có xu hướng tự lấy kiến thức nền sẵn có hoặc tự suy diễn để lấp vào chỗ trống.



\-------------------------------

**Lớp xử lý,Công nghệ,Nhiệm vụ chính**

Lớp 1: Lọc thô \& So sánh cứng,Code Backend (Python/Node.js) hoặc Edge Gateway,"So sánh toán học trực tiếp (if SpO2 < min\_threshold). Chạy trong <1ms, miễn phí, chính xác 100%, không bao giờ ảo giác."

Lớp 2: Phân tích ngữ cảnh \& Cảnh báo,Gemini API (dòng Flash),Chỉ kích hoạt khi Lớp 1 phát hiện chỉ số chạm ngưỡng hoặc có chuỗi biến động bất thường. Gemini sẽ đối chiếu đa chỉ số với bệnh nền riêng của từng cụ để phân loại mức độ nghiêm trọng và tạo cảnh báo dễ hiểu cho người thân/điều dưỡng.



**4 cấu hình Gemini API để chống ảo giác \& khóa dữ liệu ngoài**

* Để áp dụng đúng nguyên tắc trong tài liệu của bạn vào bài toán này, hãy thiết lập request API theo 4 bước sau:
* Tắt hoàn toàn google\_search: Không khai báo công cụ tìm kiếm trong cấu hình request. Khi đó, Gemini bị ngắt kết nối hoàn toàn khỏi Internet và chỉ xử lý dữ liệu bạn truyền vào.
* Dùng Structured Outputs (response\_schema): Ép Gemini trả về dữ liệu theo đúng cấu trúc JSON Schema định sẵn (ví dụ: is\_exceeded, severity, alerts) thay vì văn bản tự do, giúp backend đọc kết quả và kích hoạt còi/thông báo tự động mà không lo sai định dạng.
* Nạp ngưỡng cá nhân hóa (RAG/Database) + System Instructions chặt chẽ:
* Người cao tuổi có ngưỡng an toàn khác nhau (ví dụ: cụ bị bệnh phổi tắc nghẽn mãn tính COPD có mức SpO2 nền 88–92%, khác với người thường <94% mới nguy hiểm). Hãy truy vấn bảng ngưỡng riêng của từng bệnh nhân từ database và đính kèm thẳng vào prompt.
* Đặt luật cấm (Negative Constraints) trong System Instructions: Chỉ được đối chiếu số liệu IoT với bảng ngưỡng đính kèm; tuyệt đối không tự lấy kiến thức y khoa bên ngoài để phán đoán nếu thiếu dữ liệu.
* Đặt temperature = 0: Triệt tiêu tính sáng tạo/ngẫu nhiên của mô hình, giúp cùng một bộ chỉ số đầu vào luôn cho ra một kết quả đánh giá nhất quán.

\-------------------------------

**Code mẫu triển khai (Python - google-genai SDK)**

Đoạn mã dưới đây minh họa cách gọi Gemini API sử dụng System Instructions, Structured Outputs và dữ liệu ngưỡng cá nhân hóa:

\-------------------------------

import json

from google import genai

from google.genai import types

from pydantic import BaseModel, Field

from typing import Literal



client = genai.Client()



\# 1. Định nghĩa cấu trúc JSON đầu ra bắt buộc (Structured Output)

class MetricAlert(BaseModel):

&#x20;   metric\_name: str = Field(description="Tên chỉ số vượt ngưỡng")

&#x20;   measured\_value: float = Field(description="Giá trị đo được từ IoT")

&#x20;   allowed\_range: str = Field(description="Ngưỡng cho phép theo hồ sơ bệnh nhân")

&#x20;   status: Literal\["NORMAL", "WARNING", "CRITICAL", "UNKNOWN\_THRESHOLD"]



class HealthCheckResult(BaseModel):

&#x20;   is\_exceeded: bool = Field(description="True nếu có ít nhất 1 chỉ số vượt ngưỡng")

&#x20;   overall\_severity: Literal\["NORMAL", "WARNING", "CRITICAL"]

&#x20;   alerts: list\[MetricAlert]

&#x20;   caregiver\_message: str = Field(

&#x20;       description="Thông báo ngắn gọn, rõ ràng cho người chăm sóc dựa trên hồ sơ"

&#x20;   )



\# 2. System Instructions khóa chặt phạm vi suy luận

SYSTEM\_PROMPT = """

Bạn là hệ thống AI giám sát chỉ số sinh tồn IoT cho người cao tuổi.

QUY TẮC BẮT BUỘC:

1\. CHỈ sử dụng bảng 'ngưỡng\_cá\_nhân' được cung cấp trong dữ liệu đầu vào để đối chiếu.

2\. TUYỆT ĐỐI KHÔNG dùng kiến thức y khoa bên ngoài để tự đặt ngưỡng.

3\. Nếu một chỉ số IoT không có trong bảng ngưỡng cá nhân, đánh dấu status là 'UNKNOWN\_THRESHOLD'.

4\. Phân tích kết hợp các chỉ số (ví dụ: nhịp tim cao kèm SpO2 thấp) để đưa ra mức độ overall\_severity phù hợp.

"""



\# 3. Dữ liệu thực tế từ Database (RAG/Profile) + Thiết bị IoT

patient\_context = {

&#x20;   "patient\_name": "Nguyễn Văn A (78 tuổi)",

&#x20;   "medical\_notes": "Tiền sử tăng huyết áp, COPD nhẹ",

&#x20;   "nguong\_ca\_nhan": {

&#x20;       "heart\_rate\_bpm": {"min": 55, "max": 100, "critical\_max": 120},

&#x20;       "spo2\_percent": {"min": 90, "critical\_min": 88},

&#x20;       "systolic\_bp\_mmhg": {"min": 100, "max": 145, "critical\_max": 165}

&#x20;   },

&#x20;   "du\_lieu\_iot\_hien\_tai": {

&#x20;       "heart\_rate\_bpm": 112,

&#x20;       "spo2\_percent": 89,

&#x20;       "systolic\_bp\_mmhg": 150

&#x20;   }

}



\# 4. Gọi Gemini API (Không bật google\_search, temperature=0)

response = client.models.generate\_content(

&#x20;   model="gemini-2.5-flash",

&#x20;   contents=json.dumps(patient\_context, ensure\_ascii=False),

&#x20;   config=types.GenerateContentConfig(

&#x20;       system\_instruction=SYSTEM\_PROMPT,

&#x20;       temperature=0.0,

&#x20;       response\_mime\_type="application/json",

&#x20;       response\_schema=HealthCheckResult,

&#x20;   ),

)



print(response.text)

\-------------------------------



