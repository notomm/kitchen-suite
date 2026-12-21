// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Optional AI critique of a finished run (off unless the user adds an OpenRouter key or connects Claude through MCP).
// Material: summary.json, the end of run.log, a few frames from the video and the final screenshot. Result: ai-critique.json
// (format "colander-critique") and ai-critique.md in the Run Bundle. Pure Node; the HTTP call gets a fetch function from main.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const DISCLAIMER = 'AI opinion, not a measurement: a language model guessed this from a few frames and the log of an automated run (random input, no sound). Take it with a grain of salt and get human playtesters to confirm it before making big changes.';
const CATEGORIES = {
  onboarding: 'Onboarding clarity', fun_pacing: 'Fun / pacing', ui_ux: 'UI / UX friction', difficulty: 'Difficulty curve', bugs: 'Bugs / edge cases',
  accessibility: 'Accessibility / readability', audio_juice: 'Audio / juice cues', softlock: 'Softlock / dead-end risk',
};

/** is this folder a Run Bundle? (summary.json with format colander-run, or a run.log made by Colander) */
function isBundle(dir) {
  try { const s = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')); return s.format === 'colander-run'; } catch { }
  try { return fs.statSync(path.join(dir, 'run.log')).isFile() && /\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d/.test(path.basename(dir)); } catch { return false; }
}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
function tail(file, lines = 200, maxChars = 14000) {
  try { const t = fs.readFileSync(file, 'utf8').split(/\r?\n/); return t.slice(-lines).join('\n').slice(-maxChars); } catch { return ''; }
}
function grab(ffmpeg, file, at, png = false) {
  return new Promise((res) => {
    const args = [...(png ? [] : ['-ss', at.toFixed(2)]), '-i', file, '-frames:v', '1', '-vf', 'scale=768:-2', '-q:v', '5', '-f', 'image2', '-c:v', 'mjpeg', 'pipe:1'];
    execFile(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...args], { encoding: 'buffer', maxBuffer: 8 << 20, windowsHide: true, timeout: 20000 }, (e, out) => res(!e && out?.length > 500 ? out : null));
  });
}
/** material(dir, ffmpeg, frames): what the reviewer sees */
async function material(dir, ffmpeg, count = 6) {
  const sum = readJson(path.join(dir, 'summary.json')) || {}, log = tail(path.join(dir, 'run.log'));
  const frames = [], secs = Math.max(1, (sum.durationMs || 0) / 1000);
  const video = ['video.mp4', 'video-2.mp4'].map(f => path.join(dir, f)).find(f => fs.existsSync(f));
  if (ffmpeg && video) for (let i = 0; i < count - 1; i++) { const at = secs * (0.06 + 0.88 * i / Math.max(1, count - 2)); const j = await grab(ffmpeg, video, Math.min(at, secs - 0.5)); if (j) frames.push({ at: Math.round(at), jpg: j }); }
  const shot = path.join(dir, 'screenshot.png');
  if (fs.existsSync(shot)) { const j = ffmpeg ? await grab(ffmpeg, shot, 0, true) : null; frames.push({ at: 'end', jpg: j, png: j ? null : fs.readFileSync(shot) }); }
  return { summary: sum, log, frames, inputs: fs.existsSync(path.join(dir, 'inputs.csv')) };
}
function briefSummary(s) {
  const pick = (({ result, reason, summary, problem, build, mode, durationMs, exit, seed, input, errorLines, telemetry, events, check }) => ({ result, reason, summary, problem, build, mode, durationMs, exit, seed, input, errorLines, telemetry, events: (events || []).slice(0, 40), check }));
  return JSON.stringify(pick(s || {}), null, 1).slice(0, 6000);
}
const PROMPT = (m) => `You are an experienced game playtester and designer reviewing an AUTOMATED test run of a game build made by Colander (a monkey-testing tool).
Important limits: the input was random or scripted (not a human player), you only see ${m.frames.length} still frame(s) and the end of the log, and there is no sound. Say so when you can't judge something: use score null and confidence "low" rather than guessing.

Run summary (JSON):
${briefSummary(m.summary)}

End of run.log:
${m.log || '(empty)'}

Reply with ONE JSON object only, no other text:
{"summary": "2-4 sentences",
 "scores": {${Object.keys(CATEGORIES).map(k => `"${k}": {"score": 1-10 or null, "confidence": "low|medium|high", "notes": "..."}`).join(', ')}},
 "bugs": [{"title": "...", "evidence": "frame / log line / event", "severity": "low|medium|high"}],
 "ideas": [{"title": "feature or tuning idea", "why": "..."}]}
Categories: ${Object.entries(CATEGORIES).map(([k, v]) => `${k} = ${v}`).join('; ')}. For audio_juice judge only visible feedback (flashes, shake, particles) and say that sound was not captured. For softlock look for menus or states with no way out.`;

function messages(m) {
  const content = [{ type: 'text', text: PROMPT(m) }];
  for (const f of m.frames) {
    content.push({ type: 'text', text: f.at === 'end' ? 'Final screenshot:' : `Frame at ${f.at} s:` });
    content.push({ type: 'image_url', image_url: { url: f.jpg ? 'data:image/jpeg;base64,' + f.jpg.toString('base64') : 'data:image/png;base64,' + f.png.toString('base64') } });
  }
  return [{ role: 'user', content }];
}
/** parse(text): the model's JSON (also inside ``` fences), cleaned to the expected shape */
function clean(o) {
  o = o && typeof o === 'object' ? o : {};
  const scores = {};
  for (const k of Object.keys(CATEGORIES)) {
    const s = (o.scores || {})[k] || {};
    const n = s.score == null || s.score === '' ? NaN : Number(s.score); scores[k] = { score: Number.isFinite(n) ? Math.min(10, Math.max(1, Math.round(n))) : null, confidence: ['low', 'medium', 'high'].includes(s.confidence) ? s.confidence : 'low', notes: String(s.notes || '').slice(0, 1200) };
  }
  const list = (a, keys) => (Array.isArray(a) ? a : []).slice(0, 20).map(x => Object.fromEntries(keys.map(k => [k, String((x || {})[k] || '').slice(0, 600)])));
  return { summary: String(o.summary || '').slice(0, 2000), scores, bugs: list(o.bugs, ['title', 'evidence', 'severity']), ideas: list(o.ideas, ['title', 'why']) };
}
function parse(text) {
  const t = String(text || '').trim(), m = /```(?:json)?\s*([\s\S]*?)```/.exec(t), body = m ? m[1] : t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1);
  return clean(JSON.parse(body));
}

/** save(dir, result, meta): ai-critique.json + .md, and the file list in summary.json */
function save(dir, result, meta) {
  const out = { format: 'colander-critique', version: 1, provider: meta.provider, model: meta.model, createdAt: new Date().toISOString(), disclaimer: DISCLAIMER, ...clean(result) };
  fs.writeFileSync(path.join(dir, 'ai-critique.json'), JSON.stringify(out, null, 2));
  fs.writeFileSync(path.join(dir, 'ai-critique.md'), markdown(out));
  const sf = path.join(dir, 'summary.json'), s = readJson(sf);
  if (s) { s.files = { ...(s.files || {}), critique: 'ai-critique.json', critiqueText: 'ai-critique.md' }; fs.writeFileSync(sf, JSON.stringify(s, null, 2)); }
  fs.rm(path.join(dir, 'ai-request.json'), { force: true }, () => { });
  return out;
}
function markdown(c) {
  return [`# AI playtest critique`, '', `> **${DISCLAIMER}**`, '', `Provider: ${c.provider} · model: ${c.model} · ${c.createdAt}`, '', c.summary, '', '## Scores', '',
    '| Category | Score | Confidence | Notes |', '|---|---|---|---|',
    ...Object.entries(CATEGORIES).map(([k, v]) => { const s = c.scores[k]; return `| ${v} | ${s.score ?? '–'} | ${s.confidence} | ${s.notes.replace(/\|/g, '/').replace(/\n/g, ' ')} |`; }),
    '', '## Possible bugs', '', ...(c.bugs.length ? c.bugs.map(b => `- **${b.title}** (${b.severity || '?'}) – ${b.evidence}`) : ['- none named']),
    '', '## Ideas', '', ...(c.ideas.length ? c.ideas.map(i => `- **${i.title}** – ${i.why}`) : ['- none named']), ''].join('\n');
}

/** openRouter({dir, ffmpeg, key, model, fetch, base}) -> saved critique, or throws an Error with a plain message */
async function openRouter(o) {
  const m = await material(o.dir, o.ffmpeg);
  const base = (o.base || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
  const r = await o.fetch(base + '/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + o.key, 'Content-Type': 'application/json', 'X-Title': 'Colander' },
    body: JSON.stringify({ model: o.model || 'openrouter/auto', messages: messages(m), temperature: 0.4, max_tokens: 3000, response_format: { type: 'json_object' } }) });
  const txt = await r.text();
  if (!r.ok) {
    const why = { 401: 'OpenRouter refused the API key (check it in Preferences › AI testing).', 402: 'Your OpenRouter account has no credits left.', 404: 'OpenRouter doesn’t know that model, or it can’t read images: choose another one in Preferences › AI testing.', 429: 'OpenRouter is rate-limiting: try again in a minute.' }[r.status];
    let detail = ''; try { detail = JSON.parse(txt).error?.message || ''; } catch { }
    throw new Error(why || `OpenRouter answered ${r.status}${detail ? ': ' + detail.slice(0, 200) : ''}`);
  }
  let j; try { j = JSON.parse(txt); } catch { throw new Error('OpenRouter sent an answer Colander could not read.'); }
  const content = j.choices?.[0]?.message?.content;
  let result; try { result = parse(Array.isArray(content) ? content.map(c => c.text || '').join('') : content); } catch { throw new Error('The model did not answer in the expected format: try again or choose another model.'); }
  return save(o.dir, result, { provider: 'OpenRouter', model: j.model || o.model || 'openrouter/auto' });
}
/** models({key, fetch, base}): OpenRouter models that read images, cheapest first */
async function models(o) {
  const base = (o.base || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
  const r = await o.fetch(base + '/models', { headers: o.key ? { Authorization: 'Bearer ' + o.key } : {} });
  if (!r.ok) throw new Error('OpenRouter answered ' + r.status);
  const j = await r.json();
  return (j.data || []).filter(m => (m.architecture?.input_modalities || []).includes('image')).map(m => ({ id: m.id, name: m.name || m.id, price: +(m.pricing?.prompt || 0) })).sort((a, b) => a.price - b.price);
}
module.exports = { DISCLAIMER, CATEGORIES, isBundle, material, parse, save, openRouter, models, readJson, tail };
