#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk MCP server for Claude Code (stdio, no dependencies).
// It forwards every tool call to the running Whisk app (localhost bridge, port + token in WhiskData/mcp.json).
// Run with Node 18+, or with Whisk itself:  ELECTRON_RUN_AS_NODE=1 Whisk.exe whisk-mcp.js
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http');

function dataDir() {
  if (process.env.WHISK_DATA) return process.env.WHISK_DATA;
  const base = process.platform === 'win32' ? (process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'))
    : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support') : (process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'));
  return path.join(base, 'Whisk', 'WhiskData');
}
function callWhisk(name, args) {
  return new Promise((resolve, reject) => {
    let cfg; try { cfg = JSON.parse(fs.readFileSync(path.join(dataDir(), 'mcp.json'), 'utf8')); } catch (e) { return reject(new Error('Whisk has never been started on this computer (no mcp.json). Open Whisk first.')); }
    if (cfg.enabled === false) return reject(new Error('The Claude Code bridge is switched off in Whisk (Library tab > Claude Code).'));
    const body = JSON.stringify({ name, args });
    const req = http.request({ host: '127.0.0.1', port: cfg.port, path: '/tool', method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.token, 'content-length': Buffer.byteLength(body) }, timeout: 310000 }, (res) => {
      let d = ''; res.on('data', c => d += c); res.on('end', () => { try { const r = JSON.parse(d); if (res.statusCode !== 200) return reject(new Error(r.error || ('HTTP ' + res.statusCode))); r.ok ? resolve(r.result) : reject(new Error(r.error || 'tool failed')); } catch (e) { reject(new Error('bad reply from Whisk')); } }); });
    req.on('error', () => reject(new Error('Whisk is not running (or the bridge is off). Open Whisk, then try again.'))); req.on('timeout', () => req.destroy(new Error('Whisk did not answer in time')));
    req.end(body);
  });
}
const S = (props, req = []) => ({ type: 'object', properties: props, required: req });
const vec3 = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };
const TOOLS = [
  ['whisk_status', 'Current state of Whisk: open collection, open piece, number of parts, grid settings. Call this first.', S({})],
  ['list_collections', 'List the saved collections (libraries of pieces).', S({})],
  ['open_collection', 'Open a collection by name (create:true makes a new empty one).', S({ name: { type: 'string' }, create: { type: 'boolean' } }, ['name'])],
  ['list_pieces', 'List the pieces (modular meshes) of the open collection.', S({})],
  ['open_piece', 'Open a piece in the editor by name.', S({ name: { type: 'string' } }, ['name'])],
  ['new_piece', 'Create a new piece and open it. Optionally start from a prefab id (e.g. body_plaster, tile_ground).', S({ name: { type: 'string' }, from_prefab: { type: 'string' } }, ['name'])],
  ['piece_action', 'Rename, duplicate or delete a piece.', S({ name: { type: 'string' }, action: { type: 'string', enum: ['rename', 'duplicate', 'delete'] }, new_name: { type: 'string' } }, ['name', 'action'])],
  ['get_piece', 'All parts of the open piece (or the named one): id, name, shape, params, pos [x,y,z] m, rot [x,y,z] degrees (Y-up, front = +Z), texture, top_texture, hue/saturation/brightness, group.', S({ name: { type: 'string' } })],
  ['list_prefabs', 'List prefab ids by category (windows, sills, doors, facade, roof parts, bodies 4x4 m, grid tiles 2 m, props). Facade prefabs have their back at z=0 and stick out toward +Z.', S({ category: { type: 'string' } })],
  ['list_textures', 'List texture ids (seamless pixel-art library + user textures) with category, tile size and mode.', S({ category: { type: 'string' }, search: { type: 'string' } })],
  ['add_part', 'Add a primitive part. shapes: box{w,h,d,bevel,top}, cyl{sides,r,rTop,h}, wedge{w,h,d}, stairs{w,h,d,steps}, roofHip{w,h,d,ridge,over}, roofGable{w,h,d,over}, arch{w,h,d,pointed}, dome{r,sides,rings,squash}, panel{w,h,arch}. Origin = bottom centre.',
    S({ shape: { type: 'string' }, params: { type: 'object' }, pos: vec3, rot: vec3, texture: { type: 'string' }, top_texture: { type: 'string' }, name: { type: 'string' }, main_body: { type: 'boolean' } }, ['shape'])],
  ['add_prefab', 'Place a prefab (group of parts) at pos with a Y rotation in degrees. rot_y 0 faces +Z, 90 faces +X, 180 faces -Z, -90 faces -X.', S({ prefab: { type: 'string' }, pos: vec3, rot_y: { type: 'number' } }, ['prefab'])],
  ['update_parts', 'Change parts by id: params, pos, rot, texture, top_texture (null clears), hue (-180..180), saturation and brightness (-100..100), name, map (auto/tile/fit), hidden.', S({ ids: { type: 'array', items: { type: 'string' } }, changes: { type: 'object' } }, ['ids', 'changes'])],
  ['delete_parts', 'Delete parts by id.', S({ ids: { type: 'array', items: { type: 'string' } } }, ['ids'])],
  ['undo', 'Undo the last edit of the open piece (redo:true to redo).', S({ redo: { type: 'boolean' } })],
  ['make_variants', 'Generate style-consistent variants of the open piece. rules: walls, trims, windows, ground, corner, extras, colors, mirror. add:true adds them to the collection.', S({ count: { type: 'number' }, rules: { type: 'array', items: { type: 'string' } }, seed: { type: 'number' }, add: { type: 'boolean' } })],
  ['create_texture', 'Create a seamless pixel texture: either generator {size,bw,bh,stagger,round,seed,fills:[4 hex],gaps:[4 hex dark->light]} (flat rounded tiles with camo gutters, kit style) or png_base64. add_to_library:true = program library, false = only this collection.',
    S({ name: { type: 'string' }, category: { type: 'string' }, tile_m: { type: 'number' }, mode: { type: 'string', enum: ['tile', 'decal'] }, glow: { type: 'boolean' }, add_to_library: { type: 'boolean' }, generator: { type: 'object' }, png_base64: { type: 'string' } }, ['name'])],
  ['screenshot', 'Render the open piece and return a PNG. view: current, iso (2.5D iso angle), front, back, right, left, top. baked:true shows the final pixel-AO bake.', S({ view: { type: 'string' }, baked: { type: 'boolean' } })],
  ['export_piece', 'Bake the open (or named) piece and write a .glb to an absolute path.', S({ path: { type: 'string' }, name: { type: 'string' } }, ['path'])],
  ['export_library', 'Bake every piece of the open collection into one .glb + make_meshlibrary.gd + README.txt in an absolute folder (Godot GridMap MeshLibrary).', S({ folder: { type: 'string' }, separate: { type: 'boolean' }, collision: { type: 'boolean' }, unlit: { type: 'boolean' } }, ['folder'])],
  ['export_as', 'Export to an absolute path in any format: glb, gltf, obj (+mtl+png), fbx or blend (fbx/blend use the Blender installed on this computer). scope: piece (open or named piece) or collection. spread:true lays collection pieces out on a grid (default for non-glb). separate:true also writes one file per piece. godot:true adds the MeshLibrary script for collection .glb.',
    S({ path: { type: 'string' }, format: { type: 'string', enum: ['glb', 'gltf', 'obj', 'fbx', 'blend'] }, scope: { type: 'string', enum: ['piece', 'collection'] }, name: { type: 'string' }, spread: { type: 'boolean' }, separate: { type: 'boolean' }, unlit: { type: 'boolean' }, godot: { type: 'boolean' } }, ['path'])],
  ['save_wsk', 'Save the open collection as a Whisk work file (.wsk, absolute path) that can be reopened later. Without path it re-saves the linked .wsk.', S({ path: { type: 'string' } })],
  ['open_file', 'Open a file by absolute path, like File > Open: .wsk/.json open as a collection, models (.glb .gltf .obj .fbx .blend .dae .stl .ply) become pieces of the open collection.', S({ path: { type: 'string' } }, ['path'])],
  ['import_models', 'Import model files (absolute paths: .glb .gltf .obj .fbx, or .blend .dae .stl .ply via Blender) as new pieces of the open collection.', S({ paths: { type: 'array', items: { type: 'string' } } }, ['paths'])],
  ['import_collection', 'Import a Whisk file (.wsk or collection .json, absolute path). merge:true adds its pieces to the open collection, otherwise it becomes a new collection.', S({ path: { type: 'string' }, merge: { type: 'boolean' } }, ['path'])],
].map(([name, description, inputSchema]) => ({ name, description, inputSchema }));

const INSTRUCTIONS = 'Whisk is a low-poly pixel-art modular kit editor (2.5D pixel-art style) for Godot GridMaps. Units are metres, Y up, piece front = +Z, grid cell 2x2 m, levels 1 m, building floors 4x4x3 m. Use whisk_status first, screenshot often to check your work.';

function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }
async function handle(m) {
  if (m.method === 'initialize') return send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'whisk', version: '1.0.0-beta.12' },
    instructions: INSTRUCTIONS } });
  if (m.method === 'ping') return send({ jsonrpc: '2.0', id: m.id, result: {} });
  if (m.method === 'tools/list') return send({ jsonrpc: '2.0', id: m.id, result: { tools: TOOLS } });
  if (m.method === 'tools/call') {
    const { name, arguments: args } = m.params || {};
    try { const r = await callWhisk(name, args || {}); const content = [];
      if (r && r.image) { content.push({ type: 'image', data: r.image, mimeType: 'image/png' }); delete r.image; }
      content.push({ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r, null, 1) }); send({ jsonrpc: '2.0', id: m.id, result: { content } }); }
    catch (e) { send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true } }); }
    return;
  }
  if (m.id !== undefined && m.id !== null) send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found: ' + m.method } });
}
// also loaded by Whisk itself, whose /mcp address answers Claude Desktop with the same list
if (require.main !== module) { module.exports = { TOOLS, INSTRUCTIONS }; return; }
let buf = '', inflight = 0, ended = false;
const maybeExit = () => { if (ended && inflight === 0) process.exit(0); };
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { buf += chunk; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
  let m; try { m = JSON.parse(line); } catch { continue; } inflight++; handle(m).finally(() => { inflight--; maybeExit(); }); } });
process.stdin.on('end', () => { ended = true; maybeExit(); });
