// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Claude connection (MCP over HTTP, the suite's way): http://127.0.0.1:47814/mcp with a Bearer token, both in LadleData\mcp.json.
// Off until the user switches it on. The tools run in the page (ladle/js/mcp.js); this server checks the token and passes the call on.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = 47814;
let cfg = null, file = '', server = null, port = 0, seen = 0, h = null, tools = [], callId = 0; const pending = new Map();
const url = () => `http://127.0.0.1:${port || cfg.port}/mcp`;
const info = () => ({ enabled: cfg.enabled, running: !!server, connected: !!seen, url: url(), command: `claude mcp add --transport http --scope user ladle ${url()} --header "Authorization: Bearer ${cfg.token}"` });
const write = () => { try { fs.writeFileSync(file, JSON.stringify({ url: url(), port: cfg.port, token: cfg.token, enabled: cfg.enabled }, null, 1)); } catch (e) { console.warn('mcp.json:', e.message); } };

/** hooks: { version, send(id, name, args) → false when there is no window, changed() } */
function setup(dataDir, toolFile, hooks) {
  h = hooks; file = path.join(dataDir, 'mcp.json'); cfg = { enabled: false, token: crypto.randomBytes(24).toString('hex'), port: PORT }; try { const o = JSON.parse(fs.readFileSync(file, 'utf8')); if (/^[0-9a-f]{32,}$/.test(o.token)) cfg = { enabled: !!o.enabled, token: o.token, port: +o.port || PORT }; } catch { /* the first time */ }
  try { tools = JSON.parse(fs.readFileSync(toolFile, 'utf8')); } catch (e) { console.warn('mcp tools:', e.message); } return cfg.enabled ? start() : Promise.resolve();
}
function call(name, args) {
  return new Promise((res) => { const id = ++callId, t = setTimeout(() => { pending.delete(id); res({ error: 'Ladle did not answer in time' }); }, 120000); pending.set(id, (r) => { clearTimeout(t); res(r); }); if (!h.send(id, name, args || {})) { pending.delete(id); clearTimeout(t); res({ error: 'Ladle has no open window' }); } });
}
const reply = (id, r) => { const f = pending.get(id); pending.delete(id); f?.(r); };
async function rpc(m) {
  const { id, method, params } = m || {}, ok = (result) => ({ jsonrpc: '2.0', id, result });
  if (method === 'initialize') return ok({ protocolVersion: params?.protocolVersion || '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'ladle', version: h.version }, instructions: 'Ladle designs game interfaces: artboards with layers, movements, working buttons, exported to Godot 4 and Unreal. Positions are pixels from the parent’s top-left corner, colours are [r, g, b, a] from 0 to 1, times are seconds. Call ladle_status first, and screenshot after changes to see the result. The user can undo everything you do.' });
  if (method === 'ping') return ok({}); if (method === 'tools/list') return ok({ tools });
  if (method === 'tools/call') { const r = await call(params?.name, params?.arguments); if (r?.error) return ok({ content: [{ type: 'text', text: 'Error: ' + r.error }], isError: true }); return ok({ content: [...(r?.image ? [{ type: 'image', data: r.image, mimeType: 'image/png' }] : []), { type: 'text', text: typeof r?.text === 'string' ? r.text : JSON.stringify(r?.data ?? null, null, 1) }] }); }
  return id === undefined ? null : { jsonrpc: '2.0', id, error: { code: -32601, message: 'unknown method ' + method } };
}
function handle(req, res) {
  const end = (code, body = '') => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(body); };
  if (req.headers.origin) return end(403, '{"error":"not for web pages"}'); const got = Buffer.from(String(req.headers.authorization || '')), want = Buffer.from('Bearer ' + cfg.token);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return end(401, '{"error":"missing or wrong token: copy the command again from Ladle (Claude Code button)"}');
  if (req.url.split('?')[0] !== '/mcp') return end(404); if (req.method !== 'POST') return end(405); const parts = []; let n = 0;
  req.on('data', (d) => { parts.push(d); n += d.length; if (n > 20e6) req.destroy(); }); req.on('end', async () => { let m; try { m = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return end(400); } if (!seen) { seen = Date.now(); h.changed(); } const out = (await Promise.all([].concat(m).map(rpc))).filter(Boolean); if (!out.length) return end(202); end(200, JSON.stringify(Array.isArray(m) ? out : out[0])); });
}
function start() { return new Promise((done) => { if (server) return done(); let p = cfg.port; const s = http.createServer(handle); s.on('error', (e) => { if (e.code === 'EADDRINUSE' && p < cfg.port + 20) s.listen(++p, '127.0.0.1'); else { console.warn('MCP:', e.message); done(); } }); s.listen(p, '127.0.0.1', () => { server = s; port = p; write(); h.changed(); done(); }); }); }
function stop() { if (server) { server.close(); server.closeAllConnections?.(); server = null; } seen = 0; port = 0; h.changed(); }
async function set(on) { cfg.enabled = !!on; if (on) await start(); else stop(); write(); return info(); }
function newToken() { cfg.token = crypto.randomBytes(24).toString('hex'); seen = 0; write(); return info(); }
module.exports = { setup, info, set, newToken, reply, file: () => file, tools: () => tools };
