# Rafferty — план и состояние

Мод-лоадер для Spotify Desktop: то же, что Spicetify (плагины, темы, магазин), но легче, быстрее
и устойчивее к обновлениям. Описание для пользователя — в [README.md](README.md).

## Архитектура

| Часть | Файл | Суть |
|---|---|---|
| Установщик | `tools/rafferty.ps1` | правит `Apps/xpui.spa` на месте (.NET ZipArchive): одна строка в `index.html` + папка `rafferty/`; бэкап в `%LOCALAPPDATA%\rafferty-spotify\backup` |
| Модули | `src/core/10-modules.js` | заранее вставленный элемент в `self.rspackChunk` даёт `require` до запуска приложения; `findByProps`, `findIdByCode` |
| Platform | `src/core/30-platform.js` | проп `platform` в дереве React; сервисы через `getRegistry()._map` + `resolve()` |
| Плеер | `src/core/40-player.js` | `PlayerAPI.getEvents().addListener("update")`, позиция по `timestamp` |
| Плагины | `src/core/50-plugins.js` | `define/start/stop`, `early()` для CSS до загрузки, изоляция ошибок, параллельный запуск, пользовательские плагины |
| Темы | `src/core/60-themes.js` | переопределение переменных encore (`--background-base` и т.д.) |
| UI | `src/core/70-ui.js`, `75-hub.js`, `80-brand.js` | хаб (Маркет, Темы, Настройки, Состояние), логотип поверх верхней панели |
| Сборка | `build.mjs` | без зависимостей: всё в один `dist/rafferty.js`, CSS встраивается строками |

## Проверено на Spotify 1.3.12.2781 (2026-12-08)

| Что | Результат |
|---|---|
| Патч внутри `xpui.spa` | ✅ Spotify грузит `/rafferty/rafferty.js` из архива |
| Работа Rafferty при запуске | 5,6–6,8 мс (подключение к модулям ~1,1 мс) |
| Все плагины | ✅ работают |
| Тексты | ✅ LRCLIB synced (33 строки, активная строка совпала с позицией); при отсутствии — простой текст Spotify |
| Усилитель через EQ | ❌ удалён в 0.1.1: EQ применяется с задержкой в пару секунд, а 6 перекрывающихся фильтров при общем подъёме дают окрашенный, «баночный» звук с перегрузом. Rafferty при запуске возвращает EQ к состоянию до усиления |
| Sound Booster 0.2.0 | ✅ аудиомодуль (C#, WASAPI process loopback): вход после компенсации 0,110 → выход 0,220 при 200%; Windows убавляет Spotify за <50 мс, хлопка нет; громкость в микшере возвращается; запросы без Origin Spotify — 403; простой ~30 МБ, ~0% CPU |
| Реклама | ✅ отключены модули audio, inStream, leaderboard, videoTakeover |
| Тема | ✅ `--background-base` = цвет темы |
| Логотип | ✅ справа от кнопки «вперёд» (`top-bar-forward-button`) |

Факты о клиенте, на которые опирается код:
- Сборщик Rspack: `__webpack_modules__`, чанки через `self.rspackChunk`. CSP нет.
- EQ: 6 полос, `setFilterGain(key, dB)`, предел ±12 дБ (кодируется как dB/12·0x7fffffff). Для усиления громкости не годится.
- `PlaybackAPI.setVolume` выше 1.0 не поднимает. Звук играет нативный движок, Web Audio до него не достаёт (проверено: ни одного аудиоэлемента и AudioContext за 69 с игры). Поэтому усиление — отдельный процесс.
- Process loopback захватывает звук ПОСЛЕ громкости/mute сессии в микшере: при mute приходит тишина. Работает «убавить до 0,001 и умножить обратно».
- `--remote-debugging-port` Spotify игнорирует.
- Аккаунт: free (`ads: 1`). Статус не подменяется.

## Дальше

- [x] Автообновление (0.3.0): аудиомодуль следит за `xpui.spa` (FileSystemWatcher) и запускает `repair`, раз в 6 часов — `update` из GitHub. Проверено: патч вернулся за 16 с без закрытия Spotify; 0.3.0 → 0.3.1 из релиза, Spotify не закрывался.
- [x] Репозиторий: github.com/Dav-Sargsyan/rafferty-spotify (имя `rafferty` занято DPI-утилитой автора, папка `%LOCALAPPDATA%\rafferty` — тоже её). Тег `v*` собирает релиз на windows-latest.
- [ ] Каталог сообщества: `catalog.json` в репозитории.
- [ ] Слой совместимости `window.Spicetify` для старых расширений (по желанию).
