import re
with open("public/index.html", encoding="utf-8") as f:
    text = f.read()
for match in re.findall(r'id="(.*?-view)"', text):
    print(match)
