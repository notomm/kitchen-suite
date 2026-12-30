#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Runs a program's manual-screenshot script (apps/<app>/tools/shots.py and the like) with the
suite's own Electron in place of Google Chrome, so the pictures come from the same Chromium the
programs ship with, on any OS. It also serves the shared interface kit (/kitchen-ui/...) from
packages/suite-core/ui, as the desktop programs do.

Usage (from the repository root, after npm install):
  python3 tools/docs/run-shots.py apps/diffuser/tools/shots.py
  python3 tools/docs/run-shots.py apps/spatula/tools/shots.py
  python3 tools/docs/run-shots.py apps/colander/tools/docshots.py
  python3 tools/docs/run-shots.py apps/ladle/tools/docshots.py
On Linux without a screen, prefix it with: xvfb-run -a -s "-screen 0 1440x900x24"
Needs: pip install playwright (no browser download: Electron is used)."""
import json, os, sys, runpy, socket, subprocess, tempfile, time, http.server, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
UI = os.path.join(ROOT, 'packages', 'suite-core', 'ui')
I18N = os.path.join(ROOT, 'packages', 'suite-core', 'i18n', 'en', 'ui')
EXE = {'win32': 'electron.exe', 'darwin': 'Electron.app/Contents/MacOS/Electron'}.get(sys.platform, 'electron')
ELECTRON = os.environ.get('KITCHEN_ELECTRON') or os.path.join(ROOT, 'node_modules', 'electron', 'dist', EXE)

# 1) /kitchen-ui/... is served from suite-core by every SimpleHTTPRequestHandler the scripts start
_tp = http.server.SimpleHTTPRequestHandler.translate_path
def translate_path(self, path):
    p = path.split('?', 1)[0].split('#', 1)[0]
    if p.startswith('/kitchen-ui/'):
        f = os.path.normpath(os.path.join(UI, p[len('/kitchen-ui/'):]))
        if f.startswith(UI): return f
    return _tp(self, path)
http.server.SimpleHTTPRequestHandler.translate_path = translate_path

# 2) chromium.launch() starts a bare Electron window and connects to it over CDP
MAIN = r"""
const { app, BrowserWindow } = require('electron');
app.commandLine.appendSwitch('remote-debugging-port', process.env.KS_PORT);
for (const a of (process.env.KS_ARGS || '').split(' ').filter(Boolean)) { const [k, v] = a.replace(/^--/, '').split('='); app.commandLine.appendSwitch(k, v || ''); }
app.whenReady().then(() => { const w = new BrowserWindow({ width: 1440, height: 860, useContentSize: true, webPreferences: { sandbox: false, contextIsolation: true } }); w.loadURL('about:blank'); });
app.on('window-all-closed', () => app.quit());
"""
from playwright._impl import _browser_type, _browser, _browser_context
_procs = []

def _free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

async def launch(self, **kw):
    d = tempfile.mkdtemp(prefix='kitchen-shots-'); open(os.path.join(d, 'main.js'), 'w').write(MAIN)
    open(os.path.join(d, 'package.json'), 'w').write('{"name":"kitchen-shots","main":"main.js"}')
    port = _free_port(); args = [a for a in (kw.get('args') or []) if a.split('=')[0] in ('--use-gl', '--use-angle', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader')]
    env = dict(os.environ, KS_PORT=str(port), KS_ARGS=' '.join(args), HOME=os.path.join(d, 'home'))
    _procs.append(subprocess.Popen([ELECTRON, '--no-sandbox', d], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    for _ in range(100):
        try: urllib.request.urlopen(f'http://127.0.0.1:{port}/json/version', timeout=1); break
        except Exception: time.sleep(0.2)
    b = await self.connect_over_cdp(f'http://127.0.0.1:{port}')
    b._ks_used = False
    return b
_browser_type.BrowserType.launch = launch

# the programs' own English strings (K.t('<program>:key')) come from the desktop shell; here from the same files
STRINGS = {f[:-5]: json.load(open(os.path.join(I18N, f), encoding='utf-8')) for f in os.listdir(I18N) if f.endswith('.json')}
async def new_context(self, **kw):
    ctx = self.contexts[0]; ctx._ks_viewport = kw.get('viewport')
    await ctx.add_init_script('window.kitchen ||= { i18n: { strings: async () => (' + json.dumps({'locale': 'en', 'dir': 'ltr', 'native': 'English', 'en': STRINGS, 'tr': {}}) + ') } };'); return ctx
_browser.Browser.new_context = new_context

_np = _browser_context.BrowserContext.new_page
async def new_page(self):
    fresh = [p for p in self.pages if p.url == 'about:blank' and not getattr(p, '_ks_used', False)]
    pg = fresh[0] if fresh else await _np(self)
    pg._ks_used = True
    if getattr(self, '_ks_viewport', None): await pg.set_viewport_size(self._ks_viewport)
    return pg
_browser_context.BrowserContext.new_page = new_page

if __name__ == '__main__':
    if len(sys.argv) < 2: sys.exit(__doc__)
    script = os.path.abspath(sys.argv[1])
    sys.argv = [script, ELECTRON] + sys.argv[2:]
    try: runpy.run_path(script, run_name='__main__')
    finally:
        for p in _procs: p.terminate()
