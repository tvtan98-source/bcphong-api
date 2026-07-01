import os
import sys
from dotenv import load_dotenv
from google import genai

# Ensure output is UTF-8 encoded
sys.stdout.reconfigure(encoding='utf-8')

load_dotenv()

api_key = os.getenv("GEMINI_API_KEY")
print(f"API Key loaded: {'Yes' if api_key else 'No'}")
if api_key:
    print(f"Key starts with: {api_key[:10]}...")
    
    try:
        client = genai.Client(api_key=api_key)
        
        print("\nKết nối thành công! Thử gọi AI...")
        response = client.models.generate_content(
            model='gemini-2.5-flash',
            contents="Say 'OK' if you can hear me."
        )
        print("\nAI phản hồi:")
        print(response.text)
    except Exception as e:
        print("\nLỗi kết nối hoặc API Key không hợp lệ:")
        print(e)
else:
    print("Không tìm thấy GEMINI_API_KEY trong file .env")
