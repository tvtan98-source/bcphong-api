import json
import os
from datetime import datetime
from openpyxl import Workbook
from fpdf import FPDF
from fastapi.responses import StreamingResponse, Response
from io import BytesIO
from urllib.parse import quote

def get_settings():
    try:
        settings_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'database', 'settings.json')
        with open(settings_path, 'r', encoding='utf-8') as f:
            return json.load(f).get('reportLabels', {})
    except Exception:
        return {}

default_labels = {
    "mainAgencyWorks": "I. CÔNG TÁC CHÍNH CỦA CƠ QUAN",
    "mainDepartmentWorks": "II. CÔNG TÁC CHÍNH CỦA CÁC PHÒNG BAN",
    "focusWorksThisWeek": "III. CÔNG TÁC TRỌNG TÂM TUẦN NÀY",
    "digitalTransformationWorks": "IV. CÔNG TÁC CHUYỂN ĐỔI SỐ"
}

def get_label(key):
    settings = get_settings()
    return settings.get(key, default_labels.get(key, key))

def get_aggregated_agency_works(reports):
    works = [r.get('mainAgencyWorks') for r in reports if r.get('mainAgencyWorks') and r.get('mainAgencyWorks').strip()]
    return '\n'.join(works)

def get_aggregated_focus_works(reports):
    works = [r.get('focusWorksThisWeek') for r in reports if r.get('focusWorksThisWeek') and r.get('focusWorksThisWeek').strip()]
    return '\n'.join(works)

def format_date(date_str):
    if not date_str: return '...'
    try:
        d = datetime.fromisoformat(date_str.replace('Z', '+00:00'))
        return d.strftime('%d/%m/%Y')
    except Exception:
        return '...'

def export_excel(reports, departments, cycle, cycle_name, report_custom_fields=None):
    if report_custom_fields is None: report_custom_fields = []
    
    wb = Workbook()
    ws = wb.active
    ws.title = "Báo Cáo Tổng Hợp"
    
    headers = ['STT', 'Phòng ban', get_label('mainAgencyWorks'), get_label('mainDepartmentWorks'), get_label('focusWorksThisWeek'), get_label('digitalTransformationWorks')]
    
    cycle_type = cycle.get('type', '')
    if cycle_type == 'Báo cáo tuần' or cycle_type.lower() == 'tuần':
        cycle_type = 'WEEK'
    elif cycle_type == 'Báo cáo tháng' or cycle_type.lower() == 'tháng':
        cycle_type = 'MONTH'

    custom_fields = sorted([f for f in report_custom_fields if f.get('reportType') == cycle_type], key=lambda x: x.get('displayOrder', 0))
    for cf in custom_fields:
        headers.append(cf.get('fieldLabel'))
        
    ws.append(headers)
    
    for i, r in enumerate(reports):
        dept = next((d for d in departments if d.get('id') == r.get('departmentId')), None)
        row = [
            i + 1,
            dept.get('name') if dept else 'Unknown',
            r.get('mainAgencyWorks', ''),
            r.get('mainDepartmentWorks', ''),
            r.get('focusWorksThisWeek', ''),
            r.get('digitalTransformationWorks', '')
        ]
        for cf in custom_fields:
            val = ''
            if r.get('custom_attributes') and cf.get('fieldKey') in r.get('custom_attributes'):
                val = r.get('custom_attributes').get(cf.get('fieldKey'))
            row.append(val)
        ws.append(row)
        
    stream = BytesIO()
    wb.save(stream)
    stream.seek(0)
    
    filename = f"Bao_Cao_{quote(cycle_name)}.xlsx"
    return StreamingResponse(stream, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"})

class PDF(FPDF):
    def __init__(self):
        super().__init__()
        font_path = os.path.join(os.path.dirname(__file__), 'Roboto-Regular.ttf')
        if os.path.exists(font_path):
            self.add_font('Roboto', '', font_path)
            self.set_font('Roboto', '', 12)
        else:
            self.set_font('Arial', '', 12)

def export_pdf(reports, departments, cycle, cycle_name, report_custom_fields=None):
    pdf = PDF()
    pdf.add_page()
    
    now = datetime.now()
    start_date = format_date(cycle.get('startDate'))
    end_date = format_date(cycle.get('endDate'))
    
    # Simple header simulation using standard text placement
    pdf.cell(90, 10, 'ỦY BAN NHÂN DÂN', ln=0, align='C')
    pdf.cell(100, 10, 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', ln=1, align='C')
    pdf.cell(90, 10, 'THÀNH PHỐ HỒ CHÍ MINH', ln=0, align='C')
    pdf.cell(100, 10, 'Độc lập - Tự do - Hạnh phúc', ln=1, align='C')
    pdf.cell(90, 10, 'SỞ GIÁO DỤC VÀ ĐÀO TẠO', ln=0, align='C')
    pdf.cell(100, 10, '-------------------------', ln=1, align='C')
    pdf.cell(90, 10, '--------', ln=0, align='C')
    
    pdf.ln(10)
    pdf.cell(0, 10, f"Thành phố Hồ Chí Minh, ngày {now.strftime('%d')} tháng {now.strftime('%m')} năm {now.year}", ln=1, align='R')
    
    pdf.ln(10)
    pdf.set_font(size=14)
    pdf.cell(0, 10, 'HỌP GIAO BAN CÔNG TÁC TUẦN', ln=1, align='C')
    pdf.set_font(size=12)
    pdf.cell(0, 10, f"Từ ngày {start_date} đến ngày {end_date}", ln=1, align='C')
    
    pdf.ln(10)
    
    def print_section_header(text):
        pdf.set_font(size=12)
        pdf.multi_cell(0, 10, text.upper(), align='L')
        
    def print_content(text):
        if not text: return
        for p in text.split('\n'):
            if p.strip():
                pdf.multi_cell(0, 8, p, align='J')
        pdf.ln(5)

    print_section_header(get_label('mainAgencyWorks'))
    print_content(get_aggregated_agency_works(reports))
    
    print_section_header(get_label('mainDepartmentWorks'))
    dept_index = 1
    for dept in departments:
        report = next((r for r in reports if r.get('departmentId') == dept.get('id')), None)
        if report and report.get('mainDepartmentWorks'):
            pdf.cell(0, 10, f"{dept_index}. {dept.get('name')}", ln=1)
            print_content(report.get('mainDepartmentWorks'))
            dept_index += 1

    print_section_header(get_label('focusWorksThisWeek'))
    print_content(get_aggregated_focus_works(reports))

    print_section_header(get_label('digitalTransformationWorks'))
    dt_index = 1
    for dept in departments:
        report = next((r for r in reports if r.get('departmentId') == dept.get('id')), None)
        if report and report.get('digitalTransformationWorks'):
            pdf.cell(0, 10, f"{dt_index}. {dept.get('name')}", ln=1)
            print_content(report.get('digitalTransformationWorks'))
            dt_index += 1

    cycle_type = cycle.get('type', '')
    if cycle_type == 'Báo cáo tuần' or cycle_type.lower() == 'tuần':
        cycle_type = 'WEEK'
    elif cycle_type == 'Báo cáo tháng' or cycle_type.lower() == 'tháng':
        cycle_type = 'MONTH'

    custom_fields = sorted([f for f in (report_custom_fields or []) if f.get('reportType') == cycle_type], key=lambda x: x.get('displayOrder', 0))
    for cf in custom_fields:
        print_section_header(cf.get('fieldLabel'))
        cf_index = 1
        for dept in departments:
            report = next((r for r in reports if r.get('departmentId') == dept.get('id')), None)
            if report and report.get('custom_attributes') and report['custom_attributes'].get(cf.get('fieldKey')):
                pdf.cell(0, 10, f"{cf_index}. {dept.get('name')}", ln=1)
                print_content(report['custom_attributes'][cf.get('fieldKey')])
                cf_index += 1

    stream = BytesIO(pdf.output(dest='S').encode('latin1'))
    stream.seek(0)
    
    filename = f"Bao_Cao_{quote(cycle_name)}.pdf"
    return StreamingResponse(stream, media_type="application/pdf", headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"})

def export_word(reports, departments, cycle, cycle_name, report_custom_fields=None):
    start_date = format_date(cycle.get('startDate'))
    end_date = format_date(cycle.get('endDate'))
    now = datetime.now()
    
    html = f"""
        <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
        <head>
            <meta charset='utf-8'>
            <title>Báo Cáo</title>
            <style>
                @page {{ size: 21.0cm 29.7cm; margin: 2.0cm 2.0cm 2.0cm 3.0cm; }}
                body {{ font-family: 'Times New Roman', serif; font-size: 14pt; line-height: 1.5; }}
                table {{ border-collapse: collapse; }}
                .header-table {{ width: 100%; text-align: center; margin-bottom: 20px; border: none; }}
                .header-table td {{ width: 50%; vertical-align: top; border: none; padding: 0; }}
                .bold {{ font-weight: bold; }}
                .line-parent {{ border-top: 1pt solid black; width: 40%; margin: 5px auto 0 auto; display: block; height: 1px; }}
                .line-motto {{ border-top: 1pt solid black; width: 60%; margin: 5px auto 0 auto; display: block; height: 1px; }}
                .title {{ text-align: center; font-weight: bold; font-size: 14pt; margin-top: 20px; margin-bottom: 5px; }}
                .subtitle {{ text-align: center; font-size: 14pt; margin-bottom: 20px; }}
                h3 {{ font-size: 14pt; font-weight: bold; margin-top: 20px; margin-bottom: 6pt; }}
                h4 {{ font-size: 14pt; font-weight: bold; margin-top: 15px; margin-bottom: 6pt; font-style: italic; }}
                p {{ margin: 6pt 0 0 0; text-indent: 1cm; text-align: justify; }}
            </style>
        </head>
        <body>
            <table class="header-table">
                <tr>
                    <td>
                        <span style="font-size: 13pt;">ỦY BAN NHÂN DÂN</span><br/>
                        <span style="font-size: 13pt;">THÀNH PHỐ HỒ CHÍ MINH</span><br/>
                        <span class="bold" style="font-size: 13pt;">SỞ GIÁO DỤC VÀ ĐÀO TẠO</span><br/>
                        <span class="line-parent"></span>
                    </td>
                    <td>
                        <span class="bold" style="font-size: 13pt;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</span><br/>
                        <span class="bold" style="font-size: 14pt;">Độc lập - Tự do - Hạnh phúc</span><br/>
                        <span class="line-motto"></span><br/>
                        <div style="margin-top: 5px; text-align: center; font-style: italic; font-size: 14pt;">
                            Thành phố Hồ Chí Minh, ngày {now.strftime('%d')} tháng {now.strftime('%m')} năm {now.year}
                        </div>
                    </td>
                </tr>
            </table>

            <div class="title">BÁO CÁO</div>
            <div class="subtitle">Họp giao ban công tác tuần<br/>(Từ ngày {start_date} đến ngày {end_date})</div>

            <h3>{get_label('mainAgencyWorks').upper()}</h3>
            <p>{get_aggregated_agency_works(reports).replace(chr(10), '</p><p>')}</p>

            <h3>{get_label('mainDepartmentWorks').upper()}</h3>
    """
    
    dept_index = 1
    for dept in departments:
        report = next((r for r in reports if r.get('departmentId') == dept.get('id')), None)
        if report and report.get('mainDepartmentWorks'):
            html += f"<h4>{dept_index}. {dept.get('name')}</h4>"
            html += f"<p>{report.get('mainDepartmentWorks').replace(chr(10), '</p><p>')}</p>"
            dept_index += 1

    html += f"""
            <h3>{get_label('focusWorksThisWeek').upper()}</h3>
            <p>{get_aggregated_focus_works(reports).replace(chr(10), '</p><p>')}</p>

            <h3>{get_label('digitalTransformationWorks').upper()}</h3>
    """
    
    dt_index = 1
    for dept in departments:
        report = next((r for r in reports if r.get('departmentId') == dept.get('id')), None)
        if report and report.get('digitalTransformationWorks'):
            html += f"<h4>{dt_index}. {dept.get('name')}</h4>"
            html += f"<p>{report.get('digitalTransformationWorks').replace(chr(10), '</p><p>')}</p>"
            dt_index += 1

    cycle_type = cycle.get('type', '')
    if cycle_type == 'Báo cáo tuần' or cycle_type.lower() == 'tuần':
        cycle_type = 'WEEK'
    elif cycle_type == 'Báo cáo tháng' or cycle_type.lower() == 'tháng':
        cycle_type = 'MONTH'

    custom_fields = sorted([f for f in (report_custom_fields or []) if f.get('reportType') == cycle_type], key=lambda x: x.get('displayOrder', 0))
    for cf in custom_fields:
        html += f"<h3>{cf.get('fieldLabel').upper()}</h3>"
        cf_index = 1
        for dept in departments:
            report = next((r for r in reports if r.get('departmentId') == dept.get('id')), None)
            if report and report.get('custom_attributes') and report['custom_attributes'].get(cf.get('fieldKey')):
                html += f"<h4>{cf_index}. {dept.get('name')}</h4>"
                html += f"<p>{report['custom_attributes'][cf.get('fieldKey')].replace(chr(10), '</p><p>')}</p>"
                cf_index += 1

    html += f"</body></html>"
    
    filename = f"Bao_Cao_{quote(cycle_name)}.doc"
    return Response(content=html, media_type="application/msword", headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"})
