// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Optional Claude connection (MCP over HTTP, the suite's way): http://127.0.0.1:47813/mcp with a Bearer token, both in
// ColanderData\mcp.json. Off until the user switches it on in Preferences › AI testing. Claude can read runs (summary,
// log, frames) and write a critique back; it can't start, stop or delete anything.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const critique = require('./core/critique');

const PORT = 47813;
let server = null, cfg = null, seen = 0, hooks = {};

const TOOLS = [
  { name: 'colander_status', description: 'Colander’s state: the loaded build, whether a run is going, and the runs waiting for a critique.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_runs', description: 'Recent Run Bundles (newest first): folder name, result, check, build, date, and whether a critique exists or is requested.', inputSchema: { type: 'object', properties: { limit: { type: 'number', description: '1-100, default 20' } } } },
  { name: 'get_run', description: 'One run: its summary.json, the end of run.log, and its critique if there is one. run = folder name from list_runs, or "latest".', inputSchema: { type: 'object', properties: { run: { type: 'string' }, log_lines: { type: 'number' } }, required: ['run'] } },
  { name: 'get_run_frames', description: 'Frames of the run’s video spread over its length, plus the final screenshot (JPEG images).', inputSchema: { type: 'object', properties: { run: { type: 'string' }, count: { type: 'number', description: '1-10, default 6' } }, required: ['run'] } },
  { name: 'submit_critique', description: 'Save your playtest critique of a run. It is shown in Colander’s Report, always labelled as AI opinion. Scores are 1-10 or null when the run doesn’t show enough. Categories: ' + Object.entries(critique.CATEGORIES).map(([k, v]) => `${k} (${v})`).join(', ') + '.',
    inputSchema: { type: 'object', required: ['run', 'summary', 'scores'], properties: { run: { type: 'string' }, summary: { type: 'string' },
      scores: { type: 'object', description: 'category -> {score: 1-10|null, confidence: low|medium|high, notes}' },
      bugs: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, evidence: { type: 'string' }, severity: { type: 'string' } } } },
      ideas: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, why: { type: 'string' } } } } } } },
];

function listRuns(root, limit = 20) {
  let names = []; try { names = fs.readdirSync(root); } catch { return []; }
  return names.map(n => path.join(root, n)).filter(d => { try { return fs.statSync(d).isDirectory() && critique.isBundle(d); } catch { return false; } })
    .map(d => { const s = critique.readJson(path.join(d, 'summary.json')) || {}; return { run: path.basename(d), result: s.result || '?', check: s.check?.label || 'Monkey test', build: s.build?.name || '', startedAt: s.startedAt || '', critique: fs.existsSync(path.join(d, 'ai-critique.json')), requested: fs.existsSync(path.join(d, 'ai-request.json')) }; })
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)) || b.run.localeCompare(a.run)).slice(0, Math.min(100, Math.max(1, limit)));
}
// a run name from Claude is only ever looked up inside the Run Bundles folder
function resolve(name) {
  const root = hooks.root();
  if (name === 'latest') { const l = listRuns(root, 1)[0]; if (!l) throw new Error('There are no runs yet.'); name = l.run; }
  const d = path.join(root, path.basename(String(name || '')));
  if (!critique.isBundle(d)) throw new Error(`No Run Bundle called “${name}” in ${root}. Use list_runs.`);
  return d;
}
async function call(name, a = {}) {
  const text = (o) => ({ content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o, null, 2) }] });
  if (name === 'colander_status') return text({ ...hooks.status(), runsFolder: hooks.root(), waitingForCritique: listRuns(hooks.root(), 100).filter(r => r.requested).map(r => r.run) });
  if (name === 'list_runs') return text(listRuns(hooks.root(), +a.limit || 20));
  if (name === 'get_run') { const d = resolve(a.run); const c = critique.readJson(path.join(d, 'ai-critique.json')); return text({ run: path.basename(d), summary: critique.readJson(path.join(d, 'summary.json')), log_tail: critique.tail(path.join(d, 'run.log'), Math.min(1000, +a.log_lines || 200), 40000), critique: c }); }
  if (name === 'get_run_frames') {
    const d = resolve(a.run), m = await critique.material(d, hooks.ffmpeg(), Math.min(10, Math.max(1, +a.count || 6)));
    if (!m.frames.length) return text('This run has no video or screenshot (capture was off, or the files were deleted).');
    return { content: m.frames.flatMap(f => [{ type: 'text', text: f.at === 'end' ? 'Final screenshot' : `Frame at ${f.at} s` }, { type: 'image', mimeType: f.jpg ? 'image/jpeg' : 'image/png', data: (f.jpg || f.png).toString('base64') }]) };
  }
  if (name === 'submit_critique') { const d = resolve(a.run); const c = critique.save(d, a, { provider: 'Claude (MCP)', model: 'Claude' }); hooks.critique(d, c); return text(`Saved: ${path.join(d, 'ai-critique.md')}. It is shown in Colander’s Report with the AI-opinion label.`); }
  throw new Error('Unknown tool: ' + name);
}

async function rpc(msg) {
  const { id, method, params } = msg, ok = (result) => ({ jsonrpc: '2.0', id, result });
  if (method === 'initialize') return ok({ protocolVersion: params?.protocolVersion || '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'colander', version: hooks.version() },
    instructions: 'Colander tests game builds with deterministic checks (no AI). Use list_runs / get_run / get_run_frames to look at a run, then submit_critique. Be honest about what a few frames of random input can and can’t show.' });
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: TOOLS });
  if (method === 'tools/call') { try { return ok(await call(params?.name, params?.arguments || {})); } catch (e) { return ok({ content: [{ type: 'text', text: e.message }], isError: true }); } }
  if (id === undefined) return null;                    // notifications (initialized, cancelled)
  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } };
}

function handle(req, res) {
  const end = (code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(body); };
  if (!/^\/mcp\/?$/.test(req.url.split('?')[0])) return end(404, '{"error":"not found"}');
  const auth = String(req.headers.authorization || ''), tok = Buffer.from(auth.replace(/^Bearer\s+/i, '')), want = Buffer.from(cfg.token);
  if (tok.length !== want.length || !crypto.timingSafeEqual(tok, want)) return end(401, '{"error":"bad token"}');
  if (req.method === 'GET') return end(405, '');                      // no server-sent stream: every answer comes with its request
  if (req.method !== 'POST') return end(405, '');
  let body = ''; req.on('data', (d) => { body += d; if (body.length > 4e6) req.destroy(); });
  req.on('end', async () => {
    let msg; try { msg = JSON.parse(body); } catch { return end(400, '{"jsonrpc":"2.0","error":{"code":-32700,"message":"Parse error"}}'); }
    const first = !seen; seen = Date.now(); if (first) hooks.changed();
    const out = Array.isArray(msg) ? (await Promise.all(msg.map(rpc))).filter(Boolean) : await rpc(msg);
    if (!out || (Array.isArray(out) && !out.length)) return end(202, '');
    end(200, JSON.stringify(out));
  });
}

/** setup(dataDir, h): reads or makes mcp.json; start()/stop(); h: {root, status, ffmpeg, version, critique, changed} */
function setup(dataDir, h) {
  hooks = h; const f = path.join(dataDir, 'mcp.json');
  try { cfg = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { cfg = null; }
  if (!cfg?.token) { cfg = { url: `http://127.0.0.1:${PORT}/mcp`, port: PORT, token: crypto.randomBytes(24).toString('hex'), enabled: false }; try { fs.writeFileSync(f, JSON.stringify(cfg, null, 2)); } catch { } }
  cfg.file = f;
  if (cfg.enabled) start();
}
function save() { const { file, ...c } = cfg; try { fs.writeFileSync(cfg.file, JSON.stringify(c, null, 2)); } catch { } }
function start() {
  if (server) return Promise.resolve(true);
  return new Promise((res) => {
    server = http.createServer(handle);
    server.once('error', (e) => { server = null; cfg.error = e.code === 'EADDRINUSE' ? `Port ${PORT} is used by another program.` : e.message; hooks.changed(); res(false); });
    server.listen(cfg.port || PORT, '127.0.0.1', () => { cfg.error = ''; hooks.changed(); res(true); });
  });
}
function stop() { if (server) { server.close(); server = null; } seen = 0; hooks.changed(); }
async function enable(on) { cfg.enabled = !!on; save(); if (on) await start(); else stop(); return status(); }
function status() {
  return { enabled: !!cfg?.enabled, listening: !!server, connected: !!seen, lastSeen: seen, url: cfg?.url, error: cfg?.error || '',
    command: cfg ? `claude mcp add --transport http --scope user colander ${cfg.url} --header "Authorization: Bearer ${cfg.token}"` : '' };
}
module.exports = { setup, enable, status, listRuns, PORT };
