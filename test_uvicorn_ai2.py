import uvicorn
from fastapi import FastAPI
from google import genai
import os
from dotenv import load_dotenv

load_dotenv()
app = FastAPI()

@app.get("/test2")
async def test_ai2():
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
        return {"error": str(type(e).__name__) + ": " + str(e)}

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8002)
