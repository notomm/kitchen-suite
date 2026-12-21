// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Example Diffuser plug-in. Copy this folder into %APPDATA%\Diffuser\DiffuserData\plugins\
// (or use Preferences ▸ Plug-ins ▸ Install plug-in folder…), turn it on, then Reload Diffuser.
export function activate(diffuser) {
  // A command in the Plug-ins ▾ menu: a ring of eight glowing spheres under a new Node3D.
  diffuser.addMenuItem('Add a ring of sparks', () => {
    diffuser.pushUndo();
    const ring = diffuser.addNode('Node3D', { name: 'SparkRing', pos: [0, 1, 0] });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const s = diffuser.addNode('MeshInstance3D', { name: 'Spark', parent: ring.id, pos: [Math.cos(a) * 1.5, 0, Math.sin(a) * 1.5], scl: [0.2, 0.2, 0.2], opts: { mesh: 'SphereMesh' } });
      Object.assign(s.props.material, { albedo: '#ffd27a', emission: '#ffb02e', emission_energy: 3 });
    }
    diffuser.changed();
    diffuser.select([ring.id]);
    diffuser.toast('Added a ring of sparks. Press <kbd>I</kbd> to key it, then rotate it on the timeline.');
  });
  // A panel (Window ▾ › Hello) that counts the nodes in the scene.
  diffuser.addPanel({ id: 'hello', title: 'Hello', icon: 'puzzle', dock: 'right', render: (el) => {
    const n = Object.keys(diffuser.doc.scene.nodes).length - 1;
    el.innerHTML = `<p>Hello from a plug-in! This scene has <b>${n}</b> node(s).</p>`;
  } });
  diffuser.on('doc', () => {});
}
