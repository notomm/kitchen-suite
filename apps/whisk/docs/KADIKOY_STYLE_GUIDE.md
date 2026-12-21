# Kadıköy sci-fi kit: style guide for generating new modular pieces

Give this file to a new Claude chat (or Claude Code session) when you want more pieces in the same style as the
Kadıköy sci-fi kit and the Whisk prefabs. It has the look, the measurements and the file formats, so the new
pieces fit next to the 212 existing ones in a Godot GridMap without any fixing.

> **Prompt to paste with this file**
> "Read KADIKOY_STYLE_GUIDE.md. Follow every rule in it. Make these new modular pieces: … (list).
> Build them [with the Whisk MCP tools | as a Whisk collection .json I can import | with the Python kit generator].
> Before you hand them over, show me a screenshot or contact sheet of every piece and check them against the checklist at the end."

---

## 1. The look in one paragraph

A 2.5D pixel-art overworld (low-poly 3D seen from a fixed iso-like camera, like classic handheld RPGs), crossed with a cyberpunk Istanbul (Kadıköy, the waterfront, Haydarpaşa).
Low-poly blocks with **pixel-art textures at 16 px per metre**, nearest-neighbour filtering, and **baked fake
ambient occlusion in 3 hard bands** with cool purple tints. No real-time lighting is needed: the game uses
unshaded materials, so all shading is baked into the texture. Shapes are chunky and readable from the iso camera
(orthographic, about 30° down, 45° around). Old Ottoman/Art Nouveau buildings (plaster, stone trims, arched
windows, shingle roofs) are mixed with clean sci-fi pieces (white panels, dark steel, teal and magenta neon).

## 2. Grid, scale and anchoring (must follow)

- Units are metres. **Y is up** in Whisk, glTF and Godot. The **front of a piece faces +Z** (in Godot terms; the old Python code is Z-up with the front at −Y).
- **Cell = 2 × 2 m, level = 1 m.** GridMap: `cell_size = (2, 1, 2)`, `cell_center_x/z = true`, `cell_center_y = false`.
- **1-cell pieces:** origin = cell centre, at the bottom of the piece.
- **Terrain tiles:** the walking surface is at y = 0 and the body goes 1 m **down**, so stacked levels look like retaining walls.
- **Ramps and stairs:** rise 0 → 1 m toward **+X**. Stairs have 4 steps of 0.25 m, the same footprint as the ramps.
- **Water:** no water tiles. Use one water plane at ground − 1 m, so quay walls are exactly 1 m tall.
- **Building modules are 4 × 4 m (2 × 2 cells), with 3 m per floor (3 levels).** Origin = the centre of the anchor cell; the footprint covers that cell plus the next one toward +X and +Z. Floors and roofs of one building use the same anchor and stack every 3 m.
- **4 × 2 m props** (containers, gantries, long walls) cover 2 × 1 cells, anchored the same way toward +X.
- Whisk's built-in body prefabs are centred on the origin. For a 4 × 4 module, place them at (+1, 0, +1) so the footprint runs from −1 to +3 on X and Z, like the kit pieces (checked: `bld_floor_ottoman` spans x and z −1.17…3.17, with the cornice overhang).
- Footprints land exactly on cell edges. Only cornices and eaves may overhang, by 10–30 cm.
- Railings: 1 cell long, on the cell's front/back edge. Make `_straight`, `_end` and `_corner` versions.
- A wooden deck rotated by 90° needs an `_r` twin with the boards turned, so all boards run the same way.

## 3. Texture rules (the user rejected the opposite of each of these)

1. **Tiled textures are flat-filled tiles with rounded corners.** No gradients, highlights or noise inside a tile.
   All "shading" comes from the **gutter colours**: 4 gutter tones from dark to light, arranged in organic camo-like
   patches, plus 4 slightly different tile fill tones. Gutter darks must **not** be too dark.
2. **Never** use brick or stone-block textures (small staggered tiles) on metal, vehicles, boats, trains, tanks,
   containers or generators. Use flat solid colours with a tiny 2–3 tone dither, or a plate texture with big panels.
   Container sides are ribbed; their tops are flat.
3. Roof shingles: big staggered rounded tiles, whole tiles on each slope, with pale stone fascia, hip and rake trims.
4. Windows: flat glass colour, frame and mullions. **No diagonal reflection streaks.**
5. Signs: emissive pixel text (Turkish words: İskele, Çay Evi, Pazarı, Metro Hattı, Siber Çarşı, Tekno Döner…).
6. Neon: an emissive texture next to the colour texture; neon parts glow in lit mode and stay bright in unshaded mode.
7. Tile sizes follow the 16 px/m grid: a 32 × 32 px texture covers 2 × 2 m. Typical tiles are 16 × 16 px (1 m),
   16 × 8 (bricks/blocks), 8 × 8 (small tech tiles), or 16 × 4 (planks).
8. Decals (windows, doors, signs, vents) stretch to fit their face (`map: fit`); everything else tiles in metres (`map: tile`).

### Palettes (fills = 4 tile tones, gutters = 4 tones dark → light)

| material | fills | gutters | tile (w×h px) |
|---|---|---|---|
| plaza (blue-gray paving) | #6a7490 #626c88 #5a6480 #727c98 | #3c4660 #465068 #525c76 #5e6882 | 16×16 |
| plaza_glow (neon gutters) | #4c4a70 #444268 #3c3a60 #54527a | #262444 #2f2d52 #2a8a9a #38e8ff (lightest 2 glow) | 16×16 |
| concrete | #8a8f9c #828794 #7a7f8c #9298a4 | #545a68 #5e6472 #6a707e #767c8a | 16×16 |
| quay_wall | #6e7588 #666d80 #5e6578 #767d90 | #3a4152 #444b5c #50576a #5c6376 | 16×8 staggered |
| steel | #5d6b80 #566478 #4f5d72 #657388 | #2e3848 #364254 #434f64 #505c72 | 16×8 |
| steel_dark | #3c4658 #364050 #303a4a #424c5e | #1c2230 #232a3a #2c3446 #363e50 | 16×16 |
| scifi_wall (white panels) | #cdd5e4 #c4cddd #bbc5d6 #d6ddeb | #7e8aa6 #8894b0 #94a0ba #a2adc6 | 16×16 |
| hull_white | #d8dfec #cfd7e6 #c6cfe0 #e0e6f2 | #8f9bb4 #9aa6be #a6b1c8 #b3bdd2 | 16×8 |
| hull_blue | #3a5a9a #34528e #2e4a82 #406298 | #1e2f56 #25386a #2f4678 #3a5486 | 16×8 |
| dock_wood | #6a5a4c #605044 #584a3e #72624f | #2e2620 #382e26 #443830 #50443a | 16×4 planks |
| ruin (mossy stone) | #6a7468 #626c60 #5a6458 #727c6e | #2e4a38 #3a5c44 #4a7850 #58a060 | 16×8 |
| ruin_gray | #8a8e94 #80858c #767b82 #92969c | #3e4248 #4a4f56 #585d64 #686d74 | 16×8 |
| ruin_brick | #a5624c #995844 #8d503c #ae6c56 | #4e2e26 #5c362c #6a4034 #7a5042 | 8×4 |
| ruin_stone (sandstone) | #a39d8c #999383 #8f8979 #aaa492 | #524d3e #5e5847 #6c6652 #7c7660 | 16×8 |
| pier_stone | #9a9484 #908a7c #868072 #a29c8c | #5c574a #666052 #726c5c #807a68 | 16×16 |
| marble_cafe | #e6ebe6 #dce3de #d2dad4 #eef2ee | #9ab0a6 #a8bcb2 #b6c8be #c6d6ce | 16×16 |
| moss_ground | #4a7a58 #447250 #3e6a4a #508260 | #2a4a38 #32583e #3c6a4a #468058 | 16×16 |
| bull_holo (glow) | #4a6a74 #436470 #3c5c68 #52727e | #1c3640 #244652 #2a8a9a #38e8ff | 8×8 |

Flat paints (2–3 tone dither, no tiles): red #b8503c, blue #3a62b8, green #3f8a5a, yellow #d8a640,
white #d0d6e2, orange #d8742c, rubber #22252e, iron (Art Nouveau) #26403a, brass #c8a040, teal paint #2f8a8a.
Neon colours: cyan #38e8ff, teal #2a8a9a, magenta, amber, purple, green, red (see Whisk textures `neon_*`).

## 4. Baked AO (Whisk does this for you)

- 3 levels only: none / mid / dark, as clean bands, never dirt or noise. Tints: mid **#d6d1ed**, dark **#a399cc** (multiplied).
- Thin rods (< 14 cm in two dimensions: rails, cables, poles) do **not** cast AO.
- Pieces standing on the ground get a regular contact band at the foot of their walls.
- Face shading is baked too: tops bright, fronts medium, backs darker (light direction ≈ (0.4, 0.9, 0.5)).
- Whisk bake settings: AO on, strength 1.0, reach 0.8 m, ground band on, face shade on, 16 px/m.

## 5. Geometry habits

- Keep it low-poly: boxes, 8-sided cylinders and domes, prisms, wedges, flat decal panels 1–2 cm in front of walls.
- Building recipe (4 × 4 m floor, 3 m high): body box (plaster/brick/steel/sci-fi panels) + plinth band at the
  bottom + cornice at the top (pale stone, overhang 10–20 cm) + pilasters at the corners + 2 windows per side
  with sills + optional balcony, awning, AC unit, sign, neon strip.
- Sci-fi recipe: white `scifi_wall` or `steel` body, horizontal glowing window bands, dark steel trims, dish/spire/dome roofs.
- Ruins come in 3 skins with the same geometry: mossy (no suffix), `_gray`, `_brick`. Broken buildings are hollow so the camera can see inside, and the camera-facing sides are kept low.
- **No z-fighting:** never put two faces in the same plane facing the same way. Raise covering faces by 1 cm and delete hidden undersides.
- Name pieces by type: `ground_*`, `stairs_*`, `ramp_*`, `quay_*`, `pier_*`, `bld_ground_*`, `bld_floor_*`, `roof_*`,
  `scifi_*`, `ind_*`, `ruin_*`, `railing_*`, `prop_*`, `sign_*`, `boat_*`, `billboard_*`.

## 6. Three ways to build new pieces

### A. Whisk + Claude Code (MCP), the easiest
Whisk's "Claude Code" button gives the `claude mcp add …` command. The tools include `whisk_status`, `list_prefabs`,
`list_textures`, `new_piece {name, from_prefab}`, `add_prefab {prefab, pos, rot_y}`,
`add_part {shape, params, pos, rot, texture, top_texture, main_body}`, `update_parts`, `make_variants`,
`create_texture {generator: {size, bw, bh, stagger, round, seed, fills[4], gaps[4]}}` (same palette format as above),
`screenshot {view: iso, baked: true}`, `export_as {path, format, scope}`, `save_wsk {path}`.
Always take a baked iso screenshot of each piece and fix problems before saying it is done.

Whisk prefab ids: bodies `body_plaster body_brick body_modern body_scifi body_chamfer`; windows `win_arch win_arch_lit
win_pointed win_tall win_modern win_modern_lit win_small win_scifi win_band`; trims `sill_stone sill_metal cornice_4
plinth_4 string_course pilaster parapet_4 pinnacle`; doors `door_wood door_arch door_shutter door_scifi shopfront`;
extras `balcony balcony_small awning_red awning_yellow awning_blue sign_board ac_wall pipe_vertical neon_strip chimney
roof_tank`; roofs `roof_hip roof_gable roof_flat dome`; grid `tile_ground tile_stairs tile_ramp tile_wood rail_metal
rail_neon rail_stone`; props `lamp crate barrel bollard bench`.

Whisk built-in texture ids (★ = glows), by category:
- Walls: wall_ott wall_teal wall_mod wall_mod2 scifi_wall trimband
- Stone: stone stone_l ruin ruin_gray ruin_stone rubble_gray quay_wall pier_stone marble_cafe
- Brick: wall_brick ruin_brick
- Ground: plaza pave concrete asphalt moss_ground stair_tread
- Roofs: shingle roof_deck dome_metal dome_scifi★
- Wood: wood dock_wood dock_wood_r
- Metal and paint: metal metal_d steel steel_dark tank_metal hull_white hull_light hull_blue hull_dark ctr_* (ribbed) plate_* paint_red paint_teal paint_blue rubber brass iron_art vend_* conveyor★ tread_tech
- Windows: win_ott win_ott_lit★ win_mod win_mod_c★ win_mod_w★ scifi_win scifi_win_c★ scifi_win_w★ shopfront★ curtain boat_win
- Neon: neon_cyan★ neon_blue★ neon_purple★ neon_magenta★ neon_red★ neon_amber★ neon_warm★ neon_green★ holo★ crystal★ plaza_glow★ bull_holo★
- Signs: sign_kadikoy★ sign_iskele★ sign_cay★ sign_cafe★ sign_metro★ sign_moda★ sign_pazari★ sign_tekno★ sign_kebab★ sign_cyber★ sign_siber★ sign_raili★ sign_depo★ sign_vert★ bill_a★ bill_b★ art_slot★ graf_a graf_b clock_face
- Details: door door_roll ac_vent fan awn_red awn_blue awn_yel hazard road_* helipad screen★ warn_sign breakers★
- Nature and water: foliage pine water water_b water_deep

### B. Write a Whisk collection file directly (import with File > Open, as .json or .wsk)
```json
{ "name": "kadikoy_more", "version": 1, "textures": [],
  "bake": { "ao": true, "strength": 1, "radius": 0.8, "ground": true, "shade": true, "density": 16, "tintMid": "#d6d1ed", "tintDark": "#a399cc" },
  "export": { "unlit": true, "collision": true },
  "pieces": [ { "id": "p1", "name": "bld_floor_example", "groups": {}, "parts": [
    { "id": "a1", "name": "body", "shape": "box", "p": { "w": 4, "h": 3, "d": 4, "bevel": 0, "top": 0 },
      "pos": [1, 0, 1], "rot": [0, 0, 0], "mat": { "tex": "wall_ott", "h": 0, "s": 0, "v": 0, "map": "auto" }, "cap": "roof_deck", "tags": ["body"] },
    { "id": "a2", "name": "window", "shape": "panel", "p": { "w": 1, "h": 1.6, "arch": 1 },
      "pos": [0, 0.8, 3.02], "rot": [0, 0, 0], "mat": { "tex": "win_ott", "h": 0, "s": 0, "v": 0, "map": "fit" }, "cap": null }
  ] } ] }
```
- Shapes and params: `box {w,h,d,bevel,top}`, `cyl {sides,r,rTop,h}`, `wedge {w,h,d}` (rises toward +X), `stairs {w,h,d,steps}`,
  `roofHip {w,h,d,ridge,over}`, `roofGable {w,h,d,over}`, `arch {w,h,d,pointed}`, `dome {r,sides,rings,squash}`, `panel {w,h,arch 0|1|2}` (faces +Z),
  `poly {faces:[{v:[[x,y,z]…], r:"side|top|bottom|front", m:"fit"|null}]}` for any custom solid (counter-clockwise seen from outside).
- `pos` is the **bottom centre** of the shape, in metres. `rot` is in degrees (order Y, X, Z). `cap` = texture for top faces.
  `mat.h/s/v` = hue −180…180, saturation and brightness −100…100. A 4 × 4 module centred on its footprint has its body at pos [1, 0, 1] relative to the anchor cell.
- A `.wsk` is the same collection, gzipped, inside `{ "format": "whisk", "version": 1, "collection": {…} }`. A plain .json works too.

### C. The Python kit generator (for pieces that need custom textures)
The original kit code (`generate_kit_v2.py`, `generate_scifi_kit.py`; see HANDOFF.md in the kit zip) builds pieces with
`Piece.box / prism / frustum / ngon / dome / panel / beam`, registers textures with `tiles(fills, gaps, bw, bh)`, bakes the
atlas + AO and writes one .glb per piece. Use it when new pieces need new texture generators. Run `audit_faces.py`
(0 z-fighting pairs) and `verify_kit.py` (old pieces unchanged) after adding pieces. To bring the result into Whisk, export
the pieces with `export_to_whisk.py` (editable polygons) or import the .glb files.

## 7. Checklist before handing pieces over

- [ ] Origin, footprint and height follow section 2 (cell edges, 3 m floors, ground at y = 0, front toward +Z).
- [ ] Every tiled texture is flat rounded tiles with camo gutters; no bricks on metal or vehicles; no reflection streaks.
- [ ] Texture scale is 16 px/m everywhere (no stretched tiles); decals fit their face.
- [ ] AO is 3 clean bands; rods cast no AO; no noise.
- [ ] No coplanar overlapping faces (z-fighting).
- [ ] Neon parts glow (emissive) and signs use pixel text.
- [ ] The names follow the prefixes in section 5; rotated wooden decks have `_r` twins.
- [ ] You looked at a baked iso screenshot or contact sheet of every new piece.
