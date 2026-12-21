// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Sets Whisk.exe's icon (every size in icon.ico) and version info, so Windows shows "Whisk" in search, the taskbar,
// Task Manager and file properties (FileDescription / ProductName). Same tool as Pan's tools/winexe.mjs.
//   node tools/winexe.mjs Whisk.exe app/assets/icon.ico 0.1.0-beta     (needs the "resedit" + "pe-library" npm packages; NODE_PATH = their node_modules)
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(process.env.NODE_PATH ? process.env.NODE_PATH + '/' : import.meta.url);
const ResEdit = await import(require.resolve('resedit'));
const PELibrary = await import(require.resolve('pe-library'));
const [exe, icoPath, ver = '0.1.0'] = process.argv.slice(2);
const exeData = PELibrary.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
const res = PELibrary.NtExecutableResource.from(exeData);
// icon: replace the main group icon (Electron's is the first one) with all sizes of Whisk's
const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const gid = groups.length ? groups[0].id : 1, glang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, glang, ico.icons.map(i => i.data));
// version info: FileDescription is the name Windows shows for the program
const nums = (ver.match(/\d+/g) || ['0']).map(Number).concat([0, 0, 0, 0]).slice(0, 4);
const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries); const vi = vis[0] || ResEdit.Resource.VersionInfo.createEmpty();
vi.setFileVersion(...nums, 1033); vi.setProductVersion(...nums, 1033);
for (const l of vi.getAllLanguagesForStringValues()) if (l.lang !== 1033 || l.codepage !== 1200) for (const k of Object.keys(vi.getStringValues(l))) vi.removeStringValue(l, k);
vi.setStringValues({ lang: 1033, codepage: 1200 }, { FileDescription: 'Whisk', ProductName: 'Whisk', CompanyName: 'Kitchen Suite', InternalName: 'Whisk', OriginalFilename: 'Whisk.exe',
  LegalCopyright: '© Tommaso Monaco', FileVersion: ver, ProductVersion: ver });
for (const k of ['Comments', 'SquirrelAwareVersion']) try { vi.removeStringValue({ lang: 1033, codepage: 1200 }, k); } catch { }
vi.outputToResourceEntries(res.entries);
res.outputResource(exeData);
fs.writeFileSync(exe, Buffer.from(exeData.generate()));
console.log('Whisk.exe: icon', ico.icons.length, 'sizes (' + ico.icons.map(i => i.width || 256).join(' ') + '), version', ver);
