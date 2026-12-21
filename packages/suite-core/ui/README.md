# suite-core/ui: the shared interface kit

Every program serves this folder at **`/kitchen-ui/`** (Pan's Python engine gets its path in `PAN_KITCHEN_UI`)
and loads it after its own files:

```html
<link rel="stylesheet" href="/kitchen-ui/kitchen-ui.css">      <!-- in index.html, after the program's CSS -->
<link rel="stylesheet" href="/kitchen-ui/kitchen-docs.css">    <!-- in the manual's HTML -->
```
```js
const K = await import('/kitchen-ui/kitchen-ui.js');
await K.init({ id: 'pan', name: 'Pan', toast });
K.topbar({ claude: $('#mcpBtn'), help: $('#helpBtn') });   // Claude · Report a bug · Help
K.prefs(host, { tabs, tab, body, onTab });                   // the Preferences frame
K.addonsPane({ addons }); K.pluginsPane({ list, setEnabled, rerender });
```

| File | What |
|---|---|
| `kitchen-ui.js` | top-right cluster, Bug Report dialog, Preferences frame, Add-ons and Plug-ins panes, confirm dialog, theme/manual looks |
| `kitchen-ui.css` | the shared looks; uses only the theme colours every program defines, so `.uitheme` themes apply |
| `kitchen-docs.css` | layout safety rules for the manuals (no sideways scrolling or cut-off text) |
| `icons.js` | the Lucide icons the kit uses |

Rules: program-specific gizmos, viewports and keyboard shortcuts are never styled here.
