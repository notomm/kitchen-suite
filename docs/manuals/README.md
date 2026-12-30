# Manuals

Each program's manual lives next to its code, so a change and its documentation travel in the same pull request.
Inside a program, press **F1** (or the **?** button at the top right). On GitHub, open the PDF: GitHub shows it page by page.

| | Program | Read it on GitHub | Source of the manual (shown inside the app) |
|---|---|---|---|
| <img src="../../apps/whisk/app/docs/img/layout.jpg" width="220" alt="Whisk"> | **Whisk** | [Whisk Manual.pdf](../../apps/whisk/docs/Whisk%20Manual.pdf) | [`apps/whisk/app/docs/index.html`](../../apps/whisk/app/docs/index.html) |
| <img src="../../apps/pan/static/assets/docs/mixer.jpg" width="220" alt="Pan"> | **Pan** | [Pan Manual.pdf](../../apps/pan/docs/Pan%20Manual.pdf) | [`apps/pan/static/docs.html`](../../apps/pan/static/docs.html) |
| <img src="../../apps/spatula/spatula/docs/img/animation-ws.jpg" width="220" alt="Spatula"> | **Spatula** | [Spatula Manual.pdf](../../apps/spatula/docs/Spatula%20Manual.pdf) | [`apps/spatula/spatula/docs.html`](../../apps/spatula/spatula/docs.html), made by [`tools/make_docs.py`](../../apps/spatula/tools/make_docs.py) |
| <img src="../../apps/diffuser/diffuser/docs/img/layout.jpg" width="220" alt="Diffuser"> | **Diffuser** | [Diffuser Manual.pdf](../../apps/diffuser/docs/Diffuser%20Manual.pdf) | [`apps/diffuser/diffuser/docs/manual.html`](../../apps/diffuser/diffuser/docs/manual.html), made by [`tools/make_docs.py`](../../apps/diffuser/tools/make_docs.py) |
| <img src="../../apps/colander/colander/docs/img/main-build.jpg" width="220" alt="Colander"> | **Colander** | [Colander Manual.pdf](../../apps/colander/docs/Colander%20Manual.pdf) | [`apps/colander/colander/docs/manual.html`](../../apps/colander/colander/docs/manual.html), made by [`tools/make_docs.mjs`](../../apps/colander/tools/make_docs.mjs) |
| <img src="../../apps/ladle/ladle/docs/img/motion.jpg" width="220" alt="Ladle"> | **Ladle** (in development) | [Ladle Manual.pdf](../../apps/ladle/docs/Ladle%20Manual.pdf) | [`apps/ladle/ladle/docs/manual.html`](../../apps/ladle/ladle/docs/manual.html) |
| <img src="../../apps/kitchen-suite-manager/app/docs/img/apps.jpg" width="220" alt="Kitchen Suite Manager"> | **Kitchen Suite Manager** | [Kitchen Suite Manager Manual.pdf](../../apps/kitchen-suite-manager/docs/Kitchen%20Suite%20Manager%20Manual.pdf) | [`apps/kitchen-suite-manager/app/docs/index.html`](../../apps/kitchen-suite-manager/app/docs/index.html) |

The packaging script puts each PDF next to the program and in `resources/docs/`, where every app's **Open PDF** looks for it.

## Shared parts

Every program's manual has the same chapters for the parts the programs share (the Manager's has the ones it uses): **Report a bug** (the bug button), **Claude Code
(MCP)**, **Customize Theme**, **Preferences** with its **Add-ons** and **Plug-ins** tabs ([Add-ons and plug-ins](../PLUGINS.md)).
All six load `/kitchen-ui/kitchen-docs.css` from [`packages/suite-core/ui`](../../packages/suite-core/ui), which keeps
long lines, tables and pictures inside the manual window. A manual opened straight from disk (or on GitHub) simply skips it.

## Updating a manual

1. Edit the source above (for Spatula, Diffuser and Colander, edit the generator and run it: `python3 tools/make_docs.py`
   or `node tools/make_docs.mjs` inside the program's folder).
2. Retake the screenshots when the interface changed. Spatula, Diffuser and Colander have scripts; run them with the suite's
   own Electron, from the repository root:
   ```
   python3 tools/docs/run-shots.py apps/diffuser/tools/shots.py
   python3 tools/docs/run-shots.py apps/spatula/tools/shots.py
   python3 tools/docs/run-shots.py apps/colander/tools/docshots.py
   python3 tools/docs/run-shots.py apps/ladle/tools/docshots.py
   ```
   (Linux without a screen: put `xvfb-run -a -s "-screen 0 1440x900x24"` in front; needs `pip install playwright`.)
   Whisk and Pan pictures are taken by hand at 1440 × 860, keeping the file names.
3. Print the PDFs again: `npm run docs:pdf` (or `npm run docs:pdf -- pan whisk` for some of them).
