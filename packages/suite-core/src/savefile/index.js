// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Kitchen Package: the suite's standard save container.
//
// A Kitchen Package is a ZIP file with this layout:
//   manifest.json        { format: "kitchen-package", version: 1, app, title, created, modified, project, preview, logo, extra }
//   project/<file>       the program's own project file, unchanged (.pan, .wsk, .spat, .dfsr …)
//   preview.png|jpg      optional snapshot of the work (shown by the launcher and file browsers)
//   logo.png             the app logo, so a package is recognisable even without the app installed
//
// Why a wrapper and not a new project format: every program keeps reading and writing its existing files
// exactly as before (nothing breaks for current users). A package adds the preview and the metadata the
// launcher needs, and any program can read another program's package manifest without understanding its project.
'use strict';
const fs = require('fs');
const path = require('path');
const zip = require('./zip');
const branding = require('../branding');

const FORMAT = 'kitchen-package';
const VERSION = 1;
const DEFAULT_EXT = '.kpkg';

function decodeImage(img) {
  if (!img) return null;
  if (Buffer.isBuffer(img) || img instanceof Uint8Array) {
    const b = Buffer.from(img);
    const ext = b[0] === 0x89 && b[1] === 0x50 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : null;
    if (!ext) throw new Error('The preview must be a PNG or JPEG image.');
    return { ext, data: b };
  }
  const m = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(String(img));
  if (!m) throw new Error('The preview must be a PNG or JPEG image (or a data: URL of one).');
  return { ext: m[1].toLowerCase() === 'png' ? 'png' : 'jpg', data: Buffer.from(m[2], 'base64') };
}
function pngSize(b) { return b && b[0] === 0x89 && b.length > 24 ? { width: b.readUInt32BE(16), height: b.readUInt32BE(20) } : {}; }

/**
 * Builds a package in memory.
 * @param {object} o
 * @param {{id:string,name:string,version:string}} o.app      who wrote it
 * @param {Buffer|Uint8Array|string} o.project               the project file's bytes
 * @param {string} o.projectName                             file name inside the package, e.g. "Forest.pan"
 * @param {{format?:string,version?:number}} [o.projectInfo] the project's own format id/version (from its file)
 * @param {Buffer|string} [o.preview]                        PNG/JPEG bytes or data: URL
 * @param {Buffer|string|false} [o.logo]                     defaults to the suite branding icon for app.id; false = none
 * @param {string} [o.title]  @param {object} [o.extra]  @param {string} [o.created]
 * @returns {Buffer}
 */
function pack(o) {
  if (!o || !o.app || !o.app.id) throw new Error('pack() needs app.id, app.name and app.version.');
  if (o.project === undefined || o.project === null) throw new Error('pack() needs the project data.');
  const projectName = path.basename(o.projectName || `project${o.projectExt || ''}`);
  const now = new Date().toISOString();
  const entries = [];
  const preview = decodeImage(o.preview);
  let logo = null;
  if (o.logo !== false) {
    const lp = o.logo ? null : branding.iconPath(o.app.id, 256);
    logo = o.logo ? decodeImage(o.logo) : lp ? { ext: 'png', data: fs.readFileSync(lp) } : null;
  }
  const manifest = {
    format: FORMAT, version: VERSION,
    app: { id: o.app.id, name: o.app.name || o.app.id, version: o.app.version || null },
    title: o.title || projectName.replace(/\.[^.]+$/, ''),
    created: o.created || now, modified: now,
    project: { path: `project/${projectName}`, format: (o.projectInfo || {}).format || null, version: (o.projectInfo || {}).version || null },
    preview: preview ? { path: `preview.${preview.ext}`, ...pngSize(preview.data) } : null,
    logo: logo ? { path: `logo.${logo.ext}` } : null,
    extra: o.extra || {},
  };
  entries.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) });
  entries.push({ name: manifest.project.path, data: Buffer.isBuffer(o.project) ? o.project : Buffer.from(o.project instanceof Uint8Array ? o.project : String(o.project)) });
  if (preview) entries.push({ name: manifest.preview.path, data: preview.data });
  if (logo) entries.push({ name: manifest.logo.path, data: logo.data });
  return zip.write(entries);
}

/**
 * Reads a package. Refuses anything that is not a Kitchen Package with a friendly message (suite rule §6).
 * @param {Buffer} buf
 * @param {{expectApp?:string}} [opts]  pass the reader's app id to refuse another program's package
 * @returns {{manifest:object, project:Buffer, projectName:string, preview:Buffer|null, logo:Buffer|null}}
 */
function unpack(buf, { expectApp } = {}) {
  const files = zip.read(buf);
  const mf = files.get('manifest.json');
  if (!mf) throw new Error('This is not a Kitchen Package (manifest.json is missing).');
  let manifest; try { manifest = JSON.parse(mf.toString('utf8')); } catch { throw new Error('This Kitchen Package is damaged (its manifest is not readable).'); }
  if (manifest.format !== FORMAT) throw new Error('This is not a Kitchen Package.');
  if (!(manifest.version >= 1) || manifest.version > VERSION) throw new Error(`This Kitchen Package was made by a newer version (package version ${manifest.version}). Please update.`);
  if (expectApp && manifest.app && manifest.app.id !== expectApp) throw new Error(`This package belongs to ${manifest.app.name || manifest.app.id}, not this program.`);
  const project = files.get(manifest.project && manifest.project.path);
  if (!project) throw new Error('This Kitchen Package is damaged (the project file is missing).');
  return {
    manifest, project, projectName: path.posix.basename(manifest.project.path),
    preview: manifest.preview ? files.get(manifest.preview.path) || null : null,
    logo: manifest.logo ? files.get(manifest.logo.path) || null : null,
  };
}

/** Just the manifest (for the launcher's file browser and thumbnails). */
function info(buf) { const r = unpack(buf); return { manifest: r.manifest, hasPreview: !!r.preview }; }

/** True when the bytes start like a ZIP and carry a kitchen-package manifest. */
function isPackage(buf) { try { return buf && buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50 && !!info(buf); } catch { return false; } }

const packFile = (file, o) => { const b = pack(o); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, b); return file; };
const unpackFile = (file, opts) => unpack(fs.readFileSync(file), opts);

module.exports = { FORMAT, VERSION, DEFAULT_EXT, pack, unpack, info, isPackage, packFile, unpackFile };
