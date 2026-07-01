import json
import logging
import os
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Request
from fastapi.responses import StreamingResponse

from data.db import read_data, write_data
from middlewares.auth import verify_token, RequireRole
from utils.export import export_excel, export_pdf, export_word
from utils.text import remove_accents

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/reports", tags=["reports"])

UPLOAD_DIR = os.path.abspath(os.path.join(os.path.dirname(os.path.dirname(__file__)), 'public', 'uploads'))
os.makedirs(UPLOAD_DIR, exist_ok=True)

# Giới hạn file upload 10MB
MAX_FILE_SIZE = int(os.environ.get('MAX_UPLOAD_SIZE', 10 * 1024 * 1024))
ALLOWED_REPORT_EXTENSIONS = {'.pdf', '.doc', '.docx', '.xls', '.xlsx', '.png', '.jpg', '.jpeg'}


def _save_attachment(attachment: UploadFile, content: bytes) -> tuple[str, str]:
    """
    Lưu file đính kèm báo cáo, trả về (attachmentUrl, attachmentName).
    Kiểm tra extension và kích thước.
    """
    ext = os.path.splitext(attachment.filename)[1].lower()
    if ext not in ALLOWED_REPORT_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Định dạng file không hỗ trợ. Chỉ chấp nhận: {', '.join(ALLOWED_REPORT_EXTENSIONS)}",
        )
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=413,
            detail=f"File quá lớn. Giới hạn tối đa: {MAX_FILE_SIZE // (1024 * 1024)}MB.",
        )

    # Dùng UUID để tránh filename do người dùng kiểm soát bị lợi dụng
    unique_id = str(uuid.uuid4())
    ext = os.path.splitext(attachment.filename)[1].lower()
    filename = f"{unique_id}{ext}"
    file_path = os.path.join(UPLOAD_DIR, filename)

    with open(file_path, "wb") as f:
        f.write(content)

    return f"/uploads/{filename}", attachment.filename


def _build_report_payload(
    report: dict,
    *,
    mainAgencyWorks=None,
    mainDepartmentWorks=None,
    focusWorksThisWeek=None,
    digitalTransformationWorks=None,
    status=None,
    feedback=None,
    custom_attrs=None,
    attachmentUrl=None,
    attachmentName=None,
) -> dict:
    """Xây dựng dict cập nhật cho report, giữ nguyên giá trị cũ nếu param là None."""
    payload = {
        'mainAgencyWorks': mainAgencyWorks if mainAgencyWorks is not None else report.get('mainAgencyWorks'),
        'mainDepartmentWorks': mainDepartmentWorks if mainDepartmentWorks is not None else report.get('mainDepartmentWorks'),
        'focusWorksThisWeek': focusWorksThisWeek if focusWorksThisWeek is not None else report.get('focusWorksThisWeek'),
        'digitalTransformationWorks': digitalTransformationWorks if digitalTransformationWorks is not None else report.get('digitalTransformationWorks'),
        'custom_attributes': custom_attrs if custom_attrs is not None else report.get('custom_attributes', {}),
        'status': status if status is not None else report.get('status'),
        'attachmentUrl': attachmentUrl,
        'attachmentName': attachmentName,
        'updatedAt': datetime.now(timezone.utc).isoformat(),
    }
    return payload


@router.get("/")
def get_reports(user: dict = Depends(verify_token)):
    reports = read_data('reports')
    if user.get('role') == 'LEADER':
        reports = [r for r in reports if r.get('departmentId') == user.get('departmentId')]
    return reports


@router.post("/")
async def create_report(
    cycleId: str = Form(...),
    mainAgencyWorks: str = Form(""),
    mainDepartmentWorks: str = Form(""),
    focusWorksThisWeek: str = Form(""),
    digitalTransformationWorks: str = Form(""),
    status: str = Form("DRAFT"),
    custom_attributes: str = Form("{}"),
    attachment: Optional[UploadFile] = File(None),
    user: dict = Depends(RequireRole(['LEADER'])),
):
    try:
        custom_attrs = json.loads(custom_attributes)
    except Exception:
        custom_attrs = {}

    reports = read_data('reports')

    if any(r.get('cycleId') == cycleId and r.get('departmentId') == user.get('departmentId') for r in reports):
        raise HTTPException(status_code=400, detail='Đã có báo cáo cho chu kỳ này.')

    attachmentUrl = None
    attachmentName = None
    if attachment and attachment.filename:
        content = await attachment.read()
        attachmentUrl, attachmentName = _save_attachment(attachment, content)

    new_report = {
        'id': str(uuid.uuid4()),
        'departmentId': user.get('departmentId'),
        'cycleId': cycleId,
        'authorId': user.get('id'),
        'mainAgencyWorks': mainAgencyWorks,
        'mainDepartmentWorks': mainDepartmentWorks,
        'focusWorksThisWeek': focusWorksThisWeek,
        'digitalTransformationWorks': digitalTransformationWorks,
        'custom_attributes': custom_attrs,
        'status': status,
        'feedback': '',
        'attachmentUrl': attachmentUrl,
        'attachmentName': attachmentName,
        'createdAt': datetime.now(timezone.utc).isoformat(),
        'updatedAt': datetime.now(timezone.utc).isoformat(),
    }

    reports.append(new_report)
    write_data('reports', reports)
    return new_report


@router.put("/{id}")
async def update_report(
    id: str,
    mainAgencyWorks: str = Form(None),
    mainDepartmentWorks: str = Form(None),
    focusWorksThisWeek: str = Form(None),
    digitalTransformationWorks: str = Form(None),
    status: str = Form(None),
    feedback: str = Form(None),
    custom_attributes: str = Form(None),
    attachment: Optional[UploadFile] = File(None),
    user: dict = Depends(RequireRole(['LEADER', 'ADMIN'])),
):
    reports = read_data('reports')
    index = next((i for i, r in enumerate(reports) if r['id'] == id), -1)
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy báo cáo')

    report = reports[index]

    custom_attrs = report.get('custom_attributes', {})
    if custom_attributes is not None:
        try:
            custom_attrs = json.loads(custom_attributes)
        except Exception:
            pass

    # Xử lý attachment
    attachmentUrl = report.get('attachmentUrl')
    attachmentName = report.get('attachmentName')
    if attachment and attachment.filename:
        content = await attachment.read()
        attachmentUrl, attachmentName = _save_attachment(attachment, content)

    if user.get('role') == 'LEADER':
        if report.get('departmentId') != user.get('departmentId'):
            raise HTTPException(status_code=403, detail='Không có quyền chỉnh sửa báo cáo này.')
        if report.get('status') in ['APPROVED', 'PENDING']:
            raise HTTPException(status_code=400, detail='Không thể sửa báo cáo đã nộp hoặc đã duyệt.')
        # LEADER không được thay đổi feedback
        feedback = None

    payload = _build_report_payload(
        report,
        mainAgencyWorks=mainAgencyWorks,
        mainDepartmentWorks=mainDepartmentWorks,
        focusWorksThisWeek=focusWorksThisWeek,
        digitalTransformationWorks=digitalTransformationWorks,
        status=status,
        feedback=feedback if feedback is not None else report.get('feedback'),
        custom_attrs=custom_attrs,
        attachmentUrl=attachmentUrl,
        attachmentName=attachmentName,
    )
    reports[index].update(payload)

    write_data('reports', reports)
    return reports[index]


@router.post("/{id}/approve")
async def approve_report(
    id: str,
    request: Request,
    user: dict = Depends(RequireRole(['ADMIN'])),
):
    body = await request.json()
    status = body.get('status')
    feedback = body.get('feedback', '')

    valid_statuses = {'APPROVED', 'REJECTED', 'PENDING'}
    if status not in valid_statuses:
        raise HTTPException(status_code=400, detail=f'Trạng thái không hợp lệ. Cho phép: {", ".join(valid_statuses)}')

    reports = read_data('reports')
    index = next((i for i, r in enumerate(reports) if r['id'] == id), -1)
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy báo cáo')

    reports[index].update({
        'status': status,
        'feedback': feedback,
        'updatedAt': datetime.now(timezone.utc).isoformat(),
    })

    write_data('reports', reports)
    return reports[index]


@router.delete("/{id}")
def delete_report(id: str, user: dict = Depends(RequireRole(['LEADER', 'ADMIN']))):
    reports = read_data('reports')
    index = next((i for i, r in enumerate(reports) if r['id'] == id), -1)
    if index == -1:
        raise HTTPException(status_code=404, detail='Không tìm thấy báo cáo')

    report = reports[index]

    if user.get('role') == 'LEADER':
        if report.get('departmentId') != user.get('departmentId'):
            raise HTTPException(status_code=403, detail='Không có quyền xóa báo cáo này.')
        if report.get('status') in ['APPROVED', 'PENDING']:
            raise HTTPException(status_code=400, detail='Không thể xóa báo cáo đã nộp hoặc đã duyệt.')

    if report.get('attachmentUrl'):
        file_path = os.path.join(
            os.path.dirname(os.path.dirname(__file__)), 'public',
            report['attachmentUrl'].lstrip('/')
        )
        abs_path = os.path.abspath(file_path)
        if abs_path.startswith(UPLOAD_DIR) and os.path.exists(abs_path):
            try:
                os.remove(abs_path)
            except Exception as e:
                logger.warning("[REPORTS] Không thể xóa attachment: %s", e)

    del reports[index]
    write_data('reports', reports)
    return {"message": "Đã xóa báo cáo"}


@router.get("/export/{cycleId}/{format}")
def export_report(cycleId: str, format: str, user: dict = Depends(RequireRole(['ADMIN']))):
    supported_formats = {'excel', 'pdf', 'word'}
    if format not in supported_formats:
        raise HTTPException(status_code=400, detail='Định dạng không hỗ trợ')

    reports = [r for r in read_data('reports') if r.get('cycleId') == cycleId and r.get('status') == 'APPROVED']
    departments = read_data('departments')
    cycles = read_data('cycles')

    cycle = next((c for c in cycles if c['id'] == cycleId), None)
    if not cycle:
        raise HTTPException(status_code=404, detail='Không tìm thấy chu kỳ')

    cycleName = remove_accents(cycle.get('name', '')).replace(' ', '_')
    reportCustomFields = read_data('report_custom_fields') or []

    if format == 'excel':
        return export_excel(reports, departments, cycle, cycleName, reportCustomFields)
    elif format == 'pdf':
        return export_pdf(reports, departments, cycle, cycleName, reportCustomFields)
    else:  # word
        return export_word(reports, departments, cycle, cycleName, reportCustomFields)


@router.get("/synthesize/{cycleId}")
def synthesize_report(cycleId: str, user: dict = Depends(RequireRole(['ADMIN']))):
    reports = [r for r in read_data('reports') if r.get('cycleId') == cycleId and r.get('status') == 'APPROVED']
    departments = read_data('departments')
    settings = read_data('settings') or {}
    reportCustomFields = read_data('report_custom_fields') or []
    cycles = read_data('cycles')

    cycle = next((c for c in cycles if c['id'] == cycleId), None)
    if not cycle:
        raise HTTPException(status_code=404, detail='Không tìm thấy chu kỳ')

    cycle_type = cycle.get('type', '')
    if cycle_type in ('Báo cáo tuần', 'tuần'):
        cycle_type = 'WEEK'
    elif cycle_type in ('Báo cáo tháng', 'tháng'):
        cycle_type = 'MONTH'

    all_labels = settings.get('reportLabels', {})
    default_labels = {
        "mainAgencyWorks": "I. Công tác chính của cơ quan",
        "mainDepartmentWorks": "II. Công tác chính của các phòng ban",
        "focusWorksThisWeek": "III. Công tác trọng tâm tuần này",
        "digitalTransformationWorks": "IV. Công tác chuyển đổi số",
    }
    if all_labels and 'mainAgencyWorks' in all_labels and isinstance(all_labels['mainAgencyWorks'], str):
        labels = all_labels
    else:
        labels = all_labels.get(cycle_type, default_labels)

    def get_dept_name(d_id):
        d = next((d for d in departments if d.get('id') == d_id), None)
        return d.get('name') if d else 'Phòng ban không xác định'

    synthesizedHtml = f"""<div id="synthesized-content" style="font-family: 'Times New Roman', Times, serif; font-size: 14pt; line-height: 1.5; color: #000;">
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; border: none;">
        <tr>
            <td style="width: 40%; text-align: center; vertical-align: top; border: none;">
                <span style="font-size: 13pt;">ỦY BAN NHÂN DÂN THÀNH PHỐ HỒ CHÍ MINH</span><br>
                <strong style="font-size: 13pt;">SỞ GIÁO DỤC VÀ ĐÀO TẠO</strong><br>
                <hr width="120" align="center" style="width: 120px; border: 0; border-top: 1.5px solid black; margin: 5px auto 0;">
            </td>
            <td style="width: 60%; text-align: center; vertical-align: top; border: none;">
                <strong style="font-size: 13pt;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong><br>
                <strong style="font-size: 14pt;">Độc lập - Tự do - Hạnh phúc</strong><br>
                <hr width="200" align="center" style="width: 200px; border: 0; border-top: 1.5px solid black; margin: 5px auto 0;">
            </td>
        </tr>
        <tr>
            <td style="text-align: center; vertical-align: top; border: none;"><br>Số: ....../BC-........</td>
            <td style="text-align: center; vertical-align: top; border: none;"><br>
                <i style="font-size: 14pt;">........, ngày .... tháng .... năm 202...</i>
            </td>
        </tr>
    </table>
    <div style="text-align: center; margin: 30px 0;">
        <strong style="font-size: 14pt;">BÁO CÁO</strong><br>
        <strong style="font-size: 14pt;">{cycle.get('name')}</strong>
    </div>"""

    section_html_parts = []

    def process_section(title, key, is_custom=False):
        section_content = ''
        has_content = False
        for report in reports:
            dept_name = get_dept_name(report.get('departmentId'))
            content = ''
            if is_custom:
                if report.get('custom_attributes') and key in report.get('custom_attributes'):
                    content = str(report['custom_attributes'][key]).strip()
            else:
                if report.get(key):
                    content = str(report[key]).strip()
            if content:
                has_content = True
                content_html = content.replace('\n', '<br>')
                section_content += f'<div style="margin-bottom: 10px; text-align: justify;"><strong>- Về phía {dept_name}:</strong> {content_html}</div>'
        if has_content:
            section_html_parts.append(
                f'<div style="margin-top: 15px;"><strong style="font-size: 14pt;">{title}</strong></div>'
                f'<div style="padding-left: 0px; margin-top: 10px;">{section_content}</div>'
            )

    process_section(labels.get('mainAgencyWorks'), 'mainAgencyWorks')
    process_section(labels.get('mainDepartmentWorks'), 'mainDepartmentWorks')
    process_section(labels.get('focusWorksThisWeek'), 'focusWorksThisWeek')
    process_section(labels.get('digitalTransformationWorks'), 'digitalTransformationWorks')

    for field in reportCustomFields:
        process_section(field.get('fieldLabel'), field.get('fieldKey'), True)

    synthesizedHtml += ''.join(section_html_parts)

    if not reports:
        synthesizedHtml += '<p style="text-align: center; color: #999; font-style: italic;">Không có báo cáo nào được duyệt trong chu kỳ này để tổng hợp.</p>'

    synthesizedHtml += """
    <table style="width: 100%; border-collapse: collapse; margin-top: 40px; border: none;">
        <tr>
            <td style="width: 50%; vertical-align: top; border: none; padding-right: 20px;">
                <i style="font-size: 12pt; font-weight: bold;">Nơi nhận:</i><br>
                <span style="font-size: 11pt;">- Như trên;<br>- Lưu: VT.</span>
            </td>
            <td style="width: 50%; text-align: center; vertical-align: top; border: none;">
                <strong style="font-size: 14pt;">CHÁNH VĂN PHÒNG</strong><br>
                <br><br><br><br><br>
                <strong style="font-size: 14pt;">Hồ Tấn Minh</strong>
            </td>
        </tr>
    </table>
    </div>"""

    return {"html": synthesizedHtml, "reportCount": len(reports)}
