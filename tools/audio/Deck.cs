// Rafferty Audio: игровая панель. Клавиша открывает её поверх игры: что играет, поиск, очередь, плейлисты.
//
// Это обычное окно «поверх всех», в саму игру модуль не встраивается (за такое античиты банят).
// Поэтому игра должна идти в окне или без рамки: панель берёт фокус, работают мышь и клавиши, потом фокус
// возвращается игре. В настоящем полноэкранном режиме Windows поверх игры ничего не показывает,
// там панель не открываем: невидимая, она только отбирала бы клавиши.
//
// Данные присылает страница Spotify: при смене песни заранее, поэтому панель открывается уже заполненной.
// Обложки панель просит сама и только для строк на экране. Закрытая хранит по восемь штук на список.

using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

namespace RaffertyAudio
{
    static class Deck
    {
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] static extern bool ClipCursor(IntPtr rect);

        // Размеры при высоте экрана 1080
        const float W = 880, H = 540, M = 26, LX = 340, LY = 130, LW = 512, RH = 50;
        const int Seen = 7;
        static Func<bool> Ready = delegate { return Signals.Listening && Spotify.Root() != null; };
        static readonly Color Ink1 = Color.FromArgb(255, 244, 246, 250), Ink2 = Color.FromArgb(166, 244, 246, 250);

        sealed class Row { public string Key, Uri, Title, Sub; public Bitmap Pic; public bool Asked; }
        sealed class Page { public readonly List<Row> Rows = new List<Row>(); public string Head = "", Empty = ""; public bool Ready; }
        struct Zone { public RectangleF R; public string Id; }

        static volatile bool on, open;
        static uint mods = 1, vk = 88; static bool busy;
        static Layer win; static Layer.Canvas canvas; static Bitmap back, cover; static float k = 1;
        static System.Windows.Forms.Timer fade, tick, typing;
        static IntPtr before; static Point where; static float alpha; static int fadeAt;
        static readonly List<Zone> zones = new List<Zone>();
        // Списки не выбрасываем при закрытии: в следующий раз они видны сразу, а свежие приходят следом
        static readonly Dictionary<string, Page> pages = new Dictionary<string, Page>();
        static List<Row> rows { get { return Of(Here()).Rows; } }
        static Page Of(string v) { Page p; if (!pages.TryGetValue(v, out p)) pages[v] = p = new Page(); return p; }
        static string Here() { return query.Trim().Length > 1 ? "find" : view; }
        static string view = "next", query = "", note = "", hover = "", drag = "";
        static int ask, sel, top; static bool waiting, eager;   // eager: Enter нажали раньше, чем пришёл ответ
        static string title = "", artist = ""; static bool liked, playing, shuffle; static int repeat, modeAt; static float vol = 0.5f; static int volAt;
        static int playAt, waitAt; static bool loading;   // loading: Spotify уже включил песню, но она ещё грузится
        static int basePos, baseTick, dur; static double rate = 1;

        public static bool On { get { return on; } }
        public static bool Open { get { return open; } }
        public static bool Busy { get { return busy; } }

        static int Pos() { int p = playing ? basePos + (int)((Environment.TickCount - baseTick) * rate) : basePos; return dur > 0 ? Math.Min(p, dur) : p; }
        static string Cut(string s, int n) { s = (s ?? "").Trim(); return s.Length > n ? s.Substring(0, n) : s; }

        // ---------- Со страницы ----------
        public static void Set(Dictionary<string, string> q)
        {
            string v; uint n; bool now = q.TryGetValue("on", out v) && v == "1";
            if (q.TryGetValue("lang", out v)) Lang.Ru = v == "ru";
            if (!now && !on) return;
            if (q.TryGetValue("mods", out v) && uint.TryParse(v, out n)) mods = n & 7;
            if (q.TryGetValue("vk", out v) && uint.TryParse(v, out n) && n < 255) vk = n;
            on = now;
            busy = !Stage.DeckKey(now ? mods : 0, now ? vk : 0) && now && vk != 0;
            if (!now) Stage.Do(delegate { Close(false); });
        }

        static Bitmap Pic(string b64)
        {
            if (b64 == null || b64.Length < 100) return null;
            try { using (var m = new MemoryStream(Convert.FromBase64String(b64.Trim()))) using (var i = Image.FromStream(m)) return i.Width <= 1024 && i.Height <= 1024 ? new Bitmap(i) : null; } catch { return null; }
        }

        // Название, исполнитель, лайк, громкость 0–100, перемешивание, повтор (2 — одной песни), обложка. Пустая обложка — оставить прежнюю
        public static void Now(string body)
        {
            if (!on) return;
            string[] p = body.Split('\n');
            Bitmap art = p.Length > 6 ? Pic(p[6]) : null; bool clear = p.Length > 6 && p[6].Trim() == "-"; int n;
            Stage.Do(delegate
            {
                title = Cut(p[0], 200); artist = p.Length > 1 ? Cut(p[1], 200) : ""; liked = p.Length > 2 && p[2].Trim() == "1";
                if (p.Length > 3 && int.TryParse(p[3], out n) && drag != "vol" && Environment.TickCount - volAt > 700) vol = Math.Max(0, Math.Min(100, n)) / 100f;
                if (Environment.TickCount - modeAt > 900) { if (p.Length > 4) shuffle = p[4].Trim() == "1"; if (p.Length > 5 && int.TryParse(p[5], out n)) repeat = Math.Max(0, Math.Min(2, n)); }
                if (art != null || clear) { if (cover != null) cover.Dispose(); cover = art; Backdrop(); }
                Paint();
            });
        }

        public static void Sync(int pos, bool play, double speed, int length)
        {
            if (!on) return;
            int now = Environment.TickCount;
            Stage.Do(delegate
            {
                // Кнопку только что нажали: ответ, отправленный до нажатия, её не переворачивает
                if (play == playing || now - playAt > 1200) playing = play;
                bool wait = play && speed == 0; if (wait && !loading) waitAt = now; loading = wait;
                basePos = pos; baseTick = now; rate = speed; dur = length; if (open) Paint();
            });
        }

        // Строки списка v: ключ («вид адрес uid»), название, подпись. id — на какой вопрос это ответ, 0 — прислали заранее
        public static void List(string v, int id, string name, string empty, string body)
        {
            if (!on || Array.IndexOf(Views, v) < 0) return;
            var l = new List<Row>();
            foreach (string raw in body.Split('\n'))
            {
                string[] p = raw.TrimEnd('\r').Split('\t');
                if (p.Length < 3 || l.Count >= (v == "tracks" ? 2001 : 100)) continue;
                string[] q = p[0].Split(' '); l.Add(new Row { Key = p[0], Uri = q.Length > 1 ? q[1] : q[0], Title = Cut(p[1], 200), Sub = Cut(p[2], 200) });
            }
            Stage.Do(delegate
            {
                if ((v == "find" || v == "tracks") && id != ask) return;   // уже смотрят другое
                var page = Of(v); bool here = open && v == Here(), first = !page.Ready || waiting;
                string chosen = here && sel < page.Rows.Count && !first ? page.Rows[sel].Key : null;
                // Обложки, которые уже есть, переезжают в новый список
                foreach (var o in page.Rows) { if (o.Pic == null) continue; var to = l.Find(delegate (Row x) { return x.Uri == o.Uri && x.Pic == null; }); if (to != null) to.Pic = o.Pic; else o.Pic.Dispose(); }
                page.Rows.Clear(); page.Rows.AddRange(l); page.Head = Cut(name, 80); page.Empty = Cut(empty, 160); page.Ready = true;
                if (!here) { if (v != "find") Want(v, 0); return; }
                waiting = false; note = "";
                int at = chosen == null ? -1 : l.FindIndex(delegate (Row x) { return x.Key == chosen; });
                sel = Math.Max(0, at >= 0 ? at : first ? 0 : Math.Min(sel, l.Count - 1)); if (first && at < 0) top = 0;
                top = Math.Max(0, Math.Min(Math.Max(0, l.Count - Seen), Math.Max(sel - Seen + 1, Math.Min(sel, top))));
                if (eager) { eager = false; Go(0); }
                Paint();
            });
        }

        public static void Pics(string v, string body)
        {
            if (!on) return;
            var l = new List<KeyValuePair<string, Bitmap>>();
            foreach (string raw in body.Split('\n')) { int i = raw.IndexOf('\t'); if (i > 0) { var b = Pic(raw.Substring(i + 1)); if (b != null) l.Add(new KeyValuePair<string, Bitmap>(raw.Substring(0, i), b)); } }
            Stage.Do(delegate
            {
                foreach (var x in l) { var r = Of(v).Rows.Find(delegate (Row q) { return q.Uri == x.Key && q.Pic == null; }); if (r != null) r.Pic = x.Value; else x.Value.Dispose(); }
                if (v == Here()) Paint();
            });
        }

        // Просим у страницы обложки строк, которые сейчас видны, и немного вперёд
        static void Want(string v, int from)
        {
            var l = Of(v).Rows; var s = new StringBuilder();
            for (int i = from; i < Math.Min(l.Count, from + Seen + 5); i++) if (l[i].Pic == null && !l[i].Asked) { l[i].Asked = true; s.Append(' ').Append(l[i].Uri); }
            // Плейлист бывает на тысячи песен: обложки, от которых ушли далеко, не держим
            if (v == "tracks") for (int i = 0; i < l.Count; i++) if (l[i].Pic != null && (i < from - 25 || i > from + 35)) { l[i].Pic.Dispose(); l[i].Pic = null; l[i].Asked = false; }
            if (s.Length > 0) Signals.Push("deck:need:" + v + ":" + s.ToString(1, s.Length - 1));
        }
        // Панель закрыта: оставляем только то, что понадобится в первую секунду
        static void Trim()
        {
            foreach (var p in pages)
                for (int i = p.Key == "find" || p.Key == "tracks" ? 0 : Seen + 1; i < p.Value.Rows.Count; i++) { var r = p.Value.Rows[i]; r.Asked = false; if (r.Pic != null) { r.Pic.Dispose(); r.Pic = null; } }
            pages.Remove("find"); pages.Remove("tracks");
        }

        // ---------- Открыть и закрыть ----------
        public static void Toggle() { if (open) Close(true); else Show(); }

        static void Show()
        {
            if (!on) return;
            if (Stage.Covered()) { Program.Log("панель: игра заняла экран целиком, не открываю"); Signals.Push("deck:covered"); return; }
            if (win == null)
            {
                win = new Layer(true);
                win.Cmd = Key; win.KeyPress += delegate (object s, KeyPressEventArgs e) { Type(e.KeyChar); };
                win.MouseMove += delegate (object s, MouseEventArgs e) { Move(e.X, e.Y); };
                win.MouseDown += delegate (object s, MouseEventArgs e) { if (e.Button == MouseButtons.Left) Down(e.X, e.Y); };
                win.MouseUp += delegate (object s, MouseEventArgs e) { if (e.Button == MouseButtons.Left) Up(e.X, e.Y); };
                win.MouseWheel += delegate (object s, MouseEventArgs e) { Wheel(e.X, e.Y, e.Delta); };
                win.MouseLeave += delegate { if (hover != "" && drag == "") { hover = ""; Paint(); } };
                win.Deactivate += delegate { if (open) Close(false); };
                fade = new System.Windows.Forms.Timer { Interval = 15 }; fade.Tick += delegate { Fade(); };
                tick = new System.Windows.Forms.Timer { Interval = 500 }; tick.Tick += delegate { Tick(); };
                typing = new System.Windows.Forms.Timer { Interval = 230 }; typing.Tick += delegate { typing.Stop(); Look(); };
            }
            before = GetForegroundWindow();
            var area = (before != IntPtr.Zero ? Screen.FromHandle(before) : Screen.PrimaryScreen).Bounds;
            k = Math.Min(area.Height / 1080f, area.Width / 1300f); if (k < 0.72f) k = Math.Min(0.72f, area.Width / 940f);
            Free();
            canvas = new Layer.Canvas((int)((W + 2 * M) * k), (int)((H + 2 * M) * k));
            where = new Point(area.Left + (area.Width - canvas.B.Width) / 2, area.Top + (int)((area.Height - canvas.B.Height) * 0.42f));
            query = ""; view = "next"; hover = drag = ""; note = ""; eager = false; sel = top = 0; open = true;
            Signals.Push("deck:open");
            Backdrop(); Look(); alpha = 0; Paint();
            win.Show(); win.Raise(); ClipCursor(IntPtr.Zero); SetForegroundWindow(win.Handle); win.Activate();
            fadeAt = Environment.TickCount; fade.Start(); tick.Start();
        }

        static void Tick()
        {
            if (!open) return;
            win.Raise();
            ClipCursor(IntPtr.Zero);   // игра могла снова запереть мышь
            if (playing) PaintTime();
        }

        static void Close(bool giveBack)
        {
            if (!open) return;
            open = false; tick.Stop(); typing.Stop();
            Signals.Push("deck:close");
            if (giveBack && before != IntPtr.Zero) SetForegroundWindow(before);
            fadeAt = Environment.TickCount; fade.Start();
        }

        static void Free()
        {
            zones.Clear();
            if (canvas != null) canvas.Dispose(); if (back != null) back.Dispose();
            canvas = null; back = null;
        }

        static void Fade()
        {
            float t = Math.Min(1f, (Environment.TickCount - fadeAt) / (open ? 150f : 110f)), e = 1 - (1 - t) * (1 - t);
            alpha = open ? e : Math.Min(alpha, 1 - e);
            Put();
            if (t < 1) return;
            fade.Stop();
            if (!open)
            {
                win.Hide(); Free(); Trim(); GC.Collect();
                try { Native.EmptyWorkingSet(System.Diagnostics.Process.GetCurrentProcess().Handle); } catch { }   // картинки больше не нужны: память сразу отдаём Windows
            }
        }
        static void Put() { if (canvas != null) win.Draw(canvas, new Point(where.X, where.Y + (int)((1 - alpha) * 12 * k)), (byte)(255 * alpha)); }

        // ---------- Что показать в списке ----------
        static readonly string[] Views = { "next", "lists", "liked", "find", "tracks" }, Tabs = { "next", "lists", "liked" };
        static void Look()
        {
            ask++; note = ""; string v = Here(); waiting = v == "find" || !Of(v).Ready; sel = top = 0;
            if (!Ready()) { waiting = false; note = Lang.T("Open Spotify, the panel gets songs from it", "Откройте Spotify: песни панель берёт у него"); Paint(); return; }
            Signals.Push("deck:view:" + ask + ":" + v + ":" + (v == "find" ? query.Trim() : v == "tracks" ? inside : ""));
        }
        static void Tab(string v)
        {
            bool back = view == "tracks" && v == "lists"; eager = false; view = v; query = ""; typing.Stop(); Look();
            if (back) { sel = Math.Max(0, Math.Min(listSel, rows.Count - 1)); top = Math.Max(0, Math.Min(listTop, rows.Count - Seen)); }
            Paint();
        }

        // Плейлист открывается прямо в панели. Назад — вкладка «Плейлисты», Backspace или стрелка влево
        static string inside = ""; static int listSel, listTop;
        static void Enter(Row r)
        {
            listSel = sel; listTop = top; inside = r.Uri; view = "tracks";
            Page old; if (pages.TryGetValue("tracks", out old)) { foreach (var x in old.Rows) if (x.Pic != null) x.Pic.Dispose(); pages.Remove("tracks"); }
            Of("tracks").Head = r.Title; hover = ""; Look(); Paint();
        }

        // Панель остаётся открытой: можно сразу выбрать другую. Закрывают её Esc, крестик или та же клавиша
        static void Go(int i)
        {
            if (i < 0 || i >= rows.Count) return;
            sel = i; if (Here() == "lists" && rows[i].Key.StartsWith("list ")) { Enter(rows[i]); return; }
            Signals.Push("deck:go:" + rows[i].Key); Paint();
        }

        // ---------- Клавиатура ----------
        static bool Key(Keys key)
        {
            var c = key & Keys.KeyCode; bool ctrl = (key & Keys.Control) != 0;
            if (c == (Keys)vk && ((mods & 1) != 0) == ((key & Keys.Alt) != 0) && ((mods & 2) != 0) == ctrl && ((mods & 4) != 0) == ((key & Keys.Shift) != 0)) return true;   // её обработает RegisterHotKey
            if (c == Keys.Escape) { if (query.Length > 0) { query = ""; typing.Stop(); Look(); Paint(); } else Close(true); return true; }
            if (ctrl && (c == Keys.Up || c == Keys.Down)) { SetVol(Math.Max(0, Math.Min(1, vol + (c == Keys.Up ? 0.05f : -0.05f))), true); return true; }
            if (ctrl && (c == Keys.L || c == Keys.S || c == Keys.R)) { Press(c == Keys.L ? "like" : c == Keys.S ? "shuffle" : "repeat"); return true; }
            if (c == Keys.Up || c == Keys.Down) { Pick(sel + (c == Keys.Up ? -1 : 1)); return true; }
            if (c == Keys.PageUp || c == Keys.PageDown) { Pick(sel + (c == Keys.PageUp ? -Seen : Seen)); return true; }
            if (c == Keys.Enter) { if (typing.Enabled) { typing.Stop(); Look(); } if (waiting) eager = true; else Go(sel); return true; }
            if (c == Keys.Tab) { int i = view == "tracks" ? 1 : Array.IndexOf(Tabs, view); Tab(Tabs[(i + ((key & Keys.Shift) != 0 ? 2 : 1)) % 3]); return true; }
            if (ctrl && c == Keys.Left) { Signals.Push("deck:prev"); return true; }
            if (ctrl && c == Keys.Right) { Signals.Push("deck:next"); return true; }
            if (ctrl && c == Keys.Space) { PlayPause(); return true; }
            if (c == Keys.Back) { if (query.Length > 0) { query = ctrl ? "" : query.Substring(0, query.Length - 1); Typed(); } else if (view == "tracks") Tab("lists"); return true; }
            if (c == Keys.Left && !ctrl && view == "tracks" && query.Length == 0) { Tab("lists"); return true; }
            if (ctrl && c == Keys.V) { try { query = Cut(query + Clipboard.GetText().Replace('\n', ' ').Replace('\r', ' '), 80); Typed(); } catch { } return true; }
            return false;
        }
        static void Type(char c) { if (c < ' ' || c == 127 || query.Length >= 80 || (c == ' ' && query.Length == 0)) return; query += c; Typed(); }
        static void Typed() { eager = false; typing.Stop(); typing.Start(); Paint(); }
        static void Pick(int i)
        {
            if (rows.Count == 0) return;
            sel = Math.Max(0, Math.Min(rows.Count - 1, i));
            top = Math.Max(sel - Seen + 1, Math.Min(sel, top)); Paint();
        }
        static void PlayPause() { int p = Pos(); basePos = p; baseTick = Environment.TickCount; playing = !playing; playAt = baseTick; loading = false; Signals.Push("deck:play:" + (playing ? 1 : 0)); Paint(); }

        // ---------- Мышь ----------
        static PointF At(int x, int y) { return new PointF(x / k - M, y / k - M); }
        static string Over(PointF p) { for (int i = zones.Count - 1; i >= 0; i--) if (zones[i].R.Contains(p)) return zones[i].Id; return ""; }
        static float Along(PointF p) { float x = drag == "vol" ? 58 : 28; return Math.Max(0, Math.Min(1, (p.X - x) / (312 - x))); }

        static void Move(int x, int y)
        {
            var p = At(x, y);
            if (drag == "vol") { SetVol(Along(p), false); return; }
            if (drag == "seek") { basePos = (int)(Along(p) * dur); baseTick = Environment.TickCount; Paint(); return; }
            string h = Over(p); if (h == hover) return;
            hover = h; win.Cursor = h != "" && h != "plate" ? Cursors.Hand : Cursors.Default; Paint();
        }
        static void SetVol(float v, bool last)
        {
            vol = v; Paint();
            if (last || Environment.TickCount - volAt > 60) { volAt = Environment.TickCount; Signals.Push("deck:vol:" + (int)Math.Round(v * 100)); }
        }
        static void Down(int x, int y)
        {
            var p = At(x, y); string id = Over(p);
            if (id == "" || id == "close") { Close(true); return; }
            if (id == "vol") { drag = "vol"; SetVol(Along(p), false); }
            else if (id == "seek") { if (dur > 0) { drag = "seek"; Move(x, y); } }
            else if (id == "play") PlayPause();
            else if (id == "prev" || id == "next") Signals.Push("deck:" + id);
            else if (id == "shuffle" || id == "repeat" || id == "like") Press(id);
            else if (id == "clear") { query = ""; typing.Stop(); Look(); Paint(); }
            else if (id.StartsWith("tab:")) Tab(id.Substring(4));
            else if (id.StartsWith("row:")) Go(int.Parse(id.Substring(4)));
        }
        // Показываем сразу, а страница подтвердит
        static void Press(string id)
        {
            if (id == "like") liked = !liked; else { modeAt = Environment.TickCount; if (id == "shuffle") shuffle = !shuffle; else repeat = (repeat + 1) % 3; }
            Paint(); Signals.Push("deck:" + id);
        }
        static void Up(int x, int y)
        {
            if (drag == "vol") SetVol(Along(At(x, y)), true);
            if (drag == "seek") Signals.Push("deck:seek:" + basePos);
            drag = "";
        }
        static void Wheel(int x, int y, int delta)
        {
            if (At(x, y).X < LX - 14) { SetVol(Math.Max(0, Math.Min(1, vol + (delta > 0 ? 0.04f : -0.04f))), true); return; }
            int t = Math.Max(0, Math.Min(Math.Max(0, rows.Count - Seen), top + (delta > 0 ? -2 : 2)));
            if (t != top) { top = t; sel = Math.Max(top, Math.Min(top + Seen - 1, sel)); hover = ""; Paint(); }
        }

        // ---------- Рисование ----------
        // Подложка меняется только вместе с песней: тень, размытая обложка, сама обложка
        static void Backdrop()
        {
            if (canvas == null) return;
            if (back != null) back.Dispose();
            back = new Bitmap(canvas.B.Width, canvas.B.Height, PixelFormat.Format32bppPArgb);
            using (var g = Ink.Open(back))
            {
                g.ScaleTransform(k, k); g.TranslateTransform(M, M);
                for (int i = 22; i >= 1; i -= 2)
                    using (var p = Ink.Round(new RectangleF(-i, -i + 5, W + 2 * i, H + 2 * i), 28 + i)) using (var br = new SolidBrush(Color.FromArgb(7, 0, 0, 0))) g.FillPath(br, p);
                using (var p = Ink.Round(new RectangleF(0, 0, W, H), 28))
                {
                    using (var br = new SolidBrush(Color.FromArgb(255, 21, 19, 28))) g.FillPath(br, p);
                    if (cover != null)
                        using (var tiny = new Bitmap(9, 6, PixelFormat.Format32bppRgb))
                        using (var big = new Bitmap(220, 135, PixelFormat.Format32bppRgb))
                        {
                            using (var q = Graphics.FromImage(tiny)) { q.InterpolationMode = InterpolationMode.HighQualityBilinear; q.PixelOffsetMode = PixelOffsetMode.HighQuality; q.DrawImage(cover, new Rectangle(0, 0, 9, 6), 0, cover.Height / 6, cover.Width, cover.Height * 2 / 3, GraphicsUnit.Pixel); }
                            using (var q = Graphics.FromImage(big)) { q.InterpolationMode = InterpolationMode.HighQualityBicubic; q.PixelOffsetMode = PixelOffsetMode.HighQuality; q.DrawImage(tiny, new Rectangle(-24, -22, 268, 180)); }
                            using (var br = new TextureBrush(big, WrapMode.TileFlipXY)) { br.ScaleTransform(W / 220f, H / 135f); g.FillPath(br, p); }
                            using (var br = new SolidBrush(Color.FromArgb(184, 17, 15, 22))) g.FillPath(br, p);
                        }
                    using (var pen = new Pen(Color.FromArgb(44, 255, 255, 255), 1.2f)) g.DrawPath(pen, p);
                }
                var c = new RectangleF(28, 28, 284, 284);
                using (var p = Ink.Round(c, 22))
                {
                    if (cover == null) using (var br = new SolidBrush(Color.FromArgb(5, 255, 255, 255))) g.FillPath(br, p);
                    else using (var br = new TextureBrush(cover, WrapMode.TileFlipXY)) { br.TranslateTransform(c.X, c.Y); br.ScaleTransform(c.Width / cover.Width, c.Height / cover.Height); g.FillPath(br, p); }
                }
            }
        }

        // Текст копим и рисуем после фигур: им занимается Windows, а не GDI+
        struct Word { public string S; public float Size; public bool Bold, Tail; public Color C; public RectangleF R; public int A; }
        static readonly List<Word> words = new List<Word>();
        static void Text(Graphics g, string s, float size, bool bold, Color c, RectangleF r, StringAlignment a) { words.Add(new Word { S = s, Size = size * k, Bold = bold, C = c, R = new RectangleF((r.X + M) * k, (r.Y + M) * k, r.Width * k, r.Height * k), A = a == StringAlignment.Near ? 0 : a == StringAlignment.Center ? 1 : 2 }); }
        static void Write() { foreach (var w in words) Crisp.Draw(canvas, w.S, w.Size, w.Bold, w.C, w.R, w.A, w.Tail); words.Clear(); }
        static float Wide(string s, float size, bool bold) { return Crisp.Width(canvas, s, size * k, bold) / k; }
        static void Plate(Graphics g, RectangleF r, float rad, int a) { using (var p = Ink.Round(r, rad)) using (var b = new SolidBrush(Color.FromArgb(a, 255, 255, 255))) g.FillPath(b, p); }
        static void Add(float x, float y, float w, float h, string id) { zones.Add(new Zone { R = new RectangleF(x, y, w, h), Id = id }); }
        static string Time(int ms) { int s = Math.Max(0, ms / 1000); return s / 60 + ":" + (s % 60).ToString("00"); }

        static void Paint()
        {
            if (canvas == null || back == null) return;
            zones.Clear(); Add(0, 0, W, H, "plate");
            using (var g = Graphics.FromImage(canvas.B))
            {
                g.CompositingMode = CompositingMode.SourceCopy; g.DrawImageUnscaled(back, 0, 0); g.CompositingMode = CompositingMode.SourceOver;
                g.SmoothingMode = SmoothingMode.AntiAlias; g.PixelOffsetMode = PixelOffsetMode.HighQuality; g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.ScaleTransform(k, k); g.TranslateTransform(M, M);
                PaintNow(g); PaintList(g); if (open && !waiting) Want(Here(), top);
                g.Flush(FlushIntention.Sync);
            }
            Write();
            if (!fade.Enabled) Put();
        }

        // Раз в полсекунды меняется только время: остальное окно не трогаем
        static void PaintTime()
        {
            if (canvas == null || back == null || drag != "") return;
            using (var g = Graphics.FromImage(canvas.B))
            {
                g.SetClip(new Rectangle((int)((M + 16) * k), (int)((M + 384) * k), (int)(308 * k), (int)(40 * k)));
                g.CompositingMode = CompositingMode.SourceCopy; g.DrawImageUnscaled(back, 0, 0); g.CompositingMode = CompositingMode.SourceOver;
                g.SmoothingMode = SmoothingMode.AntiAlias; g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                g.ScaleTransform(k, k); g.TranslateTransform(M, M);
                Clock(g); g.Flush(FlushIntention.Sync);
            }
            Write();
            if (!fade.Enabled) Put();
        }
        static void Clock(Graphics g)
        {
            int p = Pos();
            Slider(g, 28, 396, dur > 0 ? p / (float)dur : 0, "seek");
            Text(g, playing && loading && Environment.TickCount - waitAt > 700 ? Lang.T("Loading…", "Загрузка…") : Time(p), 12, false, Ink2, new RectangleF(28, 404, 90, 20), StringAlignment.Near);
            Text(g, Time(dur), 12, false, Ink2, new RectangleF(222, 404, 90, 20), StringAlignment.Far);
        }

        static void Slider(Graphics g, float x, float y, float v, string id)
        {
            float w = 312 - x; bool hot = hover == id || drag == id; float h = hot ? 6 : 4;
            Plate(g, new RectangleF(x, y - h / 2, w, h), h / 2, 46);
            if (v > 0.002f) Plate(g, new RectangleF(x, y - h / 2, Math.Max(h, w * v), h), h / 2, 240);
            if (hot) using (var b = new SolidBrush(Ink1)) g.FillEllipse(b, x + w * v - 7, y - 7, 14, 14);
        }

        static void PaintNow(Graphics g)
        {
            Text(g, title.Length > 0 ? title : Lang.T("Nothing is playing", "Ничего не играет"), 20, true, Ink1, new RectangleF(28, 324, 246, 30), StringAlignment.Near);
            Text(g, artist, 14.5f, false, Ink2, new RectangleF(28, 352, 246, 24), StringAlignment.Near);
            Clock(g); Add(18, 385, 304, 22, "seek");

            // Лайк справа от названия
            Circle(g, 294, 350, 18, "like");
            using (var h = Heart(294, 351, 9.5f)) { if (liked) using (var b = new SolidBrush(Ink1)) g.FillPath(b, h); else using (var pen = new Pen(Ink2, 1.9f) { LineJoin = LineJoin.Round }) g.DrawPath(pen, h); }

            Circle(g, 106, 453, 22, "prev"); Skip(g, 106, 453, -1); Circle(g, 234, 453, 22, "next"); Skip(g, 234, 453, 1);
            Mode(g, 47, "shuffle", shuffle); Mode(g, 293, "repeat", repeat > 0);
            using (var b = new SolidBrush(hover == "play" ? Color.White : Ink1)) g.FillEllipse(b, 143, 426, 54, 54);
            Add(143, 426, 54, 54, "play");
            using (var b = new SolidBrush(Color.FromArgb(255, 20, 18, 26)))
            {
                if (playing) { using (var l = Ink.Round(new RectangleF(161.4f, 444, 5.4f, 18), 1.6f)) g.FillPath(b, l); using (var r = Ink.Round(new RectangleF(173.2f, 444, 5.4f, 18), 1.6f)) g.FillPath(b, r); }
                else using (var pen = new Pen(b, 2.6f) { LineJoin = LineJoin.Round }) { var t = new[] { new PointF(164.5f, 445), new PointF(178.5f, 453), new PointF(164.5f, 461) }; g.FillPolygon(b, t); g.DrawPolygon(pen, t); }
            }
            Slider(g, 58, 506, vol, "vol"); Add(50, 495, 272, 22, "vol");
            using (var b = new SolidBrush(Ink2)) using (var pen = new Pen(Ink2, 1.8f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
            {
                g.FillPolygon(b, new[] { new PointF(28, 503), new PointF(31.5f, 503), new PointF(36.5f, 498.5f), new PointF(36.5f, 513.5f), new PointF(31.5f, 509), new PointF(28, 509) });
                if (vol > 0.01f) g.DrawArc(pen, 34.5f, 501.5f, 8, 9, -58, 116); if (vol > 0.5f) g.DrawArc(pen, 33.5f, 498.5f, 13.5f, 15, -56, 112);
            }
        }

        static void Circle(Graphics g, float x, float y, float r, string id)
        {
            if (hover == id) using (var b = new SolidBrush(Color.FromArgb(34, 255, 255, 255))) g.FillEllipse(b, x - r, y - r, 2 * r, 2 * r);
            Add(x - r, y - r, 2 * r, 2 * r, id);
        }
        static void Mode(Graphics g, float x, string id, bool lit)
        {
            const float y = 453; Circle(g, x, y, 20, id); var c = lit || hover == id ? Ink1 : Ink2;
            using (var pen = new Pen(c, 1.9f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
                if (id == "shuffle")
                {
                    g.DrawBezier(pen, x - 9, y + 5, x - 2, y + 5, x - 1, y - 5, x + 8, y - 5);
                    g.DrawBezier(pen, x - 9, y - 5, x - 6, y - 5, x - 4.5f, y - 4, x - 3, y - 2); g.DrawBezier(pen, x + 1.5f, y + 2.4f, x + 3, y + 4.2f, x + 5, y + 5, x + 8, y + 5);
                    g.DrawLines(pen, new[] { new PointF(x + 5.8f, y - 7.8f), new PointF(x + 8.6f, y - 5), new PointF(x + 5.8f, y - 2.2f) }); g.DrawLines(pen, new[] { new PointF(x + 5.8f, y + 2.2f), new PointF(x + 8.6f, y + 5), new PointF(x + 5.8f, y + 7.8f) });
                }
                else
                {
                    g.DrawLines(pen, new[] { new PointF(x - 8.5f, y - 0.5f), new PointF(x - 8.5f, y - 2), new PointF(x - 6, y - 5), new PointF(x + 7.6f, y - 5) }); g.DrawLines(pen, new[] { new PointF(x + 5, y - 7.8f), new PointF(x + 7.8f, y - 5), new PointF(x + 5, y - 2.2f) });
                    g.DrawLines(pen, new[] { new PointF(x + 8.5f, y + 0.5f), new PointF(x + 8.5f, y + 2), new PointF(x + 6, y + 5), new PointF(x - 7.6f, y + 5) }); g.DrawLines(pen, new[] { new PointF(x - 5, y + 2.2f), new PointF(x - 7.8f, y + 5), new PointF(x - 5, y + 7.8f) });
                    if (repeat == 2) { using (var b = new SolidBrush(Ink1)) g.FillEllipse(b, x + 3.5f, y - 13, 13, 13); Text(g, "1", 9.5f, true, Color.FromArgb(255, 20, 18, 26), new RectangleF(x + 3.5f, y - 13, 13, 13), StringAlignment.Center); }
                }
            if (lit) using (var b = new SolidBrush(Ink1)) g.FillEllipse(b, x - 2, y + 13, 4, 4);
        }
        static void Skip(Graphics g, float x, float y, int d)
        {
            using (var b = new SolidBrush(Ink1)) using (var pen = new Pen(b, 2.4f) { LineJoin = LineJoin.Round })
            {
                var t = new[] { new PointF(x - 7 * d, y - 6.5f), new PointF(x + 3.6f * d, y), new PointF(x - 7 * d, y + 6.5f) }; g.FillPolygon(b, t); g.DrawPolygon(pen, t);
                using (var r = Ink.Round(new RectangleF(d > 0 ? x + 6 : x - 9, y - 8, 3, 16), 1.4f)) g.FillPath(b, r);
            }
        }
        static GraphicsPath Heart(float x, float y, float r)
        {
            var p = new GraphicsPath();
            p.AddBezier(x, y + r * 0.95f, x - r * 1.7f, y - r * 0.15f, x - r * 0.95f, y - r * 1.35f, x, y - r * 0.45f);
            p.AddBezier(x, y - r * 0.45f, x + r * 0.95f, y - r * 1.35f, x + r * 1.7f, y - r * 0.15f, x, y + r * 0.95f);
            p.CloseFigure(); return p;
        }

        static void PaintList(Graphics g)
        {
            // Поиск: печатать можно сразу, как панель открылась
            Plate(g, new RectangleF(LX, 28, LW - 58, 46), 23, 26);
            Plate(g, new RectangleF(LX + LW - 46, 28, 46, 46), 23, hover == "close" ? 60 : 26); Add(LX + LW - 46, 28, 46, 46, "close");
            using (var pen = new Pen(Ink1, 2f) { StartCap = LineCap.Round, EndCap = LineCap.Round }) { float x = LX + LW - 23; g.DrawLine(pen, x - 6, 45, x + 6, 57); g.DrawLine(pen, x + 6, 45, x - 6, 57); }
            using (var pen = new Pen(Ink2, 2f) { StartCap = LineCap.Round, EndCap = LineCap.Round }) { g.DrawEllipse(pen, LX + 18, 43, 13, 13); g.DrawLine(pen, LX + 29.6f, 54.6f, LX + 34.5f, 59.5f); }
            var field = new RectangleF(LX + 48, 28, LW - 154, 46);
            if (query.Length == 0) Text(g, Lang.T("Type a song or an artist", "Напишите песню или исполнителя"), 16, false, Ink2, field, StringAlignment.Near);
            else
            {
                float w = Wide(query, 16, false);
                words.Add(new Word { S = query, Size = 16 * k, C = Ink1, R = new RectangleF((field.X + M) * k, (field.Y + M) * k, field.Width * k, field.Height * k), Tail = true });
                using (var b = new SolidBrush(Ink1)) g.FillRectangle(b, field.X + Math.Min(w, field.Width) + 2, 41, 1.6f, 20);
                Circle(g, LX + LW - 83, 51, 15, "clear");
                using (var pen = new Pen(Ink2, 1.8f) { StartCap = LineCap.Round, EndCap = LineCap.Round }) { float x = LX + LW - 83; g.DrawLine(pen, x - 4.5f, 46.5f, x + 4.5f, 55.5f); g.DrawLine(pen, x + 4.5f, 46.5f, x - 4.5f, 55.5f); }
            }

            bool find = Here() == "find"; float cx = LX; var page = Of(Here());
            bool deep = view == "tracks"; string[] names = { Lang.T("Up next", "Дальше"), (deep ? "‹  " : "") + Lang.T("Playlists", "Плейлисты"), Lang.T("Liked", "Любимые") };
                for (int i = 0; i < 3; i++)
                {
                    float w = Wide(names[i], 14, true) + 28; bool act = !find && (view == Tabs[i] || (deep && i == 1)); var r = new RectangleF(cx, 86, w, 30);
                    Plate(g, r, 15, act ? 240 : hover == "tab:" + Tabs[i] ? 46 : 24); Text(g, names[i], 14, true, act ? Color.FromArgb(255, 20, 18, 26) : Ink1, r, StringAlignment.Center);
                    Add(r.X, r.Y, r.Width, r.Height, "tab:" + Tabs[i]); cx += w + 8;
                }
            if (page.Head.Length > 0 && !waiting) Text(g, page.Head, 13, false, Ink2, new RectangleF(cx + 6, 86, LX + LW - cx - 6, 30), StringAlignment.Far);

            string say = note.Length > 0 ? note : !waiting && page.Ready && rows.Count == 0 ? page.Empty : "";
            if (say.Length > 0) Text(g, say, 15, false, Ink2, new RectangleF(LX + 10, LY + RH * 3, LW - 20, RH), StringAlignment.Center);
            else if (waiting && rows.Count == 0) for (int i = 0; i < Seen; i++) { float y = LY + i * RH; Plate(g, new RectangleF(LX + 8, y + 5, 40, 40), 8, 16); Plate(g, new RectangleF(LX + 62, y + 12, 210 - i * 14 % 60, 10), 5, 18); Plate(g, new RectangleF(LX + 62, y + 29, 120, 8), 4, 12); }
            for (int i = top; i < Math.Min(rows.Count, top + Seen); i++)
            {
                var r = rows[i]; float y = LY + (i - top) * RH; string id = "row:" + i; int dim = waiting ? 120 : 255;
                if (i == sel || hover == id) Plate(g, new RectangleF(LX, y, LW - 14, RH), 13, hover == id ? 38 : 28);
                var c = new RectangleF(LX + 8, y + 5, 40, 40);
                using (var p = Ink.Round(c, 8))
                    if (r.Pic == null) using (var b = new SolidBrush(Color.FromArgb(24, 255, 255, 255))) g.FillPath(b, p);
                    else using (var b = new TextureBrush(r.Pic, WrapMode.TileFlipXY)) { b.TranslateTransform(c.X, c.Y); b.ScaleTransform(c.Width / r.Pic.Width, c.Height / r.Pic.Height); g.FillPath(b, p); }
                Text(g, r.Title, 15, true, Color.FromArgb(dim, Ink1), new RectangleF(LX + 62, y + 5, LW - 100, 22), StringAlignment.Near);
                Text(g, r.Sub, 12.5f, false, Color.FromArgb(Math.Min(dim, 166), Ink1), new RectangleF(LX + 62, y + 25, LW - 100, 18), StringAlignment.Near);
                Add(LX, y, LW - 14, RH, id);
            }
            if (rows.Count > Seen) { float full = RH * Seen, h = Math.Max(36, full * Seen / rows.Count); Plate(g, new RectangleF(LX + LW - 6, LY + (full - h) * top / (rows.Count - Seen), 4, h), 2, 70); }
            Text(g, deep && !find ? Lang.T("↑ ↓ choose    Enter play    Backspace all playlists    Esc back to the game", "↑ ↓ выбрать    Enter включить    Backspace все плейлисты    Esc в игру") : Lang.T("↑ ↓ choose    Enter play    Tab next list    Ctrl + ↑ ↓ volume    Esc back to the game", "↑ ↓ выбрать    Enter включить    Tab список    Ctrl + ↑ ↓ громкость    Esc в игру"), 12, false, Color.FromArgb(130, Ink1), new RectangleF(LX, 490, LW, 24), StringAlignment.Near);
        }
    }
}
