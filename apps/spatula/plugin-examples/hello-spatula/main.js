// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Hello Spatula: an example plug-in. Install it with Preferences > Plug-ins > Install folder…, tick it, then Reload Spatula.
export function activate(spatula) {
  // File > Plug-ins > Bounce the selected node: four position keys on the current animation
  spatula.addMenuItem('Bounce the selected node', () => {
    const sel = spatula.selection(); const doc = spatula.project();
    if (!sel) return spatula.toast('Select a node first');
    const node = doc.objects.find(o => o.id === sel.id); const target = { obj: node, inner: sel.inner || '' };
    const anim = doc.anims.find(a => a.name === doc.current); if (!anim) return spatula.toast('Make an animation first');
    const path = spatula.objectPath(node) + (target.inner ? '/' + target.inner : '');
    const two = node.type === 'sprite' || node.type === 'node2d';
    const base = spatula.getProperty(target, 'position');
    const up = two ? [base[0], base[1] - 60] : [base[0], base[1] + 0.5, base[2]];
    spatula.pushUndo('Bounce');
    let tr = anim.tracks.find(t => t.path === (two ? path + ':position' : path) && t.type === (two ? 'value' : 'position_3d'));
    if (!tr) { tr = spatula.anim.newTrack(two ? 'value' : 'position_3d', two ? path + ':position' : path, two ? 'vec2' : 'vec3'); anim.tracks.push(tr); }
    const L = anim.length;
    spatula.anim.setKey(tr, 0, base, { e: 0.5 }); spatula.anim.setKey(tr, L / 2, up, { e: 2 }); spatula.anim.setKey(tr, L, base);
    spatula.changed('anim'); spatula.toast('Bounce keys added');
  });
  // a small panel at the bottom of the Inspector
  spatula.addPanel({ title: 'Hello', render: (el, sel) => { el.textContent = sel ? 'Selected: ' + sel.id : 'Nothing selected'; } });
}
