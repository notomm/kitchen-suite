// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Release naming rules shared by the release scripts (and mirrored in docs/UPDATE_CONTRACT.md).

/** 'stable' for vX.Y.Z, 'prerelease' for vX.Y.Z-beta.N / vX.Y.Z-rc.N, otherwise null. */
export function channelOf(tag) {
  if (/^v\d+\.\d+\.\d+$/.test(tag)) return 'stable';
  if (/^v\d+\.\d+\.\d+-(beta|rc)\.\d+$/.test(tag)) return 'prerelease';
  return null;
}
/** The file names a release attaches for one app, per platform. */
export function assetNames(name, version) {
  name = String(name).replace(/ /g, '-');   // release files have no spaces (GitHub would turn them into dots)
  return {
    'windows-x64': { portable: `${name}-${version}-windows-x64.zip`, installer: `${name}-${version}-windows-x64-setup.exe` },
    'macos-arm64': { portable: `${name}-${version}-macos-arm64.zip`, installer: `${name}-${version}-macos-arm64.dmg` },
    'linux-x64': { portable: `${name}-${version}-linux-x64.AppImage`, archive: `${name}-${version}-linux-x64.tar.gz`, installer: `${name}-${version}-linux-x64.deb` },
  };
}

