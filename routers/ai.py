import logging
import os

from fastapi import APIRouter, Depends, HTTPException, Request
from google import genai
from google.genai import types
from slowapi import Limiter
from slowapi.util import get_remote_address

from data.db import read_data
from middlewares.auth import verify_token, RequireRole

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/ai", tags=["ai"])

# Khởi tạo Gemini client một lần (tái sử dụng thay vì tạo mới mỗi request)
_GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY")
_gemini_client: genai.Client | None = None

# Giới hạn độ dài tin nhắn người dùng (chống tốn API quota)
_MAX_MESSAGE_LENGTH = int(os.environ.get("AI_MAX_MESSAGE_LENGTH", 2000))

# Rate limiter riêng cho AI (10 lần/phút/IP)
_limiter = Limiter(key_func=get_remote_address)


def _get_gemini_client() -> genai.Client:
    """Trả về Gemini client (singleton, lazy init)."""
    global _gemini_client
    if _gemini_client is None:
        if not _GEMINI_API_KEY:
            raise HTTPException(status_code=500, detail="Chưa cấu hình GEMINI_API_KEY trong file .env")
        _gemini_client = genai.Client(api_key=_GEMINI_API_KEY)
    return _gemini_client


@router.post("/chat")
@_limiter.limit("10/minute")
async def ai_chat(request: Request, user: dict = Depends(RequireRole(['ADMIN']))):
    client = _get_gemini_client()

    data = await request.json()
    user_message = data.get("message", "").strip()

    if not user_message:
        raise HTTPException(status_code=400, detail="Tin nhắn không được để trống")
    if len(user_message) > _MAX_MESSAGE_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"Tin nhắn quá dài. Tối đa {_MAX_MESSAGE_LENGTH} ký tự.",
        )

    # Thu thập dữ liệu ngữ cảnh
    tasks = read_data('tasks')
    departments = read_data('departments')
    directors = read_data('directors')

    # Lọc dữ liệu theo quyền
    if user.get('role') == 'LEADER':
        tasks = [t for t in tasks if t.get('phong_chu_tri_id') == user.get('departmentId')]

    # Xây dựng ngữ cảnh rút gọn để tránh vượt quá token limit
    context_lines = []
    for t in tasks:
        dept = next((d for d in departments if d['id'] == t.get('phong_chu_tri_id')), None)
        dept_name = dept['name'] if dept else "N/A"

        dir_name = "N/A"
        if t.get('nguoi_chi_dao'):
            director = next((d for d in directors if d['id'] == t.get('nguoi_chi_dao')), None)
            if director:
                dir_name = director['name']

        status_map = {
            1: 'Đang thực hiện - Trong hạn',
            2: 'Đang thực hiện - Trễ hạn',
            3: 'Hoàn thành - Đúng hạn',
            4: 'Hoàn thành - Trễ hạn'
        }
        status = status_map.get(t.get('tien_do_thuc_hien'), 'Không xác định')

        content = t.get('noi_dung_chi_dao') or t.get('noi_dung') or t.get('thong_bao_ket_luan') or 'Không có nội dung'
        deadline = t.get('thoi_han_hoan_thanh') or t.get('thoi_han_yeu_cau') or 'Không có hạn'

        line = f"- Nhiệm vụ: '{content}', Phòng chủ trì: {dept_name}, Người chỉ đạo: {dir_name}, Hạn: {deadline}, Trạng thái: {status}"
        context_lines.append(line)

    context_str = "\n".join(context_lines)

    system_prompt = f"""Bạn là một Trợ lý AI chuyên môn về Quản lý Nhiệm vụ tại một cơ quan nhà nước.
Nhiệm vụ của bạn là trả lời các câu hỏi của người dùng một cách chính xác, ngắn gọn và hữu ích dựa trên DỮ LIỆU HIỆN TẠI dưới đây.

DỮ LIỆU HIỆN TẠI (Đã được lọc theo quyền của người dùng):
{context_str}

Lưu ý quan trọng:
1. Chỉ trả lời dựa trên dữ liệu hiện tại được cung cấp ở trên. Nếu không có dữ liệu, hãy nói rõ là "Tôi không tìm thấy thông tin này trong dữ liệu hiện tại".
2. Trả lời bằng tiếng Việt, ngắn gọn, lịch sự, dễ hiểu. Có thể dùng markdown để in đậm, tạo danh sách.
3. Không bịa đặt thêm dữ liệu.
"""

    try:
        response = client.models.generate_content(
            model='gemini-2.5-flash',
            contents=user_message,
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
            )
        )
        return {"response": response.text}
    except Exception as e:
        logger.error("[AI] ai_chat error for user %s: %s", user.get('id'), e, exc_info=True)
        raise HTTPException(status_code=500, detail=f"Lỗi kết nối AI. Chi tiết: {str(e)}")
import urllib.request
import urllib.error
import json
from fastapi.responses import JSONResponse

@router.post("/proxy-fetch")
async def proxy_fetch(request: Request):
    """Proxy HTTP requests to bypass browser CORS/Adblockers"""
    data = await request.json()
    url = data.get("url")
    headers = data.get("headers", {})
    body = data.get("body")
    
    req = urllib.request.Request(url, data=body.encode('utf-8') if body else None, headers=headers, method=data.get("method", "POST"))
    try:
        with urllib.request.urlopen(req) as response:
            resp_body = response.read()
            return JSONResponse(status_code=response.status, content=json.loads(resp_body))
    except urllib.error.HTTPError as e:
        resp_body = e.read()
        try:
            return JSONResponse(status_code=e.code, content=json.loads(resp_body))
        except:
            return JSONResponse(status_code=e.code, content={"error": resp_body.decode('utf-8')})
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# Triggers hot-reload
@router.post("/chat-report")
@_limiter.limit("10/minute")
async def ai_chat_report(request: Request, user: dict = Depends(verify_token)):
    client = _get_gemini_client()

    data = await request.json()
    user_message = data.get("message", "").strip()
    cycle_id = data.get("cycleId", "")
    dept_id = data.get("deptId", "")

    if not user_message:
        raise HTTPException(status_code=400, detail="Tin nhắn không được để trống")
    if len(user_message) > _MAX_MESSAGE_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"Tin nhắn quá dài. Tối đa {_MAX_MESSAGE_LENGTH} ký tự.",
        )

    # Thu thập dữ liệu ngữ cảnh
    reports = read_data('reports')
    departments = read_data('departments')

    # Lọc dữ liệu theo chu kỳ và phòng ban nếu có
    if cycle_id:
        reports = [r for r in reports if r.get('cycleId') == cycle_id]
    if dept_id:
        reports = [r for r in reports if r.get('departmentId') == dept_id]

    # Lọc dữ liệu theo quyền
    if user.get('role') == 'LEADER':
        reports = [r for r in reports if r.get('departmentId') == user.get('departmentId')]

    # Xây dựng ngữ cảnh rút gọn để tránh vượt quá token limit
    context_lines = []
    for r in reports:
        dept = next((d for d in departments if d['id'] == r.get('departmentId')), None)
        dept_name = dept['name'] if dept else "N/A"

        status_map = {
            'DRAFT': 'Bản nháp',
            'SUBMITTED': 'Đã gửi',
            'APPROVED': 'Đã duyệt',
            'REJECTED': 'Đã trả lại'
        }
        status = status_map.get(r.get('status'), 'Không xác định')

        main_works = r.get('mainAgencyWorks') or 'Không có nội dung'
        focus_works = r.get('focusWorksThisWeek') or 'Không có nội dung'

        line = f"- Báo cáo của phòng: {dept_name}, Trạng thái: {status}\n  + Kết quả: {main_works[:200]}...\n  + Trọng tâm: {focus_works[:200]}..."
        context_lines.append(line)

    context_str = "\n".join(context_lines)

    system_prompt = f"""Bạn là một Trợ lý AI chuyên môn về Quản lý Báo cáo tại một cơ quan nhà nước.
Nhiệm vụ của bạn là trả lời các câu hỏi của người dùng một cách chính xác, ngắn gọn và hữu ích dựa trên DỮ LIỆU BÁO CÁO dưới đây.

DỮ LIỆU HIỆN TẠI (Đã được lọc theo quyền của người dùng):
{context_str}

Lưu ý quan trọng:
1. Chỉ trả lời dựa trên dữ liệu báo cáo hiện tại được cung cấp ở trên. Nếu không có dữ liệu, hãy nói rõ là "Tôi không tìm thấy thông tin này trong dữ liệu hiện tại".
2. Trả lời bằng tiếng Việt, ngắn gọn, lịch sự, dễ hiểu. Có thể dùng markdown để in đậm, tạo danh sách.
3. Không bịa đặt thêm dữ liệu.
"""

    try:
        response = client.models.generate_content(
            model='gemini-2.5-flash',
            contents=user_message,
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
            )
        )
        return {"response": response.text}
    except Exception as e:
        logger.error("[AI] ai_chat_report error for user %s: %s", user.get('id'), e, exc_info=True)
        raise HTTPException(status_code=500, detail=f"Lỗi kết nối AI. Chi tiết: {str(e)}")
