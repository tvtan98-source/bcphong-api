import os
import shutil

# Create a backup
shutil.copy('routers/tasks.py', 'routers/tasks.py.bak')

with open('routers/tasks.py', 'r', encoding='utf-8') as f:
    lines = f.readlines()

header_lines = lines[:140]

export_lines = []
found_export = False
for i, line in enumerate(lines):
    if line.startswith('@router.get("/export/{type}")'):
        found_export = True
    
    if found_export:
        export_lines.append(line)

with open('routers/tasks_export.py', 'w', encoding='utf-8') as f:
    f.writelines(header_lines)
    f.writelines(export_lines)

keep_lines = []
found_export = False
for i, line in enumerate(lines):
    if line.startswith('@router.get("/export/{type}")'):
        found_export = True
    if not found_export:
        keep_lines.append(line)

with open('routers/tasks.py', 'w', encoding='utf-8') as f:
    f.writelines(keep_lines)

print("Split tasks.py successfully.")
