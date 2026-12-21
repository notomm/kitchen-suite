// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Gives Diffuser.exe its own icon and version info (guide §4, "Version info in the exe"):
// FileDescription and ProductName "Diffuser", CompanyName "Kitchen Suite", the
// version, the 10-size icon, and no Electron SquirrelAwareVersion.
// Usage: node tools/winexe.mjs <Diffuser.exe> <icon.ico> <version like 0.1.0-beta>
import fs from 'node:fs';
import * as ResEdit from 'resedit';

const [exe, ico, version = '0.1.0-beta'] = process.argv.slice(2);
if (!exe || !ico) { console.error('usage: node winexe.mjs <exe> <ico> <version>'); process.exit(2); }
const nums = (version.match(/\d+/g) || []).slice(0, 3).map(Number); while (nums.length < 4) nums.push(0);

const exeObj = ResEdit.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exeObj);

// icon: replace Electron's icon group with ours (every size rendered from the SVG)
const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(ico));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const gid = groups.length ? groups[0].id : 1, glang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, glang, iconFile.icons.map((i) => i.data));

// version info
const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
const vi = vis[0] || ResEdit.Resource.VersionInfo.createEmpty();
const langs = vi.getAllLanguagesForStringValues();
const lang = langs.length ? langs[0] : { lang: 1033, codepage: 1200 };
vi.setFileVersion(nums[0], nums[1], nums[2], nums[3], lang.lang);
vi.setProductVersion(nums[0], nums[1], nums[2], nums[3], lang.lang);
vi.setStringValues(lang, {
  FileDescription: 'Diffuser', ProductName: 'Diffuser', CompanyName: 'Kitchen Suite',
  FileVersion: version, ProductVersion: version, InternalName: 'Diffuser', OriginalFilename: 'Diffuser.exe',
  LegalCopyright: `© ${new Date().getFullYear()} Tommaso Monaco`,
});
vi.removeStringValue(lang, 'SquirrelAwareVersion');
vi.outputToResourceEntries(res.entries);
res.outputResource(exeObj);
fs.writeFileSync(exe, Buffer.from(exeObj.generate()));
console.log(`winexe: ${exe} -> icon (${iconFile.icons.length} sizes) and version ${version}`);
