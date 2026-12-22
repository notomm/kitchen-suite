// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { readSpec, safeJoin, FLAG } = require('../src/exportjob');

test('no flag, no job', () => { assert.strictEqual(readSpec(['electron', '.', 'Forest.dfsr']), null); });

test('reads and cleans a spec', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kej-')); const f = path.join(d, 'spec.json');
  fs.writeFileSync(f, JSON.stringify({ input: 'a.wsk', out: 'o', what: ['library', 3], timeout: 5 }));
  const s = readSpec(['x', FLAG + f]);
  assert.ok(path.isAbsolute(s.input) && path.isAbsolute(s.out));
  assert.deepStrictEqual(s.what, ['library', '3']); assert.strictEqual(s.timeout, 30); assert.deepStrictEqual(s.options, {});
  fs.writeFileSync(f, '{"out":"o"}'); assert.throws(() => readSpec(['x', FLAG + f]), /input/);
});

test('writes stay inside the export folder', () => {
  const out = path.resolve(os.tmpdir(), 'kej-out');
  assert.strictEqual(safeJoin(out, 'library/a.glb'), path.join(out, 'library', 'a.glb'));
  assert.strictEqual(safeJoin(out, 'levels\\b.json'), path.join(out, 'levels', 'b.json'));
  for (const bad of ['', '../x', 'a/../../x', 'C:/x', 'a//b']) assert.throws(() => safeJoin(out, bad));
});
