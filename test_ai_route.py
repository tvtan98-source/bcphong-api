import asyncio
from fastapi import Request
from main import app
from fastapi.testclient import TestClient

client = TestClient(app)

# We need to authenticate to get past verify_token
# But wait, ai_chat route requires Admin role
# Let's bypass or just use the DB's admin user to get a token
import os
from data.db import read_data, pwd_context
from middlewares.auth import SECRET_KEY
import jwt
from datetime import datetime, timedelta, timezone

users = read_data('users')
admin = next((u for u in users if u['role'] == 'ADMIN'), None)
if admin:
    payload = {
        'id': admin['id'],
        'role': admin['role'],
        'departmentId': admin['departmentId'],
        'fullName': admin['fullName'],
        'exp': datetime.now(timezone.utc) + timedelta(hours=24),
    }
    token = jwt.encode(payload, SECRET_KEY, algorithm="HS256")
    
    # Try the ai_chat route
    response = client.post(
        "/api/ai/chat",
        json={"message": "Hello AI"},
        cookies={"token": token}
    )
    print("Status code:", response.status_code)
    print("Response JSON:", response.json())
else:
    print("No admin user found")
