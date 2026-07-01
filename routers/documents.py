import logging
import os
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from fastapi.responses import FileResponse

from data.db import read_data, write_data, append_data
from middlewares.auth import verify_token

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/documents", tags=["documents"])

UPLOAD_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '../uploads/documents'))
os.makedirs(UPLOAD_DIR, exist_ok=True)

# Giới hạn kích thước file (10MB)
MAX_FILE_SIZE = int(os.environ.get('MAX_UPLOAD_SIZE', 10 * 1024 * 1024))

# Các extension được phép upload
ALLOWED_EXTENSIONS = {'.pdf', '.doc', '.docx', '.xls', '.xlsx', '.png', '.jpg', '.jpeg', '.zip'}


def _resolve_safe_path(relative_path: str) -> str:
    """
    Chuyển relative_path thành absolute path và kiểm tra nằm trong UPLOAD_DIR.
    Chống path traversal attack (ví dụ: ../../etc/passwd).
    """
    abs_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', relative_path))
    if not abs_path.startswith(UPLOAD_DIR):
        raise HTTPException(status_code=400, detail="Đường dẫn file không hợp lệ.")
    return abs_path


def _validate_file(filename: str, content: bytes) -> str:
    """Kiểm tra extension và kích thước file. Trả về extension đã xử lý."""
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Định dạng file không được phép. Chỉ chấp nhận: {', '.join(ALLOWED_EXTENSIONS)}",
        )
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=413,
            detail=f"File quá lớn. Giới hạn tối đa: {MAX_FILE_SIZE // (1024 * 1024)}MB.",
        )
    return ext


@router.get("")
def get_documents(user: dict = Depends(verify_token)):
    documents = read_data('documents')
    documents.sort(key=lambda x: x.get('uploaded_at', ''), reverse=True)
    return documents


@router.post("")
async def upload_document(
    doc_number: str = Form(""),
    agency: str = Form(""),
    excerpt: str = Form(""),
    external_link: str = Form(""),
    file: Optional[UploadFile] = File(None),
    user: dict = Depends(verify_token),
):
    os.makedirs(UPLOAD_DIR, exist_ok=True)

    file_id = str(uuid.uuid4())
    file_path_str = ""
    original_name_str = ""
    size_int = 0

    if file is not None and file.filename:
        content = await file.read()
        ext = _validate_file(file.filename, content)

        safe_filename = f"{file_id}{ext}"
        dest_path = os.path.join(UPLOAD_DIR, safe_filename)

        with open(dest_path, "wb") as f:
            f.write(content)

        file_path_str = f"uploads/documents/{safe_filename}"
        original_name_str = file.filename
        size_int = len(content)

    new_doc = {
        "id": file_id,
        "doc_number": doc_number,
        "agency": agency,
        "excerpt": excerpt,
        "external_link": external_link,
        "original_name": original_name_str,
        "file_path": file_path_str,
        "size": size_int,
        "uploaded_by": user['id'],
        "uploaded_by_name": user.get('fullName', user.get('username', 'Unknown')),
        "uploaded_at": datetime.now(timezone.utc).isoformat(),
    }

    append_data('documents', new_doc)
    return {"message": "Thêm tài liệu thành công", "document": new_doc}


@router.put("/{doc_id}")
async def update_document(
    doc_id: str,
    doc_number: Optional[str] = Form(None),
    agency: Optional[str] = Form(None),
    excerpt: Optional[str] = Form(None),
    external_link: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
    user: dict = Depends(verify_token),
):
    documents = read_data('documents')
    doc_index = next((i for i, d in enumerate(documents) if d['id'] == doc_id), -1)

    if doc_index == -1:
        raise HTTPException(status_code=404, detail="Không tìm thấy tài liệu")

    doc = documents[doc_index]

    if user['role'] != 'ADMIN' and doc['uploaded_by'] != user['id']:
        raise HTTPException(status_code=403, detail="Không có quyền sửa tài liệu này")

    if doc_number is not None:
        doc['doc_number'] = doc_number
    if agency is not None:
        doc['agency'] = agency
    if excerpt is not None:
        doc['excerpt'] = excerpt
    if external_link is not None:
        doc['external_link'] = external_link

    if file is not None and file.filename:
        content = await file.read()
        ext = _validate_file(file.filename, content)

        safe_filename = f"{doc_id}{ext}"
        dest_path = os.path.join(UPLOAD_DIR, safe_filename)

        # Xóa file cũ nếu khác file mới
        if doc.get('file_path'):
            try:
                old_path = _resolve_safe_path(doc['file_path'])
                if old_path != dest_path and os.path.exists(old_path):
                    os.remove(old_path)
            except HTTPException:
                pass  # Bỏ qua nếu path cũ không hợp lệ

        with open(dest_path, "wb") as f:
            f.write(content)

        doc['original_name'] = file.filename
        doc['file_path'] = f"uploads/documents/{safe_filename}"
        doc['size'] = len(content)

    documents[doc_index] = doc
    write_data('documents', documents)
    return {"message": "Cập nhật thành công", "document": doc}


@router.delete("/{doc_id}")
def delete_document(doc_id: str, user: dict = Depends(verify_token)):
    documents = read_data('documents')
    doc_index = next((i for i, d in enumerate(documents) if d['id'] == doc_id), -1)

    if doc_index == -1:
        raise HTTPException(status_code=404, detail="Không tìm thấy tài liệu")

    doc = documents[doc_index]

    if user['role'] != 'ADMIN' and doc['uploaded_by'] != user['id']:
        raise HTTPException(status_code=403, detail="Không có quyền xóa tài liệu này")

    if doc.get('file_path'):
        try:
            file_path = _resolve_safe_path(doc['file_path'])
            if os.path.exists(file_path):
                os.remove(file_path)
        except (HTTPException, Exception) as e:
            logger.warning("[DOCS] Không thể xóa file vật lý: %s – %s", doc.get('file_path'), e)

    documents.pop(doc_index)
    write_data('documents', documents)
    return {"message": "Xóa thành công"}


@router.get("/{doc_id}/download")
def download_document(doc_id: str, user: dict = Depends(verify_token)):
    documents = read_data('documents')
    doc = next((d for d in documents if d['id'] == doc_id), None)

    if not doc:
        raise HTTPException(status_code=404, detail="Không tìm thấy tài liệu")

    if not doc.get('file_path'):
        raise HTTPException(status_code=404, detail="Tài liệu không có file đính kèm")

    # Kiểm tra path traversal trước khi trả file
    file_path = _resolve_safe_path(doc['file_path'])

    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Không tìm thấy file vật lý")

    return FileResponse(path=file_path, filename=doc['original_name'])
