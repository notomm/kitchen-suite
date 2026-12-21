// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Hello Whisk - example plugin. Copy this folder, rename it, change plugin.json and start hacking.
// Whisk calls activate(whisk) once at start-up. Everything you can use is on the `whisk` object (see the manual, chapter "Plugins").

export function activate(whisk) {
  // 1. A new parametric shape: a hollow tube (shows up in "Add shape" with its own sliders)
  whisk.addShape({
    id: 'tube', label: 'Tube',
    params: { r: 0.5, wall: 0.08, h: 1, sides: 8 },
    build: ({ r, wall, h, sides }) => {
      const n = Math.max(3, Math.round(sides)), ri = Math.max(0.01, r - wall), faces = [];
      const P = (rad, a, y) => [Math.cos(a) * rad, y, Math.sin(a) * rad];
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
        faces.push({ v: [P(r, a0, 0), P(r, a0, h), P(r, a1, h), P(r, a1, 0)], role: 'side' });       // outside
        faces.push({ v: [P(ri, a1, 0), P(ri, a1, h), P(ri, a0, h), P(ri, a0, 0)], role: 'side' });    // inside
        faces.push({ v: [P(r, a0, h), P(ri, a0, h), P(ri, a1, h), P(r, a1, h)], role: 'top' });       // rim
        faces.push({ v: [P(ri, a0, 0), P(r, a0, 0), P(r, a1, 0), P(ri, a1, 0)], role: 'bottom' });
      }
      return faces;
    },
  });

  // 2. A prefab made of normal Whisk parts (Prefabs tab > "Plugins")
  whisk.addPrefab({
    id: 'hello_lamp_post', name: 'Lamp post (plugin)', cat: 'Plugins',
    parts: [
      { shape: 'cyl', p: { sides: 6, r: 0.07, rTop: 0.05, h: 2.6 }, pos: [0, 0, 0], mat: { tex: 'steel_dark' }, name: 'pole' },
      { shape: 'box', p: { w: 0.5, h: 0.08, d: 0.08 }, pos: [0.2, 2.55, 0], mat: { tex: 'steel_dark' }, name: 'arm' },
      { shape: 'box', p: { w: 0.22, h: 0.14, d: 0.22 }, pos: [0.42, 2.4, 0], mat: { tex: 'neon_warm' }, name: 'lamp' },
    ],
  });

  // 3. A texture drawn in code (Textures tab > Misc). 32 px = 2 m at 16 px per metre.
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
  for (let y = 0; y < 32; y++) { g.fillStyle = (Math.floor(y / 4) % 2) ? '#d8a640' : '#2c3446'; g.fillRect(0, y, 32, 1); }
  whisk.addTexture({ id: 'hello_hazard_stripes', name: 'hazard stripes (plugin)', category: 'Misc', tile: 2, canvas: c });

  // 4. A command in the Plugins menu
  whisk.addMenuItem('Random hue for the selection', () => {
    const parts = whisk.selectedParts(); if (!parts.length) return whisk.toast('Select some parts first');
    whisk.pushUndo(); const h = Math.round(Math.random() * 360 - 180);
    parts.forEach(p => { p.mat.h = h; whisk.updatePart(p); }); whisk.toast('Hue ' + h);
  });

  // 5. A panel in the right sidebar
  whisk.addPanel({
    title: 'Piece stats',
    render: (el) => { const p = whisk.piece; el.innerHTML = `<div class="muted">${p ? p.parts.length + ' parts · ' + Object.keys(p.groups || {}).length + ' groups' : 'no piece'}</div>`; },
  });

  // 6. An export format (Export As… list): one line per part with its position
  whisk.addExporter({
    id: 'parts_csv', label: 'Part list (.csv)', ext: 'csv',
    run: ({ items, baseName }) => {
      const rows = ['piece,part,shape,x,y,z']; const piece = whisk.piece;
      for (const part of piece.parts) rows.push([piece.name, part.name, part.shape, ...part.pos].join(','));
      return [{ name: baseName + '.csv', data: rows.join('\n') }];
    },
  });

  whisk.on('changed', () => {}); // listen to events: 'changed', 'selection', 'piece', 'editmode', 'shading'
}
