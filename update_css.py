import sys

# 1. Read style.css and remove everything after SOANTHAO CSS
style = open('public/css/style.css', encoding='utf-8').read()
idx = style.find('/* === SOANTHAO CSS === */')
if idx != -1:
    style = style[:idx]

# 2. Re-read the original SOANTHAO CSS from temp_style.css
lines = open('temp_style.css', encoding='utf-8').readlines()
orig_soanthao = "".join(lines[17:27] + lines[38:40] + lines[116:124] + lines[161:220])

# 3. Apply the glassmorphism redesign on top
custom_css = """
/* === SOANTHAO CSS === */
.grid2.g-soan { grid-template-columns: minmax(360px, 1fr) 2fr; }
@media(max-width:1100px) { .grid2.g-soan { grid-template-columns: 1fr; } }
@media(max-width:880px) { .grid2 { grid-template-columns: 1fr; } }

.splitcol { display: grid; grid-template-columns: 35% 8px 1fr; gap: 0; align-items: start; }
.splitcol > * { min-width: 0; }
.gutter { cursor: col-resize; align-self: stretch; position: relative; min-height: 140px; transition: all 0.3s ease; }
.gutter::before { content: ""; position: absolute; left: 50%; top: 0; bottom: 0; width: 4px; transform: translateX(-50%); background: rgba(203, 213, 225, 0.8); border-radius: 4px; transition: all 0.3s ease; }
.gutter:hover::before, .gutter.active::before { background: var(--primary); width: 6px; box-shadow: 0 0 8px rgba(34, 90, 160, 0.4); }
@media(max-width:1100px) { .splitcol { grid-template-columns: 1fr !important; } .gutter { display: none; } }

.btn-ai { background: linear-gradient(135deg, #6366f1, #a855f7, #ec4899); background-size: 200% 200%; color: #fff; border: none; transition: all 0.3s ease; box-shadow: 0 4px 15px rgba(168, 85, 247, 0.4); border-radius: 8px; padding: 9px 16px; font-weight: 600; cursor: pointer; }
.btn-ai:hover { background-position: 100% 50%; transform: translateY(-2px); box-shadow: 0 6px 20px rgba(168, 85, 247, 0.6); }
.btn-ghost { background: rgba(255, 255, 255, 0.8); color: var(--primary); border: 1px solid rgba(34, 90, 160, 0.3); border-radius: 8px; padding: 9px 16px; transition: all 0.2s ease; font-weight: 600; backdrop-filter: blur(4px); cursor: pointer; }
.btn-ghost:hover { background: var(--primary); color: #fff; transform: translateY(-2px); box-shadow: 0 4px 12px rgba(34, 90, 160, 0.2); }
.btn-sm { padding: 6px 12px; font-size: 13px; }

.ltbox { border: 1px solid rgba(226, 232, 240, 0.6); border-radius: 12px; padding: 12px 16px; margin: 12px 0; background: rgba(248, 250, 252, 0.7); backdrop-filter: blur(10px); }
.ltbox > summary { cursor: pointer; font-weight: 600; font-size: 14px; color: var(--primary); outline: none; transition: color 0.2s; }
.ltbox > summary:hover { color: var(--primary-hover); }
.ltbox .ltbody { margin-top: 12px; }
.ltbox label { display: block; font-size: 13px; font-weight: 600; color: var(--text); margin: 8px 0 4px; }
.ltbox input { padding: 10px 12px; border: 1px solid rgba(203, 213, 225, 0.8); border-radius: 8px; font-size: 14px; font-family: inherit; transition: all 0.2s; background: rgba(255, 255, 255, 0.9); }
.ltbox input:focus { border-color: var(--primary); box-shadow: 0 0 0 3px rgba(34, 90, 160, 0.15); outline: none; }

.slabel { font-size: 12px; font-weight: 700; color: var(--primary); text-transform: uppercase; letter-spacing: 1px; border-top: 1px solid rgba(226, 232, 240, 0.8); margin: 24px 0 12px; padding-top: 16px; display: flex; align-items: center; gap: 8px; }
.slabel::before { content: ''; display: block; width: 4px; height: 16px; background: var(--primary); border-radius: 4px; }
.slabel.first { border-top: none; margin-top: 0; padding-top: 0; }

.aiprompt { background: linear-gradient(to bottom right, rgba(250, 245, 255, 0.9), rgba(243, 232, 255, 0.7)); border: 1px solid rgba(216, 180, 254, 0.5); border-radius: 12px; padding: 16px; margin-top: 16px; box-shadow: 0 4px 15px rgba(216, 180, 254, 0.15); backdrop-filter: blur(8px); }
.aiprompt .aihd { font-size: 13px; font-weight: 700; color: var(--primary); margin-bottom: 10px; display: flex; align-items: center; gap: 6px; }

#section-drafting input, #section-drafting select, #section-drafting textarea { width: 100%; padding: 10px 14px; border: 1px solid rgba(203, 213, 225, 0.8); border-radius: 8px; font-size: 14px; transition: all 0.2s; background: rgba(255, 255, 255, 0.9); font-family: 'Inter', sans-serif; }
#section-drafting input:focus, #section-drafting select:focus, #section-drafting textarea:focus { border-color: var(--primary); box-shadow: 0 0 0 3px rgba(34, 90, 160, 0.15); outline: none; background: #fff; }
#section-drafting label { display: block; font-size: 13px; font-weight: 600; color: var(--text); margin: 12px 0 6px; }
#section-drafting .row { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }

.a4stage { background: linear-gradient(135deg, #1e293b, #334155); border-radius: 12px; padding: 32px; overflow: auto; max-height: calc(100vh - 180px); display: flex; justify-content: center; align-items: flex-start; box-shadow: inset 0 2px 10px rgba(0, 0, 0, 0.2); flex: 1; }
.a4sizer { margin: 0 auto; transition: transform 0.2s; }
#vbPreview.a4page { width: 210mm; min-height: 297mm; box-sizing: border-box; padding: 20mm 15mm 20mm 30mm; background: #fff; color: #000; border: none; border-radius: 2px; font-family: "Times New Roman", serif; font-size: 14pt; line-height: 1.15; box-shadow: 0 20px 50px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.2); }
"""

# 4. Now extract ONLY the typography and print rules from orig_soanthao
# Let's find "/* Typography" in orig_soanthao
typo_idx = orig_soanthao.find('/* Typography')
if typo_idx != -1:
    typography_and_print = orig_soanthao[typo_idx:]
else:
    typography_and_print = ''

# 5. Combine and save
final_css = style + custom_css + '\n' + typography_and_print
open('public/css/style.css', 'w', encoding='utf-8').write(final_css)
print('Updated successfully')
