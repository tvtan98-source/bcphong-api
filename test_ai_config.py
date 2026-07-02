import os
import sys
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()
api_key = os.getenv("GEMINI_API_KEY")
client = genai.Client(api_key=api_key)

try:
    response = client.models.generate_content(
        model='gemini-2.5-flash',
        contents="Say OK",
        config=types.GenerateContentConfig(
            system_instruction="You are a helpful assistant."
        )
    )
    print("Success:", response.text)
except Exception as e:
    import traceback
    traceback.print_exc()
    print("Error:", e)
