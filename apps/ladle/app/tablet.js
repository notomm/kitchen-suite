// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Drawing on a tablet: a small server on the home network, only while the window with the QR code is open. The address has a random code in it, made new every time;
// the first device that opens it is the only one that gets in. It serves the page in ladle/tablet and passes messages on (WebSocket) to ladle/js/tabletui.js; it cannot read or write files.
'use strict';
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const QRCode = require('./vendor/qrcode'), L = require('./vendor/qrcode/QRErrorCorrectLevel');
const PORT = 47816, MOST = 64 * 1024 * 1024;
let server = null, code = '', port = 0, sock = null, device = '', h = null;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
/** what the page may load, and where it is */
const FILES = { '': 'tablet/index.html', 'index.html': 'tablet/index.html', 'tablet.css': 'tablet/tablet.css', 'tablet.js': 'tablet/tablet.js', 'brushmenu.css': 'css/brushmenu.css', 'link.js': 'tablet/link.js', 'live.js': 'tablet/live.js', 'icons.js': 'js/icons.js', 'core/raster.js': 'js/core/raster.js', 'core/blend.js': 'js/core/blend.js', 'core/anim.js': 'js/core/anim.js', 'core/strokeshape.js': 'js/core/strokeshape.js', 'brushmenu.js': 'js/brushmenu.js', 'icon.png': 'assets/icon.png', 'mark.svg': 'assets/mark.svg', 'inter-400.woff2': 'assets/fonts/inter-latin-400-normal.woff2', 'inter-700.woff2': 'assets/fonts/inter-latin-700-normal.woff2' };
const FONTS = '@font-face{font-family:Inter;font-weight:400;src:url(inter-400.woff2)}@font-face{font-family:Inter;font-weight:700;src:url(inter-700.woff2)}';
const own = (ip) => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
const addresses = () => Object.entries(os.networkInterfaces()).flatMap(([name, A]) => (A || []).filter((a) => (a.family === 'IPv4' || a.family === 4) && !a.internal && !a.address.startsWith('169.254.')).map((a) => ({ name, ip: a.address }))).sort((a, b) => /virtual|vethernet|vmware|wsl|docker|vpn/i.test(a.name) - /virtual|vethernet|vmware|wsl|docker|vpn/i.test(b.name) || own(a.ip) - own(b.ip));
const qr = (text) => { const q = new QRCode(-1, L.M); q.addData(text); q.make(); return q.modules.map((r) => r.map((v) => (v ? 1 : 0)).join('')); };
const info = () => ({ on: !!server, connected: !!sock, links: server ? addresses().map(({ name, ip }) => { const url = `http://${ip}:${port}/${code}/`; return { name, ip, url, qr: qr(url) }; }) : [] });
const same = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
/** the part of the address behind the code, or null */
const behind = (url) => { const m = /^\/([\w-]+)\/([^?]*)/.exec(url || ''); return m && same(m[1], code) ? m[2] : null; };
function serve(req, res) {
  const rel = behind(req.url), head = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws:; frame-ancestors 'none'" };
  if (rel === null || req.method !== 'GET') { res.writeHead(404, head); return res.end('This link is no longer valid. Scan the code in Ladle again.'); } if (rel === 'fonts.css') { res.writeHead(200, { ...head, 'Content-Type': 'text/css' }); return res.end(FONTS); }
  if (!Object.hasOwn(FILES, rel)) { res.writeHead(404, head); return res.end(); } fs.readFile(path.join(h.root, FILES[rel]), (e, b) => { res.writeHead(e ? 404 : 200, { ...head, 'Content-Type': TYPES[path.extname(FILES[rel])] }); res.end(e ? '' : b); });
}
// ---------------------------------------------------------------- WebSocket (RFC 6455), as much as this needs
function frame(op, data) { const n = data.length, b = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x80 | op, 127]), (() => { const q = Buffer.alloc(8); q.writeBigUInt64BE(BigInt(n)); return q; })()]); return Buffer.concat([b, data]); }
function upgrade(req, s) {
  const no = (why) => { s.end(`HTTP/1.1 403 Forbidden\r\nConnection: close\r\nX-Why: ${why}\r\n\r\n`); }, rel = behind(req.url), id = /[?&]d=([\w-]{8,64})/.exec(req.url || '')?.[1]; if (rel !== 'ws' || !id || !req.headers['sec-websocket-key']) return no('link'); try { if (new URL(req.headers.origin).host !== req.headers.host) return no('origin'); } catch { return no('origin'); } if (device && device !== id) return no('taken');
  device = id; if (sock) sock.destroy(); sock = s; s.setNoDelay(true); s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
  let buf = Buffer.alloc(0), parts = [], kind = 0, size = 0; const gone = () => { if (sock === s) { sock = null; h.state(info()); } }; s.on('close', gone); s.on('error', () => s.destroy()); h.state(info());
  s.on('data', (d) => { buf = buf.length ? Buffer.concat([buf, d]) : d; for (;;) { if (buf.length < 2) return; const fin = buf[0] & 128, op = buf[0] & 15; let n = buf[1] & 127, at = 2; if (!(buf[1] & 128)) return s.destroy(); if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); at = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); at = 10; } if (n + size > MOST) return s.destroy(); if (buf.length < at + 4 + n) return; const m = buf.subarray(at, at + 4), p = Buffer.from(buf.subarray(at + 4, at + 4 + n)); for (let i = 0; i < n; i++) p[i] ^= m[i & 3]; buf = buf.subarray(at + 4 + n);
    if (op === 8) { s.end(frame(8, Buffer.alloc(0))); return; } if (op === 9) { s.write(frame(10, p)); continue; } if (op === 10) continue; if (op) { kind = op; parts = []; size = 0; } parts.push(p); size += n; if (!fin) continue; const all = Buffer.concat(parts); parts = []; size = 0; h.message(kind === 1 ? all.toString('utf8') : new Uint8Array(all)); } });
}
/** hooks: { root: the ladle folder, message(text or bytes), state(info) } */
function start(hooks) { h = hooks; if (server) return Promise.resolve(info()); code = crypto.randomBytes(12).toString('base64url'); device = ''; return new Promise((ok, no) => { let p = PORT; const s = http.createServer(serve); s.on('upgrade', upgrade); s.on('error', (e) => { if (e.code === 'EADDRINUSE' && p < PORT + 20) s.listen(++p, '0.0.0.0'); else no(e); }); s.on('listening', () => { server = s; port = p; ok(info()); }); s.listen(p, '0.0.0.0'); }); }
function stop() { if (sock) sock.destroy(); sock = null; if (server) { server.close(); server.closeAllConnections?.(); } server = null; code = ''; device = ''; }
/** text or bytes to the tablet → false when it is too far behind */
function send(m) { if (!sock) return false; sock.write(typeof m === 'string' ? frame(1, Buffer.from(m)) : frame(2, Buffer.from(m.buffer, m.byteOffset, m.byteLength))); return sock.writableLength < 8e6; }
module.exports = { start, stop, send, info };
