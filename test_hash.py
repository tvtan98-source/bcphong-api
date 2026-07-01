import json
import os
from passlib.context import CryptContext

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# Đọc hash từ database
with open(r"d:\BCPHONG\database\users.json", "r", encoding="utf-8") as f:
    users = json.load(f)

admin = next((u for u in users if u["username"] == "admin"), None)
if admin:
    print(f"Admin hash: {admin['password'][:30]}...")
    print(f"Test 'admin123321': {pwd_context.verify('admin123321', admin['password'])}")
    print(f"Test 'ChangeMe@2024!': {pwd_context.verify('ChangeMe@2024!', admin['password'])}")
else:
    print("Không tìm thấy admin!")
