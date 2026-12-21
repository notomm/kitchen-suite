// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Sets Pan.exe's icon and version info, so Windows shows "Pan" (search, taskbar, Task Manager) with a sharp icon.
//   node tools/winexe.mjs Pan.exe icon.ico 0.5.0-beta     (needs the "resedit" and "pe-library" npm packages)
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(process.env.NODE_PATH ? process.env.NODE_PATH + '/' : import.meta.url);
const ResEdit = await import(require.resolve('resedit'));
const PELibrary = await import(require.resolve('pe-library'));
const [exe, icoPath, ver = '0.5.0'] = process.argv.slice(2);
const exeData = PELibrary.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
const res = PELibrary.NtExecutableResource.from(exeData);
const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const gid = groups.length ? groups[0].id : 1, glang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, glang, ico.icons.map(i => i.data));
const nums = (ver.match(/\d+/g) || ['0']).map(Number).concat([0, 0, 0, 0]).slice(0, 4);
const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries); const vi = vis[0] || ResEdit.Resource.VersionInfo.createEmpty();
vi.setFileVersion(...nums, 1033); vi.setProductVersion(...nums, 1033);
vi.setStringValues({ lang: 1033, codepage: 1200 }, { FileDescription: 'Pan', ProductName: 'Pan', CompanyName: 'Kitchen Suite', InternalName: 'Pan', OriginalFilename: 'Pan.exe',
  LegalCopyright: '© Tommaso Monaco', FileVersion: ver, ProductVersion: ver });
for (const k of ['Comments', 'SquirrelAwareVersion']) try { vi.removeStringValue({ lang: 1033, codepage: 1200 }, k); } catch { }
vi.outputToResourceEntries(res.entries);
res.outputResource(exeData);
fs.writeFileSync(exe, Buffer.from(exeData.generate()));
console.log('Pan.exe: icon', ico.icons.length, 'sizes, version', ver);
