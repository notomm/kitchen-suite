// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Sets Colander.exe's icon and version info, so Windows shows "Colander" (search, taskbar, Task Manager) with a sharp icon.
//   node tools/winexe.mjs Colander.exe icon.ico 0.1.0-beta     (needs the "resedit" and "pe-library" npm packages, see tools/package.json)
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const ResEdit = await import(require.resolve('resedit'));
const PELibrary = await import(require.resolve('pe-library'));
const [exe, icoPath, ver = '0.1.0'] = process.argv.slice(2);
const exeData = PELibrary.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
const res = PELibrary.NtExecutableResource.from(exeData);
// icon: replace Electron's main group icon with all ten sizes of Colander's (each rendered from the SVG)
const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const gid = groups.length ? groups[0].id : 1, glang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, glang, ico.icons.map(i => i.data));
// version info: FileDescription is the name Windows shows for the program
const nums = (ver.match(/\d+/g) || ['0']).map(Number).concat([0, 0, 0, 0]).slice(0, 4);
const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries); const vi = vis[0] || ResEdit.Resource.VersionInfo.createEmpty();
vi.setFileVersion(...nums, 1033); vi.setProductVersion(...nums, 1033);
vi.setStringValues({ lang: 1033, codepage: 1200 }, { FileDescription: 'Colander', ProductName: 'Colander', CompanyName: 'Kitchen Suite', InternalName: 'Colander', OriginalFilename: 'Colander.exe',
  LegalCopyright: '© Tommaso Monaco', FileVersion: ver, ProductVersion: ver });
for (const k of ['Comments', 'SquirrelAwareVersion']) try { vi.removeStringValue({ lang: 1033, codepage: 1200 }, k); } catch { }
vi.outputToResourceEntries(res.entries);
res.outputResource(exeData);
fs.writeFileSync(exe, Buffer.from(exeData.generate()));
console.log('Colander.exe: icon', ico.icons.length, 'sizes, version', ver);
