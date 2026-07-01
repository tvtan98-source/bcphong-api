from fastapi import APIRouter, Depends, Query
from typing import Optional

from data.db import read_data
from middlewares.auth import verify_token, RequireRole

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])

@router.get("/stats")
def get_stats(cycleId: Optional[str] = Query(None), user: dict = Depends(verify_token)):
    reports = read_data('reports')
    departments = read_data('departments')
    cycles = read_data('cycles')
    tasks = read_data('tasks')
    
    if user.get('role') in ['LEADER', 'USER']:
        dept_id = user.get('departmentId')
        if dept_id:
            tasks = [t for t in tasks if t.get('phong_chu_tri_id') == dept_id]
            reports = [r for r in reports if r.get('departmentId') == dept_id]
            departments = [d for d in departments if d['id'] == dept_id]
        
    taskCategories = read_data('task_categories')

    activeCycle = None
    if cycleId:
        activeCycle = next((c for c in cycles if c['id'] == cycleId), None)
    else:
        activeCycle = next((c for c in cycles if c.get('isActive')), None)
        
    totalDepts = len(departments)
    submitted = 0
    approved = 0
    rejected = 0
    
    if activeCycle:
        currentReports = [r for r in reports if r.get('cycleId') == activeCycle['id']]
        submitted = len([r for r in currentReports if r.get('status') != 'DRAFT'])
        approved = len([r for r in currentReports if r.get('status') == 'APPROVED'])
        rejected = len([r for r in currentReports if r.get('status') == 'REJECTED'])
        
    tasksByDepartment = {d['id']: {'name': d['name'], 's1': 0, 's2': 0, 's3': 0, 's4': 0} for d in departments}
    tasksByCategory = {c['id']: {'name': c['name'], 'count': 0} for c in taskCategories}
    tasksByMonth = {}

    for t in tasks:
        dept_id = t.get('phong_chu_tri_id')
        if dept_id and dept_id in tasksByDepartment:
            status = str(t.get('tien_do_thuc_hien'))
            if status == '1': tasksByDepartment[dept_id]['s1'] += 1
            if status == '2': tasksByDepartment[dept_id]['s2'] += 1
            if status == '3': tasksByDepartment[dept_id]['s3'] += 1
            if status == '4': tasksByDepartment[dept_id]['s4'] += 1
            
        task_type = t.get('taskType')
        if task_type is not None:
            task_type_str = str(task_type)
            if task_type_str in tasksByCategory:
                tasksByCategory[task_type_str]['count'] += 1
            
        thang = t.get('thang_thuc_hien')
        if thang:
            if thang not in tasksByMonth:
                tasksByMonth[thang] = {'total': 0, 'completed': 0}
            tasksByMonth[thang]['total'] += 1
            if str(t.get('tien_do_thuc_hien')) == '3':
                tasksByMonth[thang]['completed'] += 1

    sortedMonths = sorted(tasksByMonth.keys())
    sortedTasksByMonth = {m: tasksByMonth[m] for m in sortedMonths}

    return {
        "totalDepartments": totalDepts,
        "submittedReports": submitted,
        "approvedReports": approved,
        "rejectedReports": rejected,
        "activeCycle": activeCycle['name'] if activeCycle else 'Không có',
        "tasksStats": {
            "byDepartment": list(tasksByDepartment.values()),
            "byCategory": list(tasksByCategory.values()),
            "byMonth": sortedTasksByMonth
        }
    }
