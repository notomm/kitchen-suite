// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// .spat: the Spatula project file. A ZIP (stored, not compressed, like Pan's .pan) with
//   project.json        { format: 'spatula-project', version, app, name, saved, dim, fps, objects, assets, anims, current, autoplay, view }
//   assets/<id>.<ext>   every model and picture the project uses (glb, gltf, fbx, png, wsk), so a .spat is self-contained.
import { zipSync, unzipSync, strToU8, strFromU8 } from '../../vendor/jsm/libs/fflate.module.js';
import { DOC_FORMAT, DOC_VERSION, BLOBS } from '../core/doc.js';
import { upgradeDoc } from '../core/cutscene.js';
import { FLAGS3D } from '../core/doc.js';

export const SPAT_EXT = 'spat';
export function encodeSpat(doc) {
  const d = { ...doc, format: DOC_FORMAT, version: DOC_VERSION, app: 'Spatula', saved: new Date().toISOString() };
  const files = { 'project.json': strToU8(JSON.stringify(d)) };
  for (const [id, a] of Object.entries(doc.assets || {})) { const b = BLOBS.get(id); if (b) files[a.file] = b; }
  return zipSync(files, { level: 0 });
}
export function decodeSpat(bytes) {
  let files; try { files = unzipSync(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)); } catch { throw new Error('This is not a Spatula project (.spat)'); }
  if (!files['project.json']) throw new Error('This is not a Spatula project (.spat)');
  let doc; try { doc = JSON.parse(strFromU8(files['project.json'])); } catch { throw new Error('The project file is damaged (project.json cannot be read)'); }
  if (doc.format !== DOC_FORMAT) throw new Error('This is not a Spatula project');
  if (doc.version > DOC_VERSION) console.warn('project made with a newer Spatula');
  const blobs = new Map(); const missing = [];
  for (const [id, a] of Object.entries(doc.assets || {})) { if (files[a.file]) blobs.set(id, files[a.file]); else missing.push(a.name); }
  doc.objects ||= []; doc.anims ||= []; doc.assets ||= {}; doc.view ||= {}; doc.fps ||= 30;
  upgradeDoc(doc, FLAGS3D);   // older projects: clips shared by characters split, camera cuts as keys, Director 2D / 3D
  return { doc, blobs, missing };
}
