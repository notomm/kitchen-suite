# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Optional maintainer helper. Collects the English texts a user sees in the start window, the top bar and its menus,
# and every Preferences tab, into $OUT_JSON for tools/i18n/harvest.mjs --live. It is exec()'d with two names defined:
# `page`, a Playwright page connected to the running program (start it with --remote-debugging-port=<port> and use
# chromium.connect_over_cdp), and `app`, the program id. harvest.mjs works without it, from the source files alone.
import json, os, time
CFG = {
  'whisk':    {'roots': ['header', '.menus', '#wsTabs', '#splash', '#tour'], 'menus': '.menus > button, .menus button'},
  'pan':      {'roots': ['header', '.menus', '#wsTabs', '#splash', '#tour'], 'menus': '.menus > button, .menus button'},
  'spatula':  {'roots': ['header', '.menus', '#wsTabs', '#splash', '.modal.open', '#tour'], 'menus': '.menus > button, .menus button'},
  'diffuser': {'roots': ['#topbar', '#overlay-host', '.start'], 'menus': '#topbar .menus button, #topbar [data-menu]'},
  'colander': {'roots': ['.topbar', '#wsTabs', '#splash', '#tour'], 'menus': '.topbar .mbtn'},
}[app]
OUTF = os.environ.get('OUT_JSON', f'/tmp/i18n-live-{app}.json')
found = {}
COLLECT = r"""([sel, where]) => { const out = []; const ok = (s) => s && /[A-Za-z]{2}/.test(s) && s.length < 240;
  for (const root of document.querySelectorAll(sel)) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = w.currentNode; n; n = w.nextNode()) {
      if (n.nodeType === 3) { const p = n.parentElement; if (p && p.closest('script,style,textarea,input,canvas,svg,code,pre,kbd,[contenteditable],iframe')) continue; const s = n.nodeValue.replace(/\s+/g, ' ').trim(); if (ok(s)) out.push([s, where]); }
      else for (const a of ['title', 'data-tip', 'placeholder', 'aria-label']) { const v = n.getAttribute && n.getAttribute(a); if (ok(v)) out.push([v.replace(/\s+/g, ' ').trim(), 'tip']); }
    }
  } return out; }"""
def grab(sel, where):
    try:
        for s, w in page.evaluate(COLLECT, [sel, where]): found.setdefault(s, w)
    except Exception as e: print('grab', sel, e)
# 1. the start window and the top bar as they first appear
time.sleep(2)
for r in CFG['roots']: grab(r, 'start' if r in ('#splash', '.start', '.modal.open') else 'bar')
grab('.modal.open, #splash.open, .overlay', 'start')
page.keyboard.press('Escape'); time.sleep(0.6)
for sel in ['#splash.open [data-x]', '#splash.open .close', '.start [data-close]']:
    try: page.click(sel, timeout=800)
    except Exception: pass
page.evaluate("document.querySelectorAll('#splash.open,.modal.open').forEach(m=>m.classList.remove('open'))")
# 2. every menu of the top bar
n = page.evaluate(f"document.querySelectorAll({json.dumps(CFG['menus'])}).length")
for i in range(n):
    try:
        page.evaluate(f"document.querySelectorAll({json.dumps(CFG['menus'])})[{i}].click()"); time.sleep(0.5)
        grab('.menu, .ctx, .dropdown, [role=menu]', 'menu')
        page.keyboard.press('Escape'); page.mouse.click(5, 900); time.sleep(0.3)
    except Exception as e: print('menu', i, e)
# 3. Preferences, every tab (opened through the menu item that says Preferences)
opened = False
for i in range(n):
    page.evaluate(f"document.querySelectorAll({json.dumps(CFG['menus'])})[{i}].click()"); time.sleep(0.4)
    hit = page.evaluate("""() => { const it = [...document.querySelectorAll('.menu *, .ctx *, [role=menu] *')].find(e => /^\\s*Preferences/.test(e.textContent) && e.children.length < 4);
      if (it) { (it.closest('[data-i],button,div,li') || it).click(); return true; } return false; }""")
    time.sleep(0.8)
    if hit and page.evaluate("!!document.querySelector('.k-prefs')"): opened = True; break
    page.keyboard.press('Escape'); page.mouse.click(5, 900)
if opened:
    tabs = page.evaluate("[...document.querySelectorAll('.k-ptab')].map(b => b.dataset.kptab)")
    for tid in tabs:
        page.evaluate(f"document.querySelector('.k-ptab[data-kptab=\"{tid}\"]').click()"); time.sleep(0.7)
        grab('.k-prefs', 'prefs')
else: print('Preferences not found through the menus')
json.dump(found, open(OUTF, 'w'), indent=1, ensure_ascii=False)
print('collected', len(found), 'texts ->', OUTF, 'prefs' if opened else '(no prefs)')
