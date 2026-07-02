import uvicorn
from fastapi import FastAPI
from google import genai
import os

app = FastAPI()

@app.get("/test")
async def test_ai():
    try:
        client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))
        response = client.models.generate_content(
            model='gemini-2.5-flash',
            contents="Say OK"
        )
        return {"response": response.text}
    except Exception as e:
        import traceback
        traceback.print_exc()
        return {"error": str(e)}

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8001)
