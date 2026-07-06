import httpx

def run_test():
    client = httpx.Client(base_url="http://localhost:3000", follow_redirects=True)
    res = client.post("/api/auth/login", json={"username": "admin", "password": "ChangeMe@2024!"})
    print("Login:", res.status_code)
    token = res.json().get("token")
    if not token:
        print("Failed to get token", res.text)
        return
    client.headers["Authorization"] = f"Bearer {token}"

    task_data = {
        "taskType": 1,
        "thang_thuc_hien": "2026-07",
        "so_phat_hanh": "123",
        "trich_yeu": "test",
        "noi_dung_chi_dao": "test",
        "nguoi_chi_dao": "test",
        "nguoi_theo_doi": "test",
        "thoi_han_hoan_thanh": "2026-07-31",
        "phong_chu_tri_id": "0d78ed73-e7f8-49e0-a91d-7157fac1a161"
    }

    res2 = client.post("/api/tasks", json=task_data)
    print("Create Task (no trailing slash):", res2.status_code, res2.text)
    
    res3 = client.post("/api/tasks/", json=task_data)
    print("Create Task (with trailing slash):", res3.status_code, res3.text)

if __name__ == "__main__":
    run_test()
