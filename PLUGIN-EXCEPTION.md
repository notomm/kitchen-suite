# Plug-in exception (additional permission under GNU GPL version 3, section 7)

Kitchen Suite is licensed under the GNU General Public License, version 3 or (at your option) any later version.
As an additional permission, under section 7 of that license:

> The copyright holders of Kitchen Suite give you permission to create, use and distribute **plug-ins** for Kitchen
> Suite programs under **terms of your choice**, including terms that are not compatible with the GPL, provided that
> the plug-in
>
> 1. talks to the program **only through the documented plug-in interface**: the objects a program passes to the
>    plug-in's entry function (`activate(api)`, `register(api)` or the like), the `window.kitchen` bridge, and the file
>    formats described in `docs/PLUGINS.md`; and
> 2. does **not include code copied from** Kitchen Suite (other than short examples from its documentation and the
>    example plug-ins, which you may copy into your plug-in freely).
>
> This permission does not apply to modified versions of the Kitchen Suite programs themselves, which stay under the
> GPL. If you modify Kitchen Suite, you may extend this permission to your version, or remove it.

Why: plug-ins run inside the program, so without this note it would be unclear whether a plug-in must itself be GPL.
With it, anyone can publish a plug-in under MIT, GPL, a commercial license or any other terms. Plug-ins listed as
**official** in `plugins-registry.json` must be open source (any OSI-approved license), see [docs/PLUGINS.md](docs/PLUGINS.md).

The names and logos are covered separately by [TRADEMARKS.md](TRADEMARKS.md).
