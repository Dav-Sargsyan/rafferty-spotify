# Разработка

## Свой плагин

Плагин — обычный файл `.js`. Установить его можно в меню Rafferty на странице «Плагины»: по ссылке или из файла.

```js
Rafferty.plugins.define({
  id: "hello",
  name: "Привет",
  description: "Показывает название песни, когда она меняется",
  settings: [{ key: "loud", type: "toggle", label: "Большими буквами", default: false }],
  start(ctx) {
    ctx.on(Rafferty.player, "songchange", (s) => {
      ctx.toast(ctx.get("loud") ? s.item.name.toUpperCase() : s.item.name);
    });
  },
});
```

Всё, что подключено через `ctx`, само убирается при выключении плагина:

| | |
|:--|:--|
| `ctx.get(key)`, `ctx.set(key, value)` | настройки плагина |
| `ctx.css(text)` | стили |
| `ctx.watch(selector, fn)` | вызвать `fn`, когда элемент появился на странице |
| `ctx.on(emitter, event, fn)`, `ctx.listen(target, event, fn)` | события Rafferty и браузера |
| `ctx.hotkey("ctrl+shift+x", fn, "Название")` | сочетание клавиш, которое можно переназначить |
| `ctx.toast(text)` | уведомление |
| `ctx.onStop(fn)` | что сделать при выключении |

Плеер: `Rafferty.player` — `state`, `item()`, `position()`, `toggle()`, `next()`, `seek(ms)`. Сервисы Spotify: `Rafferty.svc("PlayerAPI")`. Внутренние модули: `Rafferty.modules.findByProps(...)`.

Плагин получает полный доступ к вашему Spotify. Ставьте только те, которым доверяете.

## Как это устроено

| Часть | Файл |
|:--|:--|
| Установка и обновление | `tools/rafferty.ps1` добавляет одну строку в `index.html` внутри `xpui.spa` и папку `rafferty/`. Код Spotify не меняется |
| Доступ к Spotify | `src/core/10-modules.js`, `src/core/30-platform.js` находят модули и сервисы во время работы |
| Плагины | `src/core/50-plugins.js`: ошибка одного плагина не задевает остальные |
| Темы | `src/core/60-themes.js`, `src/styles/skin-*.css` |
| Звук | `tools/audio/RaffertyAudio.cs` берёт звук только Spotify (WASAPI process loopback), обрабатывает и выводит на колонки |
| Установщик | `tools/setup/RaffertySetup.cs` |

Пока усиление или эквалайзер включены, звуковой модуль убавляет Spotify в микшере Windows почти до нуля и играет обработанный звук сам. При выключении громкость в микшере возвращается.

## Сборка

Нужен Node.js, зависимостей нет.

```powershell
node build.mjs
```

```powershell
powershell -ExecutionPolicy Bypass -File tools/rafferty.ps1 install
```

`node build.mjs --release` собирает в папку `release/` архив и `RaffertySetup.exe`.

## Командная строка

| Команда | Что делает |
|:--|:--|
| `rafferty-spotify status` | что установлено и работает |
| `rafferty-spotify update` | обновить сейчас |
| `rafferty-spotify install` | поставить в Spotify заново |
| `rafferty-spotify uninstall` | удалить и вернуть Spotify как было |
| `rafferty-spotify autostart-off` | не запускать звуковой модуль вместе с Windows |

Установка одной командой, без `.exe`:

```powershell
iwr -useb https://raw.githubusercontent.com/Dav-Sargsyan/rafferty-spotify/main/install.ps1 | iex
```

Тихая установка: `RaffertySetup.exe /quiet`, удаление: `RaffertySetup.exe /uninstall`. Журналы лежат в `%LOCALAPPDATA%\rafferty-spotify`.
