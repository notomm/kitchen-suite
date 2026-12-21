// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Colander's macOS input agent (JavaScript for Automation, run by /usr/bin/osascript; nothing to install).
// Finds the game's windows with CGWindowList, brings its app to the front, and posts mouse and keyboard events with CGEventPost.
// macOS asks once for permission: System Settings > Privacy & Security > Accessibility > Colander.
ObjC.import('Cocoa');
ObjC.import('CoreGraphics');
ObjC.import('ApplicationServices');
var stdout = $.NSFileHandle.fileHandleWithStandardOutput;
function out(s) { stdout.writeData($(s + '\n').dataUsingEncoding($.NSUTF8StringEncoding)); }
var MOD = { 56: 0x20000, 59: 0x40000, 58: 0x80000 };      // Shift, Control, Option -> CGEventFlags
var flags = 0, left = false, pos = { x: 0, y: 0 };
function post(e) { $.CGEventPost(0, e); }                   // kCGHIDEventTap
function mouse(type, btn, clicks) {
  var e = $.CGEventCreateMouseEvent(null, type, pos, btn);
  if (clicks) $.CGEventSetIntegerValueField(e, 1, clicks);   // kCGMouseEventClickState: 2 = the second click of a double click
  if (flags) $.CGEventSetFlags(e, flags);
  post(e);
}
function windows(pids) {
  var set = {}; pids.forEach(function (p) { set[p] = true; });
  var list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1 | 16, 0))) || [];   // on screen, no desktop
  var best = null;
  list.forEach(function (w) {
    if (!set[w.kCGWindowOwnerPID] || w.kCGWindowLayer !== 0) return;
    var b = w.kCGWindowBounds; if (!b || b.Width < 2 || b.Height < 2) return;
    if (!best || b.Width * b.Height > best.w * best.h) best = { id: w.kCGWindowNumber, pid: w.kCGWindowOwnerPID, x: b.X, y: b.Y, w: b.Width, h: b.Height };
  });
  if (!best) return null;
  var front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  best.fg = !!front && front.processIdentifier === best.pid; best.hung = false;
  // a window's title bar is part of its bounds: keep the input below it
  best.y += 28; best.h -= 28;
  return best;
}
function handle(c) {
  switch (c.op) {
    case 'window': return windows(c.pids);
    case 'front': { var fa = $.NSWorkspace.sharedWorkspace.frontmostApplication; return !!fa && fa.processIdentifier === c.pid; }
    case 'focus': { var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(c.pid); return app && !app.isNil() ? !!app.activateWithOptions(2) : false; }
    case 'move': pos = { x: c.x, y: c.y }; mouse(left ? 6 : 5, 0); return null;               // dragged while the left button is down
    case 'button': { var right = c.b === 'right'; if (!right) left = !!c.down; mouse(right ? (c.down ? 3 : 4) : (c.down ? 1 : 2), right ? 1 : 0, c.clicks || 0); return null; }
    case 'wheel': { var e = $.CGEventCreateScrollWheelEvent2(null, 1, 1, -c.dy, 0, 0); post(e); return null; }
    case 'key': {
      if (MOD[c.code]) flags = c.down ? (flags | MOD[c.code]) : (flags & ~MOD[c.code]);
      var k = $.CGEventCreateKeyboardEvent(null, c.code, !!c.down); $.CGEventSetFlags(k, flags); post(k); return null;
    }
    default: throw new Error('unknown op ' + c.op);
  }
}
out('READY ' + JSON.stringify({ trusted: !!$.AXIsProcessTrusted() }));
var stdin = $.NSFileHandle.fileHandleWithStandardInput, buf = '';
while (true) {
  var d = stdin.availableData; if (d.length === 0) break;
  buf += $.NSString.alloc.initWithDataEncoding(d, $.NSUTF8StringEncoding).js;
  var i;
  while ((i = buf.indexOf('\n')) >= 0) {
    var line = buf.slice(0, i); buf = buf.slice(i + 1); var c = {};
    try { c = JSON.parse(line); out(JSON.stringify({ id: c.id, ok: true, r: handle(c) })); }
    catch (err) { out(JSON.stringify({ id: c.id || 0, ok: false, r: String(err) })); }
  }
}
