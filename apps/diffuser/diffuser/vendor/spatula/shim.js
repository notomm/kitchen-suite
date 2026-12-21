// Spatula's rig3d.js also holds editing tools (pose, retarget, floor lock) that name Spatula's document; Diffuser
// only uses applyRig and prepareImported, which never call these.
export const objectPath = (o) => o?.name || '';
export const parseTrack = () => null;
