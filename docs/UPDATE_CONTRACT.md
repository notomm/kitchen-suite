# Update-check contract (for the future launcher, "the Kitchen")

This is how the launcher (Phase 2) finds out which version of each program to install or update to,
on which channel, and which file to download for the user's computer. Nothing here needs a server:
it uses only this repository's `suite-manifest.json` and its GitHub Releases.

## 1. Channels

| Channel | Who it is for | Offers tags like | GitHub shows it as |
|---|---|---|---|
| `stable` | everyone (default) | `v1.2.0` | **Latest release** |
| `rc` | people who help test a release before it ships | `v1.3.0-rc.2`, and stable ones | **Pre-release** |
| `beta` | testers who opt in | `v1.3.0-beta.1`, rc and stable ones | **Pre-release** |

A channel offers the **newest** release it accepts: `beta` gets betas, release candidates and stable releases; `rc` gets release
candidates and stable releases; `stable` only stable ones. A program starts on the channel of its own version (a beta build is on
`beta`); the Kitchen Suite Manager can change it for the whole suite or per program, in `<appData>/Kitchen/settings.json`:
`{ "updates": { "channel": "rc", "check": true }, "apps": { "pan": { "channel": "stable" } } }`. A program's own
`<Data>/updates.json` (`{ "skip": ["1.3.0-beta.1"] }`) remembers *Skip this version*.

## 1b. The in-program check (Godot style)

Every program checks by itself (`packages/suite-core/src/updates.js`, wired by `K.init` of the shared kit), so nobody has to use the
Manager: about 2.5 s after the window is up, one request to the Releases API (cached 6 h, 5 s time-out, silent when offline or when
the repository is private). When a newer version has a file for this computer, the start window shows *"Update to version X
available. Would you like to install it right now?"* with **Install now** (downloads from GitHub, then runs the Windows installer /
swaps the AppImage / opens the .dmg or .deb), **Later** and **Skip this version**. Development builds never check.

## 2. Where to look (in this order)

1. **`suite-manifest.json`** (fast, one small request, no GitHub API rate limit):
   `https://raw.githubusercontent.com/notomm/kitchen-suite/main/suite-manifest.json`
2. **GitHub Releases API** (fallback, or to list older versions):
   - stable: `GET https://api.github.com/repos/notomm/kitchen-suite/releases/latest`
   - beta: `GET https://api.github.com/repos/notomm/kitchen-suite/releases?per_page=10` → first item (pre-releases included, newest first)
   - Unauthenticated requests are limited to 60 per hour per IP: check at most once per start, and cache the answer for 6 hours.

The release workflow updates the manifest on `main` after every release, so (1) and (2) agree.

## 3. `suite-manifest.json` (format `kitchen-suite-manifest`, version 1)

Schema: [`docs/schemas/suite-manifest.schema.json`](schemas/suite-manifest.schema.json).

```json
{
  "format": "kitchen-suite-manifest", "version": 1,
  "suite": { "name": "Kitchen Suite", "repository": "notomm/kitchen-suite",
             "latest_stable_version": "1.2.0", "latest_prerelease_version": "1.3.0-beta.1", "...": "..." },
  "apps": [{
    "id": "pan", "name": "Pan", "description": "…", "accent": "#5ebf56",
    "latest_stable_version": "0.7.0", "latest_prerelease_version": "0.8.0-beta",
    "platforms": ["windows-x64", "macos-arm64", "linux-x64"],
    "file_types": [".pan", ".uitheme"],
    "releases": {
      "stable":     { "version": "0.7.0", "tag": "v1.2.0", "url": "…", "published": "…", "assets": { "windows-x64": { "installer": "Pan-0.7.0-windows-x64-setup.exe", "portable": "Pan-0.7.0-windows-x64.zip" }, "…": {} } },
      "prerelease": { "version": "0.8.0-beta", "tag": "v1.3.0-beta.1", "…": "…" }
    }
  }]
}
```

- `latest_*_version` is the **app's own version** (Pan has its own numbers); `releases.*.tag` is the **suite release** that contains it.
- `null` means "never released on that channel yet".
- Readers must refuse `format` values they do not know and `version` numbers higher than they understand (suite rule §6).

## 4. Choosing the file to download

1. Work out the platform key: `windows-x64`, `macos-arm64` (or `macos-x64`), `linux-x64`.
2. Take `apps[i].releases[channel].assets[platformKey]`:
   - Windows: `installer` (`…-setup.exe`, per user, no admin) for a fresh install; `portable` (`.zip`) for the classic folder layout.
   - macOS: `portable` (`.zip` holding the `.app`) is the easiest to install silently; `installer` (`.dmg`) is for people.
   - Linux: `portable` (`.AppImage`); `installer` (`.deb`) only if the user prefers system packages.
3. Download from `https://github.com/notomm/kitchen-suite/releases/download/<tag>/<asset name>`.
4. Check it against `SHA256SUMS.txt` from the same release before installing.

**Asset names** are always `<Name>-<appVersion>-<os>-<arch>.<ext>` (Windows installer: `…-windows-x64-setup.exe`).
`<arch>` may appear as `x64`, `x86_64` or `amd64` on Linux depending on the format; match with `/(x64|x86_64|amd64)/`.

## 5. Comparing versions

Compare numerically, never as text (`0.10` is newer than `0.9`), using semantic-versioning rules:
`1.3.0-beta.1 < 1.3.0-rc.1 < 1.3.0`. Pre-release labels sort `alpha < beta < rc < (none)`.
The installed version is in `<appData>/Kitchen/apps/<id>.json` (`version`), which every program rewrites on each start
(see `packages/suite-core/src/hub.js`), or from `<program> --version`.

## 6. Installing an update

Every program keeps user data outside its install folder (`<appData>/<App>/<App>Data`), so an update can replace the
program folder (Windows portable / Linux AppImage / macOS `.app`) or run the new installer. Close the program first
(the registry entry's `exe` tells you what to look for), and start it again afterwards; it re-registers itself.

## 7. Pseudocode

```js
const man = await getJSON(MANIFEST_URL).catch(() => fromReleasesApi());
for (const app of man.apps) {
  const pick = channel === 'beta' ? newest(app.releases.prerelease, app.releases.stable) : app.releases.stable;
  if (!pick) continue;                                   // nothing on this channel yet
  const installed = readRegistry(app.id)?.version;      // <appData>/Kitchen/apps/<id>.json
  if (!installed || semverGreater(pick.version, installed)) offerUpdate(app, pick, pick.assets[platformKey()]);
}
```
