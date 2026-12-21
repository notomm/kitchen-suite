// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// A .gltf keeps its data in other files (scene.bin, textures/…png) next to it. Spatula stores a model as one asset inside the
// project, so on import the .gltf and everything it points to are packed into one self-contained .glb (nothing is re-encoded).
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ktx2: 'image/ktx2' };
const pad4 = (n) => (n + 3) & ~3;
// a 1 × 1 grey PNG: stands in for a texture that cannot be found
const GREY = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNoaGgAAAMEAYFL09IQAAAAAElFTkSuQmCC'), c => c.charCodeAt(0));
function fromDataUri(uri) {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(uri); if (!m) throw new Error('a broken data: address');
  if (m[2]) { const s = atob(m[3]), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return { bytes: b, mime: m[1] }; }
  return { bytes: new TextEncoder().encode(decodeURIComponent(m[3])), mime: m[1] };
}
/**
 * gltfText: the .gltf's JSON text; resolve(uri) -> Promise<Uint8Array | null> finds a file it points to.
 * Returns { glb, missing }: a picture that cannot be found is replaced by a plain grey one and listed in `missing`; a missing
 * data file (.bin) is an error, since the model cannot be built without it.
 */
export async function gltfToGlb(gltfText, resolve) {
  const json = JSON.parse(gltfText), missing = [], lostPics = [], parts = [];
  const load = async (uri, pic) => {
    if (uri.startsWith('data:')) return fromDataUri(uri);
    const name = decodeURIComponent(uri), bytes = await resolve(name).catch(() => null); if (!bytes) { (pic ? lostPics : missing).push(name); return pic ? { bytes: GREY, mime: 'image/png' } : null; }
    return { bytes, mime: MIME[name.split('.').pop().toLowerCase()] || '' };
  };
  let size = 0; const put = (bytes) => { const at = size; parts.push({ at, bytes }); size = pad4(at + bytes.length); return at; };
  const bufAt = [];
  for (const b of json.buffers || []) { if (!b.uri) { bufAt.push(null); continue; } const r = await load(b.uri); bufAt.push(r ? put(r.bytes) : null); }
  for (const v of json.bufferViews || []) { if (bufAt[v.buffer] == null) continue; v.byteOffset = (v.byteOffset || 0) + bufAt[v.buffer]; v.buffer = 0; }
  json.bufferViews ||= [];
  for (const img of json.images || []) {
    if (!img.uri) continue; const r = await load(img.uri, true);
    json.bufferViews.push({ buffer: 0, byteOffset: put(r.bytes), byteLength: r.bytes.length }); img.bufferView = json.bufferViews.length - 1;
    img.mimeType = img.mimeType || r.mime || 'image/png'; delete img.uri;
  }
  if (missing.length) throw new Error(`its data is in other files: it needs ${missing.map(n => '“' + n + '”').join(', ')}: keep ${missing.length > 1 ? 'them' : 'it'} next to the .gltf (as saved), or choose ${missing.length > 1 ? 'them' : 'it'} together with the .gltf`);
  if (json.buffers?.some(b => !b.uri && json.buffers.length > 1)) throw new Error('it has a buffer with no file');
  const bin = new Uint8Array(size); for (const p of parts) bin.set(p.bytes, p.at);
  json.buffers = size ? [{ byteLength: size }] : [];
  let js = new TextEncoder().encode(JSON.stringify(json)); const jl = pad4(js.length), jsp = new Uint8Array(jl).fill(0x20); jsp.set(js); js = jsp;
  const total = 12 + 8 + jl + (size ? 8 + size : 0), out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4E4F534A, true); out.set(js, 20);
  if (size) { dv.setUint32(20 + jl, size, true); dv.setUint32(24 + jl, 0x004E4942, true); out.set(bin, 28 + jl); }
  return { glb: out, missing: lostPics };
}
