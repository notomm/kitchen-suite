// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Translated manual chapters. Every manual loads this with
//   <script src="/kitchen-ui/kitchen-docs.js" data-app="whisk" defer></script>
// It asks the program for the chapters of the chosen Language Pack (manuals/<app>.html, made of
// <section data-chapter="id">…</section>) and puts each one in place of the English chapter with the same id.
// Chapters a pack doesn't have yet stay in English, so a manual is never half empty. Opened from disk, on GitHub or
// while printing the PDF there is no program to ask, and the manual stays English.
const me = document.currentScript || document.querySelector('script[src$="kitchen-docs.js"]');
const app = (me && me.dataset.app) || '';
const bridge = () => { try { return window.kitchen || (window.parent !== window && window.parent.kitchen) || null; } catch { return null; } };

/** The English chapter `id`: a <section id> (Colander) or an <h2 id> plus everything up to the next <h2>. */
function chapterNodes(id) {
  const at = document.getElementById(id); if (!at) return null;
  if (at.tagName !== 'H2') return { host: at, nodes: [...at.childNodes] };
  const nodes = [at]; for (let n = at.nextSibling; n && !(n.nodeType === 1 && (n.tagName === 'H2' || n.querySelector && n.querySelector('h2'))); n = n.nextSibling) nodes.push(n);
  return { host: null, nodes };
}

async function apply() {
  const k = bridge(); if (!k || !k.i18n || !app) return;
  let r; try { r = await k.i18n.manual(app); } catch { return; }
  if (!r || !r.html) return;
  document.documentElement.lang = r.locale; document.documentElement.dir = r.dir || 'ltr';
  const tpl = document.createElement('template'); tpl.innerHTML = r.html;
  for (const sec of tpl.content.querySelectorAll('section[data-chapter]')) {
    const id = sec.dataset.chapter, old = chapterNodes(id); if (!old) continue;
    const frag = document.createDocumentFragment(); [...sec.childNodes].forEach((n) => frag.appendChild(n));
    const h = frag.querySelector('h2'); if (h && !old.host) { h.id = id; const was = old.nodes[0]; if (was.className) h.className = was.className; }
    if (old.host) { old.host.replaceChildren(frag); old.host.setAttribute('lang', r.locale); }
    else { old.nodes[0].before(frag); old.nodes.forEach((n) => n.remove()); }
    // the table of contents shows the translated title too
    const title = h && h.textContent.trim();
    if (title) document.querySelectorAll(`a[href="#${CSS.escape(id)}"]`).forEach((a) => { if (!a.closest('section[data-chapter]') && a.textContent.trim()) a.textContent = title.replace(/^\d+\.\s*/, (m) => (/^\d/.test(a.textContent.trim()) ? m : '')); });
  }
  document.dispatchEvent(new CustomEvent('kitchen-docs-translated', { detail: { locale: r.locale } }));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();
