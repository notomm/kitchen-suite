# Contributing to Kitchen Suite

Thank you for helping! This page explains how work flows from an idea to a release, and how to send a fix.
If anything is unclear, open an issue and ask: questions are welcome.

## How a release happens (the "Godot-style" cycle)

Kitchen Suite works in cycles, like the Godot engine. Each cycle ends with a stable version.

```
   dev  ──────────────►  beta  ──────────────►  rc  ──────────────►  stable
 (main is open)       (feature freeze)     (regressions only)      (v1.2.0)
 new features, PRs    test, fix bugs       only fixes for things    everyone
 merged into main     v1.2.0-beta.1, .2…   that broke: v1.2.0-rc.1  gets it
```

1. **Dev.** `main` is open. New features and fixes arrive as pull requests (PRs) into `main`.
2. **Beta (feature freeze).** The maintainer tags `vX.Y.0-beta.1`. From now on, **no new features** for this version:
   only bug fixes. Testers try the pre-release and report problems. More betas (`-beta.2`, …) follow as fixes land.
3. **RC (release candidate).** When the betas look good, `vX.Y.0-rc.1` is tagged. Only fixes for **regressions**
   (things that used to work and broke) are accepted now.
4. **Stable.** If no serious problem is found, `vX.Y.0` is tagged and becomes the **Latest release**.
   Big features wait for the next cycle.
5. **Maintenance.** Fixes for a stable version go into a `release/X.x` branch (for example `release/1.x`) and come out
   as `vX.Y.1`, `vX.Y.2`… Every fix there is also brought to `main`.

You can see where we are from the newest tag on the [Releases page](../../releases).

## Sending a fix or feature

1. **Talk first for big things.** Open a feature request (or comment on one) before writing a lot of code.
   Small fixes can go straight to a PR.
2. **Fork** the repository, and **make a branch** from `main` (or from `release/X.x` for a fix to a stable version).
   Name it after what it does: `fix/pan-export-crash`, `feature/whisk-snap-grid`.
3. **Make the change.** Keep it focused on one thing. Follow [the suite guide](docs/KITCHEN_SUITE_GUIDE.md):
   plain JavaScript modules, no build step, friendly wording, no browser behaviour, unsaved work never lost.
   - Behaviour that should be the same in every program goes in **`packages/suite-core`**, not copied into each app.
     Interface pieces shared by every program (top-right buttons, Bug Report, Preferences frame, Add-ons and Plug-ins
     panes, theme panel and manual window looks) are in **`packages/suite-core/ui`**.
   - Update the app's manual if users will notice the change (every tooltip's `data-doc` needs a manual section).
   - Add a line under **Unreleased** in [docs/CHANGELOG.md](docs/CHANGELOG.md).
4. **Check it** on your computer:
   ```bash
   npm install
   npm test                  # suite-core tests + code checks
   npm run start:<app>       # click through what you changed
   ```
5. **Open a pull request** into `main` (or the `release/X.x` branch). Fill in the template. CI builds and tests every
   app on Windows, macOS and Linux; a green tick is needed before merging.
6. A maintainer reviews it. Expect questions or small requests; that is normal.

### During beta and rc

PRs are welcome all the time, but in **beta** only fixes are merged into the release being prepared, and in **rc** only
regression fixes. Features opened during a freeze are reviewed and merged when the next dev cycle starts.

## Reporting a bug

The easiest way: press the **bug** button in the top-right corner of any Kitchen Suite program (next to the Claude and
Help buttons). Describe what happened and press **Open on GitHub**: your browser opens a new issue with the program,
version and operating system already filled in. Nothing is sent until you press *Submit* on GitHub.

You can also use **New issue → Bug report** here. Say which program, its version, your OS, what you did, what you
expected and what happened. Attach screenshots, the project file if you can share it, and for Colander the Run Bundle folder.

## Claiming a bug (offering to fix it)

Anyone can fix any open bug, including one they reported:

1. **Claim it.** Comment *"I'd like to fix this"* on the issue (or tick "I would like to fix it myself" in the bug form).
   A maintainer replies and assigns it to you, so two people don't do the same work. Issues labelled
   **good first issue** are a friendly place to start.
2. **Fork, branch and fix** as described in *Sending a fix or feature* below. Put `Fixes #123` in the pull request
   description so the issue closes when the fix is merged.
3. **No answer after two weeks?** If a claimed issue has no pull request or update for 14 days, someone else may claim it.
   Just say so in a comment.

**Every fix follows the release cycle.** A merged pull request is not a release: it ships in the next tag of the cycle.
A fix merged into `main` during **dev** or **beta** comes out in the next `-beta.N`; during **rc** only regression fixes are
taken, and everything else waits for the next cycle; a fix for the current stable version goes into `release/X.x` and
comes out as a patch release (`vX.Y.Z+1`) after it has been in a beta or rc of `main` too.

## How to Translate Kitchen Suite

Kitchen Suite speaks English, Italiano, Español, Deutsch, Français, Português (Brasil), 简体中文, 日本語, 한국어, العربية and Türkçe. Every language
other than English started as a **first draft made with AI**, so it is marked as a draft in the program and needs people who
speak it. Fixing even a few words helps. You don't need to know how to program.

**Where the words are.** Everything lives in [`packages/suite-core/i18n/`](packages/suite-core/i18n):

```
i18n/en/ui/common.json             English, the reference: strings every program shares
i18n/en/ui/<program>.json          English strings of one program (whisk, pan, spatula, diffuser, colander, kitchen-suite-manager)
i18n/<locale>/ui/*.json            the same files, translated ("key": "text")
i18n/<locale>/manuals/<program>.html   translated manual chapters: <section data-chapter="id"> … </section>
i18n/<locale>/manifest.json        written by the build tool: don't edit it by hand, except "reviewers"
```

**Fix a translation.**

1. Open the file on GitHub (for example `packages/suite-core/i18n/it/ui/pan.json`), press the pencil, change the text after the
   colon, and propose the change. That's all: GitHub makes the pull request for you.
2. Keep everything in `{curly braces}` exactly as it is (`{name}`, `{n}`, `{version}`…): the program puts a value there. You can
   move it inside the sentence. Keep HTML tags like `<b>` and `</b>` too.
3. Keys you don't know how to translate can stay in English for now: the program shows English for anything missing.
4. If you checked a whole file, add your name or GitHub handle to `"reviewers"` in that language's `manifest.json`. When a
   language has been reviewed, a maintainer marks it as no longer a draft.

**Translate the manuals.** Each program's manual is English HTML in `apps/<program>/…/docs`. Copy one chapter (from its
`<h2 id="…">` to the next `<h2>`, or a whole `<section id="…">`) into `i18n/<locale>/manuals/<program>.html`, wrap it in
`<section data-chapter="the-id">…</section>` and translate the text. Keep the HTML, the ids, the links and the pictures. Chapters
you haven't translated stay in English, so a manual is never half empty. Today every language has the first chapters of each
manual and the whole Manager manual.

**Fill in a whole language with an AI (Gemini, ChatGPT…).** Many interface texts and manual chapters are still English in every
language. Run `node tools/i18n/kit.mjs export <locale>` (for example `it`): it makes `translation-kits/<locale>/` with the missing
texts cut into small files, a `PROMPT.md` with the rules to paste into the AI first, and a `START-HERE.md` with the steps. Paste
the prompt, then one file at a time, and save each answer with the same name in `done/`. Then
`node tools/i18n/kit.mjs import translation-kits/<locale>` checks every text and merges the good ones. Please have someone who
speaks the language look at the result before you open the pull request, and say in it that it was made with an AI.
Details: [docs/LOCALIZATION.md › Translation kits](docs/LOCALIZATION.md#translation-kits-translating-with-gemini-chatgpt-or-another-chat-ai).

**Add a new language.** Open an issue first so we can add it to `i18n/locales.json` (code, English name, name in the language
itself, and `"dir": "rtl"` for right-to-left scripts). Then copy `i18n/en/ui/` to `i18n/<locale>/ui/` and translate.

**Check your work** (optional, the CI does it too): `node tools/i18n/build.mjs --check` tells you about missing placeholders,
changed tags and keys that don't exist in English. `node tools/i18n/build.mjs --pack` builds the `kitchen-lang-<locale>.zip`
files in `dist/languages/`, which you can install from a program's *Preferences ▸ Language ▸ Install from file…*.
More details: [docs/LOCALIZATION.md](docs/LOCALIZATION.md).

## What we can't accept

- Code you don't have the right to share, or that adds a franchise's names or assets (suite rule: no references to any franchise).
- Telemetry or anything that sends user data without the user asking.
- Large binary files without a reason (programs belong in Releases, not in Git).

## License of contributions

Kitchen Suite is free software under the **GNU General Public License v3.0 or later** ([LICENSE](LICENSE)). By sending a
contribution you agree that it is published under that license (and under the [plug-in exception](docs/PLUGIN-EXCEPTION.md)),
and you confirm that you wrote it or have the right to submit it. Please add a `Signed-off-by: Your Name <email>` line
to your commits (`git commit -s`), the [Developer Certificate of Origin](https://developercertificate.org/).

- New source files start with the two-line header
  `SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors` /
  `SPDX-License-Identifier: GPL-3.0-or-later` (as a comment in that language).
- Third-party code, fonts, icons or media must be under a GPL-3.0-compatible license (MIT, BSD, ISC, Apache-2.0, LGPL,
  GPL-3.0, CC0, CC-BY 4.0 for media, SIL OFL for fonts). Add them to the program's third-party list. See
  [docs/LICENSING.md](docs/LICENSING.md) for the current list and what is not accepted.

## Plug-ins and the Kitchen Suite name

- **Plug-ins** are separate works: thanks to the [plug-in exception](docs/PLUGIN-EXCEPTION.md) you may license yours as you
  like, as long as it uses only the documented plug-in interface. Official plug-ins must be open source.
- **Names and logos** are not covered by the GPL: a modified version must use another name and other icons. See
  [TRADEMARKS.md](docs/TRADEMARKS.md).
