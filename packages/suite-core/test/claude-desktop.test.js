// The Claude Desktop extension, talked to the way Claude Desktop does (stdio), with stand-in programs on 127.0.0.1.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process'), zip = require('../src/savefile/zip'), cd = require('../src/claude-desktop');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function program(hub, id, tools, { enabled = true, listed = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), id)), seen = [];
  const srv = http.createServer((q, s) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => { const m = JSON.parse(b); seen.push([q.headers.authorization, m.method, m.params]); s.setHeader('content-type', 'application/json');
    if (q.headers.authorization !== 'Bearer secret-' + id) { s.statusCode = 401; return s.end('{"error":"wrong token"}'); }
    s.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: m.method === 'tools/list' ? { tools: tools.map((name) => ({ name, description: 'does ' + name, inputSchema: { type: 'object' } })) } : { content: [{ type: 'text', text: `${id} ran ${m.params.name} ${JSON.stringify(m.params.arguments)}` }] } })); }); });
  return new Promise((res) => srv.listen(0, '127.0.0.1', () => { const port = srv.address().port, f = path.join(dir, 'mcp.json');
    const set = (on) => fs.writeFileSync(f, JSON.stringify(id === 'whisk' ? { port, token: 'secret-' + id, enabled: on } : { url: `http://127.0.0.1:${port}/mcp`, token: 'secret-' + id, enabled: on })); set(enabled);
    fs.writeFileSync(path.join(hub, 'apps', id + '.json'), JSON.stringify({ id, name: id, version: '1.0.0', exe: process.execPath, dataDir: dir, mcp: listed ? { tokenFile: f } : null })); res({ seen, set, close: () => srv.close() }); }));
}
function client(hub) {
  const p = spawn(process.execPath, [path.join(cd.DIR, 'server/index.js')], { env: { ...process.env, KITCHEN_HUB: hub, KITCHEN_LOOK_MS: '150' } }), waiting = new Map(), notes = []; let buf = '', n = 0;
  p.stdout.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id === undefined) notes.push(m.method); else waiting.get(m.id)(m); } });
  const ask = (method, params) => new Promise((r) => { const id = ++n; waiting.set(id, r); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  return { ask, notes, tell: (method) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n'), end: () => p.stdin.end(), done: new Promise((r) => p.on('exit', r)) };
}

test('Claude Desktop: one server for every open program', async () => {
  const hub = fs.mkdtempSync(path.join(os.tmpdir(), 'hub')); fs.mkdirSync(path.join(hub, 'apps'));
  const pan = await program(hub, 'pan', ['play_sound']), whisk = await program(hub, 'whisk', ['whisk_status', 'add_part']), col = await program(hub, 'colander', ['list_runs'], { listed: false }), spat = await program(hub, 'spatula', ['add_key'], { enabled: false });
  const c = client(hub), i = await c.ask('initialize', { protocolVersion: '2025-06-18' }); assert.equal(i.result.capabilities.tools.listChanged, true); c.tell('notifications/initialized');
  const names = async () => (await c.ask('tools/list')).result.tools.map((t) => t.name);
  assert.deepEqual(await names(), ['kitchen_programs', 'kitchen_open', 'kitchen_tools', 'kitchen_call', 'whisk_status', 'whisk_add_part', 'pan_play_sound', 'colander_list_runs']);
  const use = async (name, args) => (await c.ask('tools/call', { name, arguments: args })).result, say = (r) => r.content[0].text;
  assert.equal(say(await use('pan_play_sound', { a: 1 })), 'pan ran play_sound {"a":1}'); assert.equal(say(await use('whisk_status')), 'whisk ran whisk_status {}');
  assert.equal(say(await use('kitchen_call', { program: 'whisk', tool: 'add_part', arguments: { shape: 'box' } })), 'whisk ran add_part {"shape":"box"}');
  assert.equal(pan.seen.at(-1)[0], 'Bearer secret-pan');
  const off = await use('kitchen_call', { program: 'spatula', tool: 'add_key' }); assert.ok(off.isError); assert.match(say(off), /switch the Claude connection on/); assert.equal(spat.seen.length, 0, 'a program that is off is never asked');
  const st = JSON.parse(say(await use('kitchen_programs'))).programs; assert.deepEqual(st.filter((p) => p.connected).map((p) => p.program), ['whisk', 'pan', 'colander']); assert.match(st.find((p) => p.program === 'spatula').note, /connection is off/); assert.equal(st.find((p) => p.program === 'ladle').installed, false);
  spat.set(true); for (let k = 0; k < 40 && !c.notes.length; k++) await wait(100); assert.deepEqual([...new Set(c.notes)], ['notifications/tools/list_changed']); assert.ok((await names()).includes('spatula_add_key'));
  pan.close(); assert.ok((await use('pan_play_sound')).isError); assert.ok((await use('kitchen_open', { program: 'nope' })).isError); assert.ok((await c.ask('resources/list')).error);
  for (const p of [whisk, col, spat]) p.close(); c.end(); assert.equal(await c.done, 0);
});

test('Claude Desktop: the .mcpb holds what the manifest names', () => {
  const f = zip.read(fs.readFileSync(cd.pack(fs.mkdtempSync(path.join(os.tmpdir(), 'mcpb'))))), m = JSON.parse(f.get('manifest.json')), src = f.get('server/index.js').toString();
  assert.ok(f.has(m.server.entry_point) && f.has(m.icon)); assert.ok(src.includes(`VERSION = '${m.version}'`)); for (const t of m.tools) assert.ok(src.includes(`name: '${t.name}'`));
});

test('Whisk: the tool list can be loaded by the program', () => { const w = require('../../../apps/whisk/mcp/whisk-mcp.js'); assert.ok(w.TOOLS.length > 20 && w.INSTRUCTIONS.includes('Whisk')); });
