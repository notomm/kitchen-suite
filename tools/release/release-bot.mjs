#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The release bot (.github/workflows/release-bot.yml). Once a week it looks at the project and, when a new version is due,
// prepares it as a pull request: the version bump plus a short summary of what's new. The owner merges it (one tap) to
// publish, or closes it to wait. Nothing is published without that merge. MAINTAINER_GUIDE.md › The release bot.
//
// The rules (the same as the maintainer guide's "Dev, beta, RC or stable?"):
//   beta  → next beta   when there are new commits since the last beta
//   beta  → rc.1        when the beta is BETA_DAYS old and no open issue is labelled critical or regression
//   rc    → next rc     when there are new commits since the last RC (fixes need a fresh RC)
//   rc    → stable      when the RC is RC_DAYS old, unchanged, and no critical or regression issue is open
//   stable→ X.Y.Z+1     when there are new commits and CHANGELOG "Unreleased" only has fixes (straight to stable)
//   stable→ X.Y+1.0-beta.1 / X+1.0.0-beta.1   when "Unreleased" has Added / Removed or "Breaking" entries
//   never: when the checks on main are not green, or the current version was never published
//
//   node tools/release/release-bot.mjs plan [--out dir]   (in the workflow: decides, writes decision.json and pr-body.md)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const RULES = { betaDays: 14, rcDays: 7, labels: ['critical', 'regression'] };

/** Parses 1.2.3, 1.2.3-beta.4, 1.2.3-rc.1. */
export function parse(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-(beta|rc)\.(\d+))?$/.exec(String(v).replace(/^v/, ''));
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], stage: m[4] || 'stable', n: m[5] ? +m[5] : 0, base: `${m[1]}.${m[2]}.${m[3]}` };
}

/** The sections of CHANGELOG.md › Unreleased: { added: [...], changed: [...], fixed: [...], removed: [...], breaking: bool }. */
export function unreleased(md) {
  const m = /^## \[Unreleased\][^\n]*\n([\s\S]*?)(?=^## \[|(?![\s\S]))/m.exec(md || '');
  const out = { added: [], changed: [], fixed: [], removed: [], security: [], deprecated: [], breaking: false, text: m ? m[1].trim() : '' };
  if (!m) return out;
  let cur = null;
  for (const line of m[1].split('\n')) {
    const h = /^###\s+(\w+)/.exec(line); if (h) { cur = h[1].toLowerCase(); continue; }
    if (/^\s*[-*]\s+/.test(line) && cur && out[cur]) out[cur].push(line.replace(/^\s*[-*]\s+/, '').trim());
  }
  out.breaking = /\bbreaking\b/i.test(m[1]) || out.removed.length > 0;
  return out;
}

/**
 * Decides the next version. Inputs: version (from version.json), tagExists, tagDate, now, commits (count of real commits since
 * that tag), problems (open critical/regression issues), ciGreen, changes (unreleased()). Returns { next, stage, why } or
 * { next: null, why }.
 */
export function decide({ version, tagExists, tagDate, now = new Date(), commits, problems, ciGreen, changes, rules = RULES }) {
  const v = parse(version);
  if (!v) return { next: null, why: `version.json says "${version}", which is not a suite version.` };
  if (!tagExists) return { next: null, why: `Version ${version} has not been published yet (no GitHub release v${version}): publish it, or re-run its failed build, first.` };
  if (!ciGreen) return { next: null, why: 'The checks on main are not green. Fix them first: a release is only proposed from a green main.' };
  const days = tagDate ? Math.floor((new Date(now) - new Date(tagDate)) / 86400000) : 0;
  const crit = problems > 0 ? `${problems} open issue(s) labelled ${rules.labels.join(' or ')}` : '';
  if (v.stage === 'beta') {
    if (days >= rules.betaDays && !problems)
      return { next: `${v.base}-rc.1`, stage: 'rc', why: `Beta ${version} has been out ${days} days (${rules.betaDays} needed) with no open ${rules.labels.join(' or ')} issue. Time for the release candidate: from then on only serious fixes.` };
    if (commits > 0)
      return { next: `${v.base}-beta.${v.n + 1}`, stage: 'beta', why: `${commits} new commit(s) since beta ${version}: a new beta lets testers try them.${days >= rules.betaDays && problems ? ` (Not an RC yet: ${crit}.)` : ''}` };
    return { next: null, why: `Nothing new since beta ${version}, and ${problems ? crit : `it is ${days} of ${rules.betaDays} days old`}.` };
  }
  if (v.stage === 'rc') {
    if (commits > 0)
      return { next: `${v.base}-rc.${v.n + 1}`, stage: 'rc', why: `${commits} new commit(s) since ${version}: the fixes need a fresh release candidate before the stable release.` };
    if (days >= rules.rcDays && !problems)
      return { next: v.base, stage: 'stable', why: `Release candidate ${version} has been out ${days} days (${rules.rcDays} needed), unchanged, with no open ${rules.labels.join(' or ')} issue. It can become the stable ${v.base}.` };
    return { next: null, why: `Release candidate ${version} is waiting: ${problems ? crit : `${days} of ${rules.rcDays} days`}.` };
  }
  // stable
  if (commits === 0) return { next: null, why: `Nothing new since ${version}.` };
  if (changes.breaking)
    return { next: `${v.major + 1}.0.0-beta.1`, stage: 'beta', why: `${commits} new commit(s), and CHANGELOG › Unreleased has removed or breaking changes: a new MAJOR version, starting with its first beta.` };
  if (changes.added.length)
    return { next: `${v.major}.${v.minor + 1}.0-beta.1`, stage: 'beta', why: `${commits} new commit(s), and CHANGELOG › Unreleased has new features (Added): a new MINOR version, starting with its first beta.` };
  return { next: `${v.major}.${v.minor}.${v.patch + 1}`, stage: 'stable', why: `${commits} new commit(s), and CHANGELOG › Unreleased has only fixes and small changes: a PATCH release, straight to stable.` };
}

// ---------------------------------------------------------------- the summary for the owner
/** Asks GitHub Models (free in GitHub Actions with the workflow's own token) for a short plain-words summary. */
export async function aiSummary({ version, changelogText, commitLines, token, model = process.env.RELEASE_BOT_MODEL || 'openai/gpt-4.1-mini', fetchImpl = globalThis.fetch }) {
  if (!token) return null;
  const prompt = `You help the owner of Kitchen Suite (free desktop tools for making games: Whisk, Pan, Spatula, Diffuser, Colander and the Kitchen Suite Manager) decide whether to publish version ${version}.
Summarize what is new since the last published version, for a busy non-programmer, in plain English, in Markdown:
### New features
- one short line each, naming the program it belongs to
### Bug fixes
- one short line each
### Other changes
- one short line each (only if there are some)
Use at most 12 bullets in total, group small related items, skip purely internal changes (tests, workflows, tooling) unless they matter to users.
Use only the information below. Never invent anything. If a section is empty, leave it out. No introduction, no conclusion.

CHANGELOG (Unreleased):
${changelogText.slice(0, 12000) || '(empty)'}

Commits since the last published version:
${commitLines.slice(0, 200).join('\n').slice(0, 12000) || '(none)'}`;
  try {
    const r = await fetchImpl('https://models.github.ai/inference/chat/completions', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ model, temperature: 0.2, messages: [{ role: 'user', content: prompt }] }),
    });
    if (!r.ok) { console.warn(`GitHub Models answered ${r.status}: ${(await r.text()).slice(0, 300)}`); return null; }
    const j = await r.json(); const text = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    return text && text.trim() ? { text: text.trim(), model } : null;
  } catch (e) { console.warn('GitHub Models could not be reached:', e.message); return null; }
}

/** Without AI: the changelog's own lines, grouped. */
export function plainSummary(changes, commitLines) {
  const part = (title, items) => (items.length ? `### ${title}\n${items.slice(0, 15).map((x) => `- ${x.length > 220 ? x.slice(0, 217) + '…' : x}`).join('\n')}${items.length > 15 ? `\n- …and ${items.length - 15} more` : ''}\n` : '');
  const s = part('New features', changes.added) + part('Bug fixes', changes.fixed) + part('Other changes', [...changes.changed, ...changes.removed, ...changes.security]);
  return s || `### Commits\n${commitLines.slice(0, 20).map((c) => `- ${c}`).join('\n') || '- (none)'}\n`;
}

export function prBody({ decision, version, summary, ai, changes, commitLines, rules = RULES }) {
  const kind = { beta: 'a **beta** (testers; may have bugs)', rc: 'a **release candidate** (should be final; only serious fixes after it)', stable: 'a **stable** release (for everyone)' }[decision.stage];
  return `## Publish Kitchen Suite ${decision.next}?

This would be ${kind}, after ${version}.

**Why now:** ${decision.why}

## What's new
${ai ? `> Summary written by AI (GitHub Models, \`${ai.model}\`) from the changelog and the commits. The full lists are below.\n\n${summary}` : summary}

## Your choice
- **Merge** this pull request to publish it. The tag is created and all programs are built for Windows, macOS and Linux (about 30–60 minutes). Nothing else to do.
- **Close** it to wait. The bot asks again next week if it's still due.
- Not sure? Comment, or ask Claude to look at this pull request.

<details><summary>Changelog entries since ${version}</summary>

${changes.text || '(empty)'}

</details>

<details><summary>Commits since ${version} (${commitLines.length})</summary>

${commitLines.map((c) => `- ${c}`).join('\n') || '(none)'}

</details>

<sub>Made by the release bot (.github/workflows/release-bot.yml). Rules: a beta becomes an RC after ${rules.betaDays} quiet days, an RC becomes stable after ${rules.rcDays} quiet days; "quiet" means no open issue labelled ${rules.labels.map((l) => `\`${l}\``).join(' or ')}.</sub>
`;
}

/** Keeps only the changelog entries added since `tag` (from git diff), and rebuilds the text from them. */
export function filterChanges(changes, addedLines) {
  const added = new Set(addedLines.map((l) => l.replace(/^\s*[-*]\s+/, '').trim()));
  const out = { ...changes };
  for (const k of ['added', 'changed', 'fixed', 'removed', 'security', 'deprecated']) out[k] = changes[k].filter((x) => added.has(x));
  out.breaking = out.removed.length > 0 || [...added].some((x) => /\bbreaking\b/i.test(x));
  const sec = (h, items) => (items.length ? `### ${h}\n${items.map((x) => `- ${x}`).join('\n')}\n` : '');
  out.text = [sec('Added', out.added), sec('Changed', out.changed), sec('Fixed', out.fixed), sec('Removed', out.removed), sec('Security', out.security)].join('\n').trim();
  return out;
}

// ---------------------------------------------------------------- the workflow side
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const gh = (...a) => { try { return execFileSync('gh', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { console.warn(`gh ${a.join(' ')}: ${(e.stderr || e.message).toString().trim()}`); return null; } };

function sinceTag(changes, tag) {
  if (!tag) return changes;
  let diff = '';
  try { diff = git('diff', '-M', '--unified=0', `${tag}..HEAD`, '--', 'docs/CHANGELOG.md', 'CHANGELOG.md'); } catch { return changes; }
  const lines = diff.split('\n').filter((l) => /^\+\s*[-*]\s+/.test(l)).map((l) => l.slice(1));
  return filterChanges(changes, lines);
}

async function plan(outDir) {
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'release', 'version.json'), 'utf8')).version;
  const tag = `v${version}`;
  let tagExists = true, tagDate = null;
  try { tagDate = git('log', '-1', '--format=%cI', tag); } catch { tagExists = false; }
  // the release's own date is the real "out since". A tag without a published release (a failed build) is not out yet.
  const rel = tagExists ? gh('release', 'view', tag, '--json', 'publishedAt', '-q', '.publishedAt') : null;
  if (rel) tagDate = rel; else tagExists = false;
  const commitLines = tagExists
    ? git('log', `${tag}..HEAD`, '--no-merges', '--format=%s%x09%an').split('\n').filter(Boolean)
      .filter((l) => !/\[skip ci\]|^Version \d|^Release v/.test(l) && !/github-actions\[bot\]$/.test(l)).map((l) => l.split('\t')[0])
    : [];
  const open = new Set();
  for (const l of RULES.labels) { const r = gh('issue', 'list', '--state', 'open', '--label', l, '--json', 'number', '-q', '.[].number'); if (r) r.split('\n').filter(Boolean).forEach((n) => open.add(n)); }
  const problems = open.size;
  const run = gh('run', 'list', '--workflow', 'ci.yml', '--branch', 'main', '--event', 'push', '--limit', '1', '--json', 'headSha,conclusion,status');
  let ciGreen = false;
  try { const [r] = JSON.parse(run || '[]'); ciGreen = !!r && r.conclusion === 'success'; } catch {}
  // only what was written into the changelog since the last published version (before 1.0.0 "Unreleased" keeps growing)
  const changes = sinceTag(unreleased(fs.readFileSync(path.join(ROOT, 'docs/CHANGELOG.md'), 'utf8')), tagExists ? tag : null);
  const decision = decide({ version, tagExists, tagDate, commits: commitLines.length, problems, ciGreen, changes });
  console.log(`version ${version} · published ${tagExists ? tagDate : 'no'} · ${commitLines.length} commit(s) · ${problems} critical/regression issue(s) · CI ${ciGreen ? 'green' : 'not green'}`);
  console.log(decision.next ? `→ propose ${decision.next}: ${decision.why}` : `→ nothing to propose: ${decision.why}`);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'decision.json'), JSON.stringify(decision, null, 2));
  if (!decision.next) return;
  const ai = await aiSummary({ version: decision.next, changelogText: changes.text, commitLines, token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN });
  const summary = ai ? ai.text : plainSummary(changes, commitLines);
  fs.writeFileSync(path.join(outDir, 'pr-body.md'), prBody({ decision, version, summary, ai, changes, commitLines }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd] = process.argv.slice(2);
  const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : path.join(ROOT, 'dist', 'release-bot');
  if (cmd === 'plan') await plan(out);
  else { console.error('usage: node tools/release/release-bot.mjs plan [--out dir]'); process.exit(2); }
}
