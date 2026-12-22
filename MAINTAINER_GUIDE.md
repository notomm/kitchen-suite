# Maintainer guide

This is your day-to-day handbook: how to work in **GitHub Desktop** without the terminal, and the exact clicks to
publish a **beta**, an **rc** and a **stable** release. For *why* things work this way, read the separate
`LOCAL_BEGINNERS_MANUAL.md` on your computer.

---

## 0. One-time setup

### 0.1 Put the repository on GitHub (first time only)

1. Install **GitHub Desktop** (https://desktop.github.com) and sign in with your `notomm` account
   (*File ▸ Options ▸ Accounts*).
2. Unzip `kitchen-suite repository.zip` from your Kitchen Suite folder (right-click ▸ *Extract All…*). You get a
   folder called `kitchen-suite`.
   - **Tip:** move that folder **out of OneDrive** first, for example to `C:\dev\kitchen-suite`. OneDrive syncing a
     Git repository can cause "file in use" errors and conflicting copies. GitHub is already your backup.
3. In GitHub Desktop: *File ▸ Add local repository…* ▸ choose the `kitchen-suite` folder ▸ *Add repository*.
   You will see the branch **main** with one commit, "Kitchen Suite monorepo: initial import".
4. Click **Publish repository** (top bar).
   - Name: `kitchen-suite`. Owner/organization: `notomm`.
   - **Keep this code private**: untick for a public, open-source project (you can change it later in the repo's
     *Settings ▸ General ▸ Danger Zone ▸ Change visibility*).
   - Click *Publish repository*. The upload takes a few minutes (about 100 MB).
5. Open the repository on github.com (*Repository ▸ View on GitHub*) ▸ **Actions** tab: the first **Checks (tests and builds)** run starts
   by itself. It takes about 20–40 minutes the first time.

### 0.2 Recommended GitHub settings (on github.com ▸ your repo ▸ Settings)

- *General ▸ Features*: tick **Discussions** (the issue templates link to it for questions).
- *Branches ▸ Add branch ruleset* (or "branch protection rule") for `main`:
  - Require a pull request before merging — **only if** other people have write access. If you work alone, leave it
    off so you can commit straight to `main` from GitHub Desktop.
  - Require status checks to pass: choose the **Test · …** checks from CI.
  - If you protect `main`, the release workflow can't push the updated `suite-manifest.json` back; it will still
    upload it to the run as an artifact, and you can commit it yourself.
- *Actions ▸ General*: "Allow all actions". The workflows ask for the permissions they need themselves.

---

## 1. Your everyday loop in GitHub Desktop

```
 Fetch/Pull  →  edit files  →  Commit  →  Push  →  check Actions tab
```

1. **Get the latest**: click **Fetch origin**; if it turns into **Pull origin**, click it.
2. **Check the branch** (top bar, *Current branch*): `main` for new work, `release/1.x` for a fix to a stable version.
3. **Edit** with your usual editor (*Repository ▸ Open in Visual Studio Code*, or any editor).
   Run a program from source to try it: *Repository ▸ Open in Command Prompt*, then `npm run start:pan` (first time: `npm install`).
4. **Commit**: GitHub Desktop lists the changed files on the left. Untick anything you don't want. Write a short summary
   ("Pan: fix crash when exporting an empty kit") and click **Commit to main**.
5. Add a line under **Unreleased** in `CHANGELOG.md` for anything users will notice (you can do it in the same commit).
6. **Push**: click **Push origin**.
7. Look at **Actions** on github.com: a green tick on your commit means every app built and passed the checks on
   Windows, macOS and Linux. A red cross: click it to see which step failed (or ask Claude to read the log).

### Working on something bigger: a feature branch

1. *Branch ▸ New branch…* ▸ name it `feature/whisk-snap-grid` ▸ based on `main` ▸ *Create branch*.
2. Commit as usual; click **Publish branch**.
3. Click **Create Pull Request** (or *Branch ▸ Create pull request*). On github.com, CI runs on the PR.
4. When it's green, click **Merge pull request** on github.com, then in GitHub Desktop switch back to `main` and **Pull**.

### Reviewing someone else's pull request

On github.com ▸ *Pull requests* ▸ open it ▸ *Files changed* to read it ▸ wait for green CI ▸ *Review changes* ▸ approve
or ask for changes ▸ *Merge*. To try it on your computer first: in GitHub Desktop, *Current branch ▸ Pull requests* tab ▸ pick it.

---

## 2. Making releases

A release is made by **pushing a tag**. A tag is a name stuck on one commit. GitHub Actions sees the tag, builds
every program for Windows, macOS and Linux, and publishes them on the Releases page. You never build installers by hand.

| You want | Tag name | Becomes on GitHub |
|---|---|---|
| a beta (feature freeze) | `v1.0.0-beta.1`, then `v1.0.0-beta.2`… | **Pre-release** |
| a release candidate | `v1.0.0-rc.1`, then `v1.0.0-rc.2`… | **Pre-release** |
| a stable release | `v1.0.0` | **Latest release** |
| a fix to a stable release | `v1.0.1` (from `release/1.x`) | **Latest release** |

> **One version for everything.** The suite and all five programs share one number, kept in `version.json`.
> Before tagging, set it with **one command** (in a terminal, in the repository folder):
>
> ```
> npm run bump -- 1.0.0-beta.2
> ```
>
> It changes every `package.json`, every place a program or manual shows its version, and `suite-manifest.json`.
> Commit that ("Version 1.0.0-beta.2"), push, then tag **that** commit `v1.0.0-beta.2`. The release workflow refuses a
> tag that doesn't match `version.json`, and CI fails if any file disagrees (`npm run version:check` shows which).

### 2.0 The release bot (the easy way)

You don't have to decide when to release or type any command: **the release bot** does the deciding and the preparing,
and you only say yes or no.

**Every Monday morning** (or whenever you run it: Actions ▸ *Release bot* ▸ *Run workflow*) it looks at the project and
follows the rules of "Dev, beta, RC or stable?":

| It sees | It proposes |
|---|---|
| new commits since the last beta | the next beta |
| a beta out 14 days, no open issue labelled `critical` or `regression` | the first release candidate |
| new commits since the last RC | the next RC |
| an RC out 7 days, unchanged, no `critical` / `regression` issue | the stable release |
| after a stable release: new commits, the changelog has only fixes | a patch (1.0.1), straight to stable |
| after a stable release: the changelog has **Added** entries (or **Removed** / breaking ones) | the first beta of the next minor (or major) version |

It never proposes anything while the checks on `main` are red, or while the last version hasn't been published.

**When a version is due,** it opens a pull request called **"Release X"**, assigned to you. It holds the version bump
and a short summary of the new features and bug fixes, written by AI from `CHANGELOG.md` and the commits. The AI is
GitHub Models, free inside GitHub Actions, so no API key is needed; if it's unavailable, the summary is the changelog's own
lines. The full lists are underneath.

- **Merge** it (from your phone too): the bot tags the merged commit and starts the release. That's all.
- **Close** it: nothing happens. It asks again next week if the version is still due.

While a "Release" pull request is open, the bot doesn't open another one.

**Labels.** The bot creates the labels `critical` and `regression`. Put them on issues that should stop a release (crashes,
lost work, broken exports, things that used to work). Remove the label when it's fixed.

**One-time setup** (on github.com ▸ Settings):
1. *Actions ▸ General ▸ Workflow permissions*: tick **Allow GitHub Actions to create and approve pull requests**, then Save.
   Without it the bot can't open its pull request (its run says so).
2. If you add a tag rule in *Rules ▸ Rulesets* that restricts who can create `v*` tags, GitHub Actions must be allowed to
   create them too, or the bot's tag step fails and you tag by hand (2.2). The simplest is not to restrict tag creation.
3. GitHub pauses scheduled workflows in repositories with no activity for 60 days. If that happens, Actions shows a
   button to turn the release bot back on.

The rules (the 14 and 7 days, the labels) are at the top of `tools/release/release-bot.mjs`. Everything below in this
chapter is the manual way, which still works and is what the bot does for you.

### 2.1 Before any release (checklist)

1. You're on the right branch (`main` for beta/rc/new stable; `release/X.x` for a patch), and you've **pulled**.
2. The last commit has a **green** CI tick.
3. `npm run bump -- <new version>` was run and committed (`npm run version:check` says "Every app says …").
4. `CHANGELOG.md` → **Unreleased** lists what's new.
5. If the interface changed: screenshots retaken and PDFs printed again (`docs/manuals/README.md`, `npm run docs:pdf`).

### 2.2 Cut a beta (start the feature freeze)

1. In GitHub Desktop, open the **History** tab.
2. Right-click the newest commit ▸ **Create Tag…** ▸ type `v1.0.0-beta.1` ▸ *Create tag*.
3. Click **Push origin** (it pushes the tag; if the button says "Fetch origin", click *Repository ▸ Push*).
4. On github.com ▸ **Actions**: the **Release** workflow runs (≈30–60 minutes). When it's green, **Releases** shows
   "Kitchen Suite 1.0.0-beta.1" marked **Pre-release**, with every program for every OS, release notes and `SHA256SUMS.txt`.
5. A minute later the workflow also commits an updated [`docs/DOWNLOAD.md`](docs/DOWNLOAD.md) to `main`: the page the read-me's
   big **Download** buttons open, with a direct link to every program for every OS. Until the first tag it says the first beta
   is on its way. Pull before you work again.
6. Tell your beta testers. From now on, merge **only bug fixes** into `main` until the stable release.
   Each new round of fixes: tag `v1.0.0-beta.2`, `-beta.3` (run `npm run bump` first each time), …

### 2.3 Cut a release candidate

The read-me's Download buttons point to `docs/DOWNLOAD.md` on purpose while there are only pre-releases: GitHub's
"latest release" page skips pre-releases, so it would be empty. After the first release candidate you may point them back
to `https://github.com/notomm/kitchen-suite/releases/latest` (in `README.md` and in `docs/readmes/*`), or keep the page:
it always lists the newest build of every channel.

When the betas look good: same steps, tag `v1.0.0-rc.1` (after `npm run bump -- 1.0.0-rc.1`). From now on, accept **only regression fixes**
(things that worked before and broke). More fixes → `v1.0.0-rc.2`.

### 2.4 Cut the stable release

1. On the commit you are happy with (normally the last rc's commit, or one after it with only rc fixes):
   *History ▸ right-click ▸ Create Tag…* ▸ `v1.0.0` ▸ **Push origin** (after `npm run bump -- 1.0.0`).
2. The workflow publishes "Kitchen Suite 1.0.0" as the **Latest release** and then commits to `main`:
   - `CHANGELOG.md`: "Unreleased" becomes "1.0.0 – date" and a new empty "Unreleased" appears;
   - `suite-manifest.json`: the new versions, for the future launcher.
3. In GitHub Desktop, **Pull** to get those two updated files.
4. Create the maintenance branch: *Branch ▸ New branch…* ▸ `release/1.x` ▸ based on **the tag's commit**
   (select `main` if the tag is its newest commit) ▸ *Create branch* ▸ **Publish branch**. Switch back to `main`:
   it's open for new features again (the next **dev** phase).

### 2.5 Fix a bug in the stable version (patch release)

1. Switch to `release/1.x`, **Pull**, fix the bug, commit, push. CI runs on that branch too.
2. Tag the fix commit `v1.0.1` and push → new Latest release.
3. Bring the fix to `main` too: switch to `main`, then in the History of `release/1.x`… simplest is
   *Branch ▸ Merge into current branch…* ▸ choose `release/1.x` (or drag the fix commit from History onto `main`
   in the branch list = *cherry-pick*). Push.

### 2.6 If a release goes wrong

- **The workflow failed**: open the red run, fix the problem on the branch, commit, push. Then delete the bad tag and
  make it again: in GitHub Desktop *History ▸ right-click the tagged commit ▸ Delete Tag*, and on github.com
  *Code ▸ Tags ▸ the tag ▸ Delete* (or run the **Release (build and publish)** workflow by hand: *Actions ▸ Release (build and publish) ▸ Run workflow*, enter the tag).
- **A bad build got out**: publish a new number (`-beta.3`, `-rc.2`, or `v1.0.1`). Don't reuse a number people already downloaded.
- To hide a broken release: on github.com, *Releases ▸ Edit* ▸ tick "Set as a pre-release" or delete it.

---

### 2.7 Reading the Actions tab

| Workflow (left column) | When it runs | Red means |
|---|---|---|
| **Checks (tests and builds)** | every push to `main`, every pull request | something is broken: fix it before the next release |
| **Release (build and publish)** | a `v…` tag is pushed, or you run it by hand with a tag | that version was **not** published (users keep the previous one) |
| **Release bot (weekly check)** | Mondays, or by hand | the bot couldn't check (rare) |
| **Release bot (tag a merged release)** | you merge a "Release X" pull request | the tag wasn't made: tag by hand (2.2) |

A run's title says what it was for (*Release v1.0.0-beta.4 · from its tag*, *Checks · Fix …*). GitHub's free macOS
machines can wait in a queue for hours, so macOS never holds anything back: pushes are checked on Windows and Linux, and a
release is published with the Windows and Linux files first; the **Build … · macOS (added to the release afterwards)** jobs
add the Mac files to it when they get a machine. If one of them is red or cancelled, re-run just that job. Old runs can be deleted (*… ▸ Delete
workflow run*); deleting them changes nothing else.

## 3. Where things are

| I want to… | Look in |
|---|---|
| change a program | `apps/<program>/` |
| change something every program does (shortcuts, data folder, file types, save packages, logos) | `packages/suite-core/` |
| change the shared buttons, dialogs, Preferences layout, Bug Report or manual styles | `packages/suite-core/ui/` (served to every program as `/kitchen-ui/`) |
| change the version | `npm run bump -- <version>` (never by hand; the source is `version.json`) |
| change the Manager (install, channels, plug-ins, themes, recent projects, backup) | `apps/kitchen-suite-manager/` |
| change a logo / the Manager icon / the document icons | `docs/BRANDING.md` (`make-manager-icon.py`, `make-file-icons.py`) |
| change a theme preset (every program) | `packages/suite-core/ui/themes.mjs` |
| change how programs check for updates | `packages/suite-core/src/updates.js`, `docs/UPDATE_CONTRACT.md` |
| translate a language with Gemini or another chat AI | `node tools/i18n/kit.mjs export <locale>` ([docs/LOCALIZATION.md](docs/LOCALIZATION.md#translation-kits-translating-with-gemini-chatgpt-or-another-chat-ai)) |
| list an official plug-in | `plugins-registry.json` ([docs/PLUGINS.md](docs/PLUGINS.md)) |
| update a manual, its screenshots or PDF | [docs/manuals/README.md](docs/manuals/README.md) |
| answer a bug report | Issues ▸ label `bug`; someone who ticked "I'd like to fix it" gets it assigned (CONTRIBUTING › Claiming a bug) |
| change a program's installer contents (extra files, file types) | `apps/<program>/kitchen.app.json` |
| change how installers are made | `tools/packaging/package-app.mjs` |
| change CI / releases | `.github/workflows/ci.yml`, `release.yml` |
| change the launcher's list of programs | `suite-manifest.json` (normally updated by the release workflow) |
| add a new program | copy an `apps/<program>` folder's structure: shell + `suite.js` + `kitchen.app.json`, add it to `branding/`, add it to the two workflow matrices |

## 4. Things to know

- **Unsigned programs.** Windows SmartScreen and macOS Gatekeeper warn the first time (the release notes tell users what
  to click). Signing needs paid certificates (Windows code-signing cert; Apple Developer Program for notarization).
  When you have them, they're added as repository *Secrets* and the workflow is extended; ask Claude to do it.
- **Never commit** `.exe`, `.zip`, `dist/` or `node_modules/` (the `.gitignore` already prevents it) or any API key.
- **Large files**: GitHub refuses single files over 100 MB.
- The old Windows build scripts (`apps/*/tools/build_win.sh`) still work if you ever need the hand-made zip.
