#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// One MCP server for Claude Desktop that stands in front of every Kitchen Suite program (stdio, no dependencies).
// Programs say where they are in <appData>/Kitchen/apps/<id>.json; each one's own MCP server listens on 127.0.0.1 with a
// token kept in its data folder. This finds the ones that are open and switched on, and passes the tool calls on.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');

const VERSION = '1.0.0', TOOLS_MS = 1500, CALL_MS = 310000, LOOK_MS = 4000;
const PROGRAMS = { whisk: 'Whisk', pan: 'Pan', spatula: 'Spatula', diffuser: 'Diffuser', ladle: 'Ladle', colander: 'Colander' };
const WHAT = { whisk: 'low-poly 3D kits', pan: 'sounds, voices and music', spatula: '2D and 3D rigging and animation', diffuser: 'visual effects', ladle: 'interfaces and motion design', colander: 'playtest reports of games' };

const appData = () => (process.platform === 'win32' ? process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support') : process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'));
const hub = () => process.env.KITCHEN_HUB || path.join(appData(), 'Kitchen');
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

/** One request to a program's MCP server. Only this computer's own address is accepted, whatever the files say. */
function post(cfg, msg, ms) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(msg), u = new URL(cfg.url);
    const q = http.request({ host: '127.0.0.1', port: u.port, path: u.pathname, method: 'POST', timeout: ms, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + cfg.token, 'content-length': Buffer.byteLength(body) } }, (res) => {
      let d = ''; res.setEncoding('utf8'); res.on('data', (c) => { d += c; }); res.on('end', () => { try { const r = JSON.parse(d); if (res.statusCode >= 400) return reject(new Error(r.error?.message || r.error || `HTTP ${res.statusCode}`)); resolve(Array.isArray(r) ? r[0] : r); } catch { reject(new Error(`HTTP ${res.statusCode}`)); } });
    });
    q.on('timeout', () => q.destroy(new Error('no answer in time'))); q.on('error', reject); q.end(body);
  });
}

/** Where a program is, and how to reach it: { id, name, exe, version, cfg: {url, token} | null, on } */
function program(id) {
  const r = json(path.join(hub(), 'apps', id + '.json')), mine = (json(path.join(hub(), 'installs.json')) || {})[id];
  if (!r && !mine) return null;
  const c = r ? json((r.mcp && r.mcp.tokenFile) || path.join(r.dataDir || '', 'mcp.json')) : null, port = c && (Number(c.port) || Number((/:(\d+)\//.exec(c.url || '') || [])[1]));
  const exe = [mine && mine.exe, r && r.exe].find((f) => f && fs.existsSync(f)) || null;
  return { id, name: PROGRAMS[id], version: (r && r.version) || (mine && mine.version) || '', exe, on: !!(c && c.enabled), cfg: c && port && c.token ? { url: `http://127.0.0.1:${port}/mcp`, token: c.token } : null };
}
async function toolsOf(p) {
  if (!p || !p.cfg || !p.on) return null;
  try { const r = await post(p.cfg, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, TOOLS_MS); return (r.result && r.result.tools) || null; } catch { return null; }
}
/** Every program with its tools (null = closed or switched off). */
const look = async () => Promise.all(Object.keys(PROGRAMS).map(async (id) => { const p = program(id); return { id, p, tools: await toolsOf(p) }; }));

const publicName = (id, tool) => (tool.startsWith(id + '_') ? tool : `${id}_${tool}`).slice(0, 64);
const ONE = { program: { type: 'string', enum: Object.keys(PROGRAMS) } };
const OWN = [
  { name: 'kitchen_programs', description: 'Which Kitchen Suite programs are installed, open, and connected to Claude. Call this first.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  { name: 'kitchen_open', description: 'Opens a Kitchen Suite program on this computer and waits until it answers.', inputSchema: { type: 'object', properties: ONE, required: ['program'] } },
  { name: 'kitchen_tools', description: 'Lists the tools of one open program with their inputs. Use it when that program was opened during the chat and its own tools (whisk_…, pan_…) are not in your list yet.', inputSchema: { type: 'object', properties: ONE, required: ['program'] }, annotations: { readOnlyHint: true } },
  { name: 'kitchen_call', description: 'Uses one tool of an open program, by the name kitchen_tools gave. Prefer the program’s own tools when you have them.', inputSchema: { type: 'object', properties: { ...ONE, tool: { type: 'string' }, arguments: { type: 'object' } }, required: ['program', 'tool'] } },
];
const HOW = (n) => `${n} is not answering. Ask the user to open ${n}, press the robot button (top right) and switch the Claude connection on.`;
const text = (s, isError) => ({ content: [{ type: 'text', text: typeof s === 'string' ? s : JSON.stringify(s, null, 1) }], ...(isError ? { isError: true } : {}) });

async function forward(id, tool, args) {
  const p = program(id); if (!p) return text(`${PROGRAMS[id]} has never been started on this computer. It is free: https://github.com/notomm/kitchen-suite`, true);
  if (!p.cfg || !p.on) return text(HOW(p.name), true);
  try { const r = await post(p.cfg, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args || {} } }, CALL_MS); return r.result || text((r.error && r.error.message) || 'No answer.', true); }
  catch (e) { return text(e.code === 'ECONNREFUSED' ? HOW(p.name) : `${p.name}: ${e.message}`, true); }
}
async function open(id) {
  const p = program(id); if (!p || !p.exe) return text(`${PROGRAMS[id]} is not installed on this computer. It is free: https://github.com/notomm/kitchen-suite`, true);
  if (await toolsOf(p)) return text(`${p.name} is already open and connected.`);
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;   // this server may itself run inside an Electron program
  const c = process.platform === 'darwin' ? spawn('open', ['-a', p.exe], { detached: true, stdio: 'ignore', env }) : spawn(p.exe, [], { detached: true, stdio: 'ignore', cwd: path.dirname(p.exe), env });
  const bad = await new Promise((res) => { c.once('error', res); c.once('spawn', () => res(null)); }); if (bad) return text(`${p.name} could not be started: ${bad.message}`, true); c.unref();
  for (let k = 0; k < 25; k++) { await new Promise((r) => setTimeout(r, 1000)); if (await toolsOf(program(id))) { news(); return text(`${p.name} is open and connected.`); } if (!(program(id) || {}).on && k > 3) break; }
  return text(`${p.name} was started. Its Claude connection is still off: ask the user to press the robot button (top right) in ${p.name} and switch it on.`);
}
async function call(name, a) {
  if (name === 'kitchen_programs') return text({ programs: (await look()).map(({ id, p, tools }) => ({ program: id, name: PROGRAMS[id], for: WHAT[id], installed: !!(p && p.exe), version: (p && p.version) || undefined, connected: !!tools, tools: tools ? tools.length : undefined, note: tools ? undefined : !p || !p.exe ? 'not installed' : p.on ? 'closed: kitchen_open starts it' : 'its Claude connection is off: the user switches it on with the robot button in the program' })) });
  const id = String(a.program || ''); if (name.startsWith('kitchen_') && !PROGRAMS[id]) return text('program must be one of: ' + Object.keys(PROGRAMS).join(', '), true);
  if (name === 'kitchen_open') return open(id);
  if (name === 'kitchen_tools') { const t = await toolsOf(program(id)); return t ? text(t.map(({ name: n, description, inputSchema }) => ({ tool: n, description, inputSchema }))) : text(HOW(PROGRAMS[id]), true); }
  if (name === 'kitchen_call') return forward(id, String(a.tool || ''), a.arguments);
  for (const { id: q, tools } of await look()) { const t = (tools || []).find((x) => publicName(q, x.name) === name); if (t) return forward(q, t.name, a); }
  const q = Object.keys(PROGRAMS).find((x) => name.startsWith(x + '_')); return text(q ? HOW(PROGRAMS[q]) : `Unknown tool ${name}.`, true);
}

const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const list = async () => { const all = await look(); seen = mark(all); return [...OWN, ...all.flatMap(({ id, tools }) => (tools || []).map((t) => ({ ...t, name: publicName(id, t.name), description: `[${PROGRAMS[id]}] ${t.description || ''}` })))]; };
const mark = (all) => all.map(({ id, tools }) => (tools ? `${id}:${tools.map((t) => t.name).join()}` : '')).join('|');
let seen = null, ready = false, looking = false;
/** Tells Claude when a program was opened, closed, or switched on or off. */
async function news() { if (!ready || seen === null || looking) return; looking = true; try { const m = mark(await look()); if (m !== seen) { seen = m; send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }); } } finally { looking = false; } }

async function handle(m) {
  const ok = (result) => send({ jsonrpc: '2.0', id: m.id, result });
  if (m.method === 'initialize') return ok({ protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'kitchen-suite', title: 'Kitchen Suite', version: VERSION },
    instructions: 'The Kitchen Suite is a set of free programs for making games: Whisk (low-poly 3D kits), Pan (sounds, voices, music), Spatula (rigging and animation), Diffuser (visual effects), Ladle (interfaces and motion design), Colander (playtest reports). Start with kitchen_programs. A program’s own tools begin with its name and appear while it is open and connected. If the program was opened during this chat and you don’t see them, use kitchen_tools and kitchen_call. What you change appears live in the open program and can be undone there.' });
  if (m.method === 'notifications/initialized') { ready = true; return undefined; }
  if (m.id === undefined || m.id === null) return undefined;
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: await list() });
  if (m.method === 'tools/call') { let r; try { r = await call(String((m.params || {}).name || ''), (m.params || {}).arguments || {}); } catch (e) { r = text('Error: ' + e.message, true); } return ok(r); }
  return send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found: ' + m.method } });
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l) continue; let m; try { m = JSON.parse(l); } catch { continue; } handle(m).catch((e) => process.stderr.write(e.stack + '\n')); } });
process.stdin.on('end', () => process.exit(0));
setInterval(news, Number(process.env.KITCHEN_LOOK_MS) || LOOK_MS).unref();
