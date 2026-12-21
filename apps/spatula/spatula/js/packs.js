// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Animation and character packs from outside Spatula (Preferences ▸ Libraries): a checklist of free packs whose license lets
// anyone use and share them (CC0), downloaded from their official pages on OpenGameArt only when the user asks, unpacked into
// SpatulaData\Library\Packs\<id> with a pack.json (name, author, license, source, files), and listed in the Kits panel, where
// their models are added to the project and their animations retargeted onto the selected character.
// Two "starter" packs (Quaternius' Universal Animation Libraries) come first; a build that ships them in resources\starter
// installs them without downloading.
import { unzipSync } from '../vendor/jsm/libs/fflate.module.js';
import { NATIVE } from './bridge.js';

export const CATALOG = [
  { id: 'ual1', starter: true, name: 'Universal Animation Library', by: 'Quaternius', license: 'CC0 1.0 (public domain)', kind: 'animations',
    page: 'https://opengameart.org/content/universal-animation-library', file: 'universal_animation_librarystandard.zip',
    about: '45 humanoid animations (locomotion in 8 directions, jump, combat, emotes…) on one universal rig: retarget them onto any humanoid.' },
  { id: 'ual2', starter: true, name: 'Universal Animation Library 2', by: 'Quaternius', license: 'CC0 1.0 (public domain)', kind: 'animations',
    page: 'https://opengameart.org/content/universal-animation-library-2', file: 'universal_animation_library_2standard.zip',
    about: 'About 90 more humanoid animations on the same rig (parkour, farming, zombie, combat…).' },
  { id: 'kaykit-anim', name: 'KayKit Character Animations', by: 'Kay Lousberg', license: 'CC0 1.0 (public domain)', kind: 'animations',
    page: 'https://opengameart.org/content/kaykit-character-animations', file: 'kaykit_character_animations_1.0.zip',
    about: 'Idle, walk, run, jump, cheer, wave… for KayKit characters (retargets onto humanoids). The newest version is on itch.io: download it there and use Install from a zip.', itch: 'https://kaylousberg.itch.io/kaykit-character-animations' },
  { id: 'kenney-mini', name: 'Kenney Mini Characters', by: 'Kenney', license: 'CC0 1.0 (public domain)', kind: 'characters',
    page: 'https://opengameart.org/content/mini-character-1', file: 'kenney_mini-characters.zip', about: '12 small rigged characters with their animations, wheelchair users included.' },
  { id: 'kenney-anim1', name: 'Kenney Animated Characters 1', by: 'Kenney', license: 'CC0 1.0 (public domain)', kind: 'characters',
    page: 'https://opengameart.org/content/animated-characters-1', file: 'kenney_animated-characters-1.zip', about: 'A rigged human with skins (survivor, zombie…) and idle, run and jump.' },
  { id: 'kenney-anim3', name: 'Kenney Animated Characters 3', by: 'Kenney', license: 'CC0 1.0 (public domain)', kind: 'characters',
    page: 'https://opengameart.org/node/142537', file: 'kenney_animated-characters-3.zip', about: 'A rigged human with 4 skins and 3 animations.' },
];
const KEEP = /\.(glb|gltf|bin|fbx|png|jpe?g|txt|md|pdf)$/i;   // models, their pictures and the license/readme files
export const PACKS = { list: [], busy: null, progress: null };
const subs = new Set(); export const onPacks = (f) => { subs.add(f); return () => subs.delete(f); };
const changed = () => subs.forEach(f => { try { f(PACKS); } catch { } });
if (NATIVE?.onPackProgress) NATIVE.onPackProgress((p) => { PACKS.progress = p; changed(); });

export async function refreshPacks() { PACKS.list = NATIVE ? await NATIVE.packList() : []; changed(); return PACKS.list; }
export const installed = (id) => PACKS.list.find(p => p.id === id);
/** the model files of an installed pack (for the Kits panel) */
export const packModels = (p) => (p.files || []).filter(f => /\.(glb|gltf|fbx)$/i.test(f)).sort((a, b) => (/\.glb$/i.test(b) - /\.glb$/i.test(a)) || a.localeCompare(b));

/** unpack a pack's zip into the library and write its pack.json */
async function unpack(entry, bytes, source) {
  const dir = await NATIVE.packDir(), sep = dir.includes('\\') ? '\\' : '/', root = dir + sep + entry.id; let files;
  try { files = unzipSync(new Uint8Array(bytes)); } catch (e) { throw new Error('the zip could not be opened (' + e.message + ')'); }
  const kept = []; for (const [name, data] of Object.entries(files)) { if (name.endsWith('/') || !KEEP.test(name) || name.includes('__MACOSX') || name.split('/').some(s => s === '..')) continue;
    await NATIVE.writeFile(root + sep + name.split('/').join(sep), data); kept.push(name); }
  if (!kept.some(f => /\.(glb|gltf|fbx)$/i.test(f))) throw new Error('the zip has no models (.glb, .gltf or .fbx) Spatula can use');
  const man = { id: entry.id, name: entry.name, by: entry.by, license: entry.license, kind: entry.kind, page: entry.page, source, installed: new Date().toISOString(), files: kept };
  await NATIVE.writeFile(root + sep + 'pack.json', new TextEncoder().encode(JSON.stringify(man, null, 1)));
  await refreshPacks(); return man;
}
/** download (from its official page) and install one pack */
export async function installPack(entry) {
  if (!NATIVE) throw new Error('packs are installed in the desktop app');
  PACKS.busy = entry.id; PACKS.progress = { status: 'Starting…' }; changed();
  try { const starter = (await NATIVE.starterPacks()).find(s => s.id === entry.id);
    if (starter) { PACKS.progress = { status: 'Unpacking the copy that came with Spatula…' }; changed(); return await unpack(entry, await NATIVE.readFile(starter.path), 'bundled with Spatula'); }
    const r = await NATIVE.packDownload(entry.page, entry.file); PACKS.progress = { status: 'Unpacking…' }; changed(); return await unpack(entry, r.bytes, r.url); }
  finally { PACKS.busy = null; PACKS.progress = null; changed(); }
}
/** a zip the user downloaded (e.g. the newest KayKit from itch.io) */
export async function installPackZip(entry, path) { PACKS.busy = entry.id; changed(); try { return await unpack(entry, await NATIVE.readFile(path), path); } finally { PACKS.busy = null; changed(); } }
export async function removePack(id) { await NATIVE.packRemove(id); await refreshPacks(); }
export const cancelPack = () => NATIVE?.packCancel();
/** install the starter packs that ship with this build (first start, quietly) */
export async function installStarters() { if (!NATIVE) return 0; await refreshPacks(); let n = 0;
  // ready-made .sanim / .skit (e.g. Spatula's own CC0 starter humanoid animations) go straight into the kit library, once
  const lib = (await NATIVE.packDir()).replace(/[\\/]Packs$/, ''), sep = lib.includes('\\') ? '\\' : '/', have = await NATIVE.listDir(lib).catch(() => []);
  for (const s of await NATIVE.starterPacks()) if (/\.(sanim|skit)$/i.test(s.file || '')) { try {   // ours: a newer build's copy replaces an older one of the same name
    const dst = lib + sep + s.file, was = have.find(p => p.endsWith(sep + s.file)), bytes = await NATIVE.readFile(s.path); if (was && (await NATIVE.statFile(was)).size === bytes.length) continue;
    await NATIVE.writeFile(dst, bytes); n++; } catch (err) { console.warn('starter kit', s.file, err); } }
  for (const s of await NATIVE.starterPacks()) { if (/\.(sanim|skit)$/i.test(s.file || '')) continue; const e = CATALOG.find(c => c.id === s.id); if (e && !installed(e.id)) { try { await installPack(e); n++; } catch (err) { console.warn('starter pack', e.id, err); } } } return n; }
/** the files of one model of a pack, ready for importFiles (a .gltf brings its .bin and pictures) */
export async function packFiles(p, rel) {
  const sep = p.dir.includes('\\') ? '\\' : '/', abs = (r) => p.dir + sep + r.split('/').join(sep), out = [{ name: rel.split('/').pop(), bytes: await NATIVE.readFile(abs(rel)), path: abs(rel) }];
  return out;
}
