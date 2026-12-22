// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The release bot's rules (tools/release/release-bot.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, unreleased, plainSummary, prBody, aiSummary, filterChanges } from './release-bot.mjs';

const now = new Date('2027-01-20T08:00:00Z');
const ago = (d) => new Date(now - d * 86400000).toISOString();
const none = unreleased('');
const base = { tagExists: true, now, commits: 0, problems: 0, ciGreen: true, changes: none };

test('release bot: betas', () => {
  assert.equal(decide({ ...base, version: '1.0.0-beta.1', tagDate: ago(3), commits: 4 }).next, '1.0.0-beta.2');
  assert.equal(decide({ ...base, version: '1.0.0-beta.1', tagDate: ago(3) }).next, null);
  assert.equal(decide({ ...base, version: '1.0.0-beta.3', tagDate: ago(15) }).next, '1.0.0-rc.1');
  assert.equal(decide({ ...base, version: '1.0.0-beta.3', tagDate: ago(15), commits: 2 }).next, '1.0.0-rc.1');
  // a critical issue keeps it in beta
  assert.equal(decide({ ...base, version: '1.0.0-beta.3', tagDate: ago(15), problems: 1 }).next, null);
  assert.equal(decide({ ...base, version: '1.0.0-beta.3', tagDate: ago(15), problems: 1, commits: 1 }).next, '1.0.0-beta.4');
});
test('release bot: release candidates and stable', () => {
  assert.equal(decide({ ...base, version: '1.0.0-rc.1', tagDate: ago(2), commits: 1 }).next, '1.0.0-rc.2');
  assert.equal(decide({ ...base, version: '1.0.0-rc.1', tagDate: ago(8) }).next, '1.0.0');
  assert.equal(decide({ ...base, version: '1.0.0-rc.1', tagDate: ago(3) }).next, null);
  assert.equal(decide({ ...base, version: '1.0.0-rc.1', tagDate: ago(9), problems: 2 }).next, null);
});
test('release bot: after a stable release, the changelog picks the number', () => {
  const md = (body) => `# Changelog\n\n## [Unreleased]\n\n${body}\n\n## [1.0.0] - 2027-01-01\n- old\n`;
  assert.equal(decide({ ...base, version: '1.0.0', tagDate: ago(5), commits: 3, changes: unreleased(md('### Fixed\n- Pan crash')) }).next, '1.0.1');
  assert.equal(decide({ ...base, version: '1.0.0', tagDate: ago(5), commits: 3, changes: unreleased(md('### Added\n- Volumetric clouds in Diffuser\n### Fixed\n- x')) }).next, '1.1.0-beta.1');
  assert.equal(decide({ ...base, version: '1.2.3', tagDate: ago(5), commits: 3, changes: unreleased(md('### Removed\n- Old format')) }).next, '2.0.0-beta.1');
  assert.equal(decide({ ...base, version: '1.0.0', tagDate: ago(5) }).next, null);
});
test('release bot: never from a red main or an unpublished version', () => {
  assert.equal(decide({ ...base, version: '1.0.0-beta.1', tagDate: ago(30), commits: 9, ciGreen: false }).next, null);
  assert.equal(decide({ ...base, version: '1.0.0-beta.1', tagExists: false, commits: 9 }).next, null);
});
test('release bot: summary without AI, the pull request text, and AI failures', async () => {
  const ch = unreleased('## [Unreleased]\n### Added\n- Clouds\n### Fixed\n- A crash\n');
  const s = plainSummary(ch, ['Add clouds']);
  assert.match(s, /### New features\n- Clouds/); assert.match(s, /### Bug fixes\n- A crash/);
  const body = prBody({ decision: { next: '1.1.0-beta.1', stage: 'beta', why: 'because' }, version: '1.0.0', summary: s, ai: null, changes: ch, commitLines: ['Add clouds'] });
  assert.match(body, /Publish Kitchen Suite 1\.1\.0-beta\.1\?/); assert.match(body, /\*\*Merge\*\*/);
  assert.equal(await aiSummary({ version: '1', changelogText: '', commitLines: [], token: '' }), null);
  assert.equal(await aiSummary({ version: '1', changelogText: 'x', commitLines: [], token: 't', fetchImpl: async () => ({ ok: false, status: 429, text: async () => 'rate limited' }) }), null);
  const ok = await aiSummary({ version: '1', changelogText: 'x', commitLines: [], token: 't', fetchImpl: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '### New features\n- Clouds' } }] }) }) });
  assert.equal(ok.text, '### New features\n- Clouds');
});
test('release bot: only changelog entries written since the last version count', () => {
  const ch = unreleased('## [Unreleased]\n### Added\n- Old feature\n- Clouds\n### Fixed\n- Old fix\n');
  const f = filterChanges(ch, ['- Clouds']);
  assert.deepEqual(f.added, ['Clouds']); assert.deepEqual(f.fixed, []); assert.match(f.text, /### Added\n- Clouds/);
  assert.equal(filterChanges(ch, ['- Old fix']).added.length, 0);
});
