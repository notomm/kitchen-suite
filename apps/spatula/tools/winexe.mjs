// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Puts Spatula's icon and version info into the renamed Electron exe (resedit), and removes Electron's SquirrelAwareVersion.
// Usage: NM_DIR=<node_modules> node tools/winexe.mjs <Spatula.exe> <icon.ico> <version, e.g. 0.1.0>   (needs the resedit and pe-library npm packages)
import fs from 'fs'; import path from 'path'; import { pathToFileURL } from 'url';
const NM = process.env.NM_DIR || 'node_modules';
const ResEdit = await import(pathToFileURL(path.resolve(NM, 'resedit/dist/index.js'))); const PE = await import(pathToFileURL(path.resolve(NM, 'pe-library/dist/index.js')));
const [exePath, icoPath, ver] = process.argv.slice(2);
const exe = PE.NtExecutable.from(fs.readFileSync(exePath)); const res = PE.NtExecutableResource.from(exe);
const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries); const gid = groups.length ? groups[0].id : 1, lang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, lang, ico.icons.map(i => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0] || ResEdit.Resource.VersionInfo.createEmpty();
const [a, b, c] = ver.split('.').map(n => parseInt(n) || 0); vi.setFileVersion(a, b, c, 0, 1033); vi.setProductVersion(a, b, c, 0, 1033);
const langs = vi.getAllLanguagesForStringValues(); const L = langs.length ? langs : [{ lang: 1033, codepage: 1200 }];
for (const l of L) {
  vi.setStringValues(l, { FileDescription: 'Spatula', ProductName: 'Spatula', CompanyName: 'Kitchen Suite', LegalCopyright: '© Tommaso Monaco', OriginalFilename: 'Spatula.exe', InternalName: 'Spatula', FileVersion: ver + '-beta', ProductVersion: ver + '-beta' });
  vi.removeStringValue(l, 'SquirrelAwareVersion');
}
vi.outputToResourceEntries(res.entries); res.outputResource(exe); fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('exe patched:', exePath);
