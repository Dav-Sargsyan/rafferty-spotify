# Development

[Русский](development.ru.md)

## Your own plugin

A plugin is a regular `.js` file. Install it from the Plugins page of the Rafferty menu, by link or from a file.

```js
Rafferty.plugins.define({
  id: "hello",
  name: "Hello",
  description: "Shows the song title when it changes",
  settings: [{ key: "loud", type: "toggle", label: "In capital letters", default: false }],
  start(ctx) {
    ctx.on(Rafferty.player, "songchange", (s) => {
      ctx.toast(ctx.get("loud") ? s.item.name.toUpperCase() : s.item.name);
    });
  },
});
```

Everything connected through `ctx` is cleaned up when the plugin is turned off:

| | |
|:--|:--|
| `ctx.get(key)`, `ctx.set(key, value)` | plugin settings |
| `ctx.css(text)` | styles |
| `ctx.watch(selector, fn)` | call `fn` when an element appears on the page |
| `ctx.on(emitter, event, fn)`, `ctx.listen(target, event, fn)` | Rafferty and browser events |
| `ctx.hotkey("ctrl+shift+x", fn, "Title")` | a keyboard shortcut the user can change |
| `ctx.toast(text)` | a notification |
| `ctx.onStop(fn)` | what to do when the plugin is turned off |

Player: `Rafferty.player` has `state`, `item()`, `position()`, `toggle()`, `next()`, `seek(ms)`. Spotify services: `Rafferty.svc("PlayerAPI")`. Internal modules: `Rafferty.modules.findByProps(...)`.

A plugin gets full access to your Spotify. Only install the ones you trust.

Avoid `:has()` on `html`, `body` and other large containers in your styles: it makes Chrome recalculate the whole page after every small change.

## How it works

| Part | File |
|:--|:--|
| Install and update | `tools/rafferty.ps1` adds one line to `index.html` inside `xpui.spa` and a `rafferty/` folder. Spotify's own code is not changed |
| Access to Spotify | `src/core/10-modules.js`, `src/core/30-platform.js` find modules and services at runtime |
| Plugins | `src/core/50-plugins.js`: an error in one plugin does not affect the others |
| Themes | `src/core/60-themes.js`, `src/styles/skin-*.css` |
| Languages | Texts in the source are in Russian, their English versions are in `src/i18n/en.json`. `tools/i18n.mjs` joins them during the build and stops it if a translation is missing |
| Sound | `tools/audio/RaffertyAudio.cs` captures only Spotify's sound (WASAPI process loopback), processes it and plays it through your speakers |
| Installer | `tools/setup/RaffertySetup.cs` |

While the boost or the equalizer is on, the audio module turns Spotify down almost to zero in the Windows mixer and plays the processed sound itself. When you turn them off, the mixer volume is restored.

## Build

You need Node.js, there are no dependencies.

```powershell
node build.mjs
```

```powershell
powershell -ExecutionPolicy Bypass -File tools/rafferty.ps1 install
```

`node build.mjs --release` puts the archive and `RaffertySetup.exe` into the `release/` folder.

## Command line

| Command | What it does |
|:--|:--|
| `rafferty-spotify status` | what is installed and running |
| `rafferty-spotify update` | update now |
| `rafferty-spotify install` | install into Spotify again |
| `rafferty-spotify uninstall` | remove it and restore Spotify |
| `rafferty-spotify autostart-off` | do not start the audio module with Windows |

Install with one command, without the `.exe`:

```powershell
irm https://raw.githubusercontent.com/Dav-Sargsyan/rafferty-spotify/main/install.ps1 | iex
```

Silent install: `RaffertySetup.exe /quiet`, removal: `RaffertySetup.exe /uninstall`. Logs are in `%LOCALAPPDATA%\rafferty-spotify`.
