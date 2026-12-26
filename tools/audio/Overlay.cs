// Rafferty Audio: всё, что видно поверх окон, и клавиши, которые работают из игры.
//
// Текст песни рисует модуль, а не страница: когда Spotify свёрнут, Chromium замедляет таймеры
// страницы, и строки отставали бы. Страница один раз присылает весь текст и говорит, где сейчас
// песня (/overlay/sync), а строки по времени переключает модуль.
//
// Окно пропускает мышь насквозь и не забирает фокус. Поток окон запускается, только когда
// понадобился: пока текст и клавиши выключены, он не существует.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace RaffertyAudio
{
    // ---------- События для страницы ----------
    // Страница держит один запрос /events и получает ответ, как только что-то случилось:
    // нажали клавишу, сменились наушники. Опроса нет.
    static class Signals
    {
        static readonly object Sync = new object();
        static readonly List<KeyValuePair<long, string>> List = new List<KeyValuePair<long, string>>();
        static long seq;
        static int lastClient = Environment.TickCount - 3600000;

        public static bool Listening { get { return Environment.TickCount - Volatile.Read(ref lastClient) < 45000; } }

        public static void Push(string what)
        {
            lock (Sync)
            {
                List.Add(new KeyValuePair<long, string>(++seq, what));
                if (List.Count > 64) List.RemoveAt(0);
                Monitor.PulseAll(Sync);
            }
        }

        // after < 0 — только узнать текущий номер
        public static string Wait(long after, int ms)
        {
            Volatile.Write(ref lastClient, Environment.TickCount);
            var items = new StringBuilder();
            long now;
            lock (Sync)
            {
                int end = Environment.TickCount + ms;
                if (after > seq) after = seq;   // модуль перезапускался, счёт начался заново
                while (after >= 0 && seq <= after)
                {
                    int left = end - Environment.TickCount;
                    if (left <= 0) break;
                    Monitor.Wait(Sync, left);
                }
                now = seq;
                if (after >= 0)
                    foreach (var kv in List) if (kv.Key > after) items.Append(items.Length > 0 ? "," : "").Append('"').Append(Program.Json(kv.Value)).Append('"');
            }
            Volatile.Write(ref lastClient, Environment.TickCount);
            return "{\"ok\":true,\"seq\":" + now + ",\"items\":[" + items + "]}";
        }
    }

    // Готовый рисунок строки; Mid — середина главной строки: по ней выравниваются соседние рисунки
    sealed class Pic { public Bitmap B; public int Mid; }

    struct Line { public int T; public string Text, Sub; }

    sealed class OverlayStyle
    {
        public bool On, Next = true, Sub = true, Plate, HideInSpotify, HidePaused = true;
        public int Size = 34;
        public Color Color = Color.White;
        public string Font = "";

        public static OverlayStyle Parse(Dictionary<string, string> q, OverlayStyle old)
        {
            var s = (OverlayStyle)old.MemberwiseClone();
            string v; int n;
            if (q.TryGetValue("on", out v)) s.On = v == "1";
            if (q.TryGetValue("next", out v)) s.Next = v == "1";
            if (q.TryGetValue("sub", out v)) s.Sub = v == "1";
            if (q.TryGetValue("plate", out v)) s.Plate = v == "1";
            if (q.TryGetValue("inspotify", out v)) s.HideInSpotify = v == "1";
            if (q.TryGetValue("paused", out v)) s.HidePaused = v == "1";
            if (q.TryGetValue("font", out v)) s.Font = v;
            if (q.TryGetValue("size", out v) && int.TryParse(v, out n)) s.Size = Math.Max(16, Math.Min(96, n));
            if (q.TryGetValue("color", out v) && int.TryParse(v, System.Globalization.NumberStyles.HexNumber, null, out n)) s.Color = Color.FromArgb(255, (n >> 16) & 255, (n >> 8) & 255, n & 255);
            return s;
        }
    }

    // ---------- Прозрачное окно ----------
    class Layer : Form
    {
        [StructLayout(LayoutKind.Sequential)] struct PT { public int X, Y; public PT(int x, int y) { X = x; Y = y; } }
        [StructLayout(LayoutKind.Sequential)] struct SZ { public int W, H; public SZ(int w, int h) { W = w; H = h; } }
        [StructLayout(LayoutKind.Sequential, Pack = 1)] struct BLEND { public byte Op, Flags, Alpha, Format; }

        [DllImport("user32.dll", SetLastError = true)]
        static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr dst, ref PT pos, ref SZ size, IntPtr src, ref PT srcPos, int key, ref BLEND blend, int flags);
        [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr hwnd);
        [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr hwnd, IntPtr dc);
        [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
        [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
        [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
        [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
        [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
        [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h, int i, int v);

        const int WS_EX_TRANSPARENT = 0x20, WS_EX_TOOLWINDOW = 0x80, WS_EX_TOPMOST = 8, WS_EX_LAYERED = 0x80000, WS_EX_NOACTIVATE = 0x8000000;

        public bool Movable;
        public Action Moved, RightClick, Hit;

        readonly bool active;                 // окно с фокусом: печать и мышь (игровая панель)
        public Func<Keys, bool> Cmd;
        protected override bool ProcessCmdKey(ref Message m, Keys key) { return (Cmd != null && Cmd(key)) || base.ProcessCmdKey(ref m, key); }

        public Layer() : this(false) { }
        public Layer(bool active)
        {
            this.active = active;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            AutoScaleMode = AutoScaleMode.None;
        }

        protected override bool ShowWithoutActivation { get { return !active; } }
        protected override CreateParams CreateParams
        {
            get { var p = base.CreateParams; p.ExStyle |= WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_TOPMOST | (active ? 0 : WS_EX_TRANSPARENT | WS_EX_NOACTIVATE); return p; }
        }

        public void SetMovable(bool on)
        {
            Movable = on;
            int ex = GetWindowLong(Handle, -20);
            SetWindowLong(Handle, -20, on ? ex & ~WS_EX_TRANSPARENT : ex | WS_EX_TRANSPARENT);
        }

        bool through = true;
        public void SetThrough(bool on)
        {
            if (on == through) return;
            through = on; int ex = GetWindowLong(Handle, -20);
            SetWindowLong(Handle, -20, on ? ex | WS_EX_TRANSPARENT : ex & ~WS_EX_TRANSPARENT);
        }

        // Другие окна «поверх всех» и игры при переключении оказываются выше: поднимаемся обратно
        public void Raise() { SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x1 | 0x2 | 0x10); }

        protected override void WndProc(ref Message m)
        {
            const int NCHITTEST = 0x84, NCRBUTTONUP = 0xA5, EXITSIZEMOVE = 0x232, MOUSEACTIVATE = 0x21;
            if (m.Msg == NCHITTEST && Movable) { m.Result = new IntPtr(2); return; }        // тащить за любое место
            if (m.Msg == NCHITTEST && Hit != null) Hit();
            if (m.Msg == MOUSEACTIVATE && !active) { m.Result = new IntPtr(3); return; }               // фокус не забираем
            if (m.Msg == NCRBUTTONUP && Movable) { if (RightClick != null) RightClick(); return; }
            base.WndProc(ref m);
            if (m.Msg == EXITSIZEMOVE && Moved != null) Moved();
        }

        // Рисунок, который Windows показывает прямо из памяти: без копии на каждый кадр
        public sealed class Canvas : IDisposable
        {
            [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr dc, int[] info, uint usage, out IntPtr bits, IntPtr section, uint offset);
            public readonly Bitmap B; internal readonly IntPtr Dc, Bits; readonly IntPtr dib, old;
            public Canvas(int w, int h)
            {
                IntPtr bits;
                Dc = CreateCompatibleDC(IntPtr.Zero);
                dib = CreateDIBSection(Dc, new[] { 40, w, -h, 1 | 32 << 16, 0, 0, 0, 0, 0, 0, 0 }, 0, out bits, IntPtr.Zero, 0);
                if (dib == IntPtr.Zero) { DeleteDC(Dc); throw new Exception("не хватило памяти под плашку"); }
                old = SelectObject(Dc, dib); Bits = bits;
                B = new Bitmap(w, h, w * 4, PixelFormat.Format32bppPArgb, bits);
            }
            public void Dispose() { B.Dispose(); SelectObject(Dc, old); DeleteObject(dib); DeleteDC(Dc); }
        }

        public void Draw(Canvas c, Point at, byte alpha)
        {
            var pos = new PT(at.X, at.Y); var size = new SZ(c.B.Width, c.B.Height); var zero = new PT(0, 0);
            var blend = new BLEND { Op = 0, Flags = 0, Alpha = alpha, Format = 1 };
            UpdateLayeredWindow(Handle, IntPtr.Zero, ref pos, ref size, c.Dc, ref zero, 0, ref blend, 2);
        }

        [StructLayout(LayoutKind.Sequential)] struct RECT4 { public int L, T, R, B; }
        [StructLayout(LayoutKind.Sequential)] struct ULWI { public int Size; public IntPtr Dst, Pos, Sz, Src, SrcPos; public int Key; public IntPtr Blend; public int Flags; public IntPtr Dirty; }
        [DllImport("user32.dll", SetLastError = true)] static extern bool UpdateLayeredWindowIndirect(IntPtr h, ref ULWI i);
        IntPtr mem;
        // Изменился только кусочек окна: остальное Windows заново не копирует
        public void DrawPart(Canvas c, Rectangle part)
        {
            if (mem == IntPtr.Zero) mem = Marshal.AllocHGlobal(64);
            Marshal.StructureToPtr(new SZ(c.B.Width, c.B.Height), mem, false); Marshal.StructureToPtr(new PT(0, 0), mem + 8, false);
            Marshal.StructureToPtr(new BLEND { Op = 0, Flags = 0, Alpha = 255, Format = 1 }, mem + 16, false);
            Marshal.StructureToPtr(new RECT4 { L = part.Left, T = part.Top, R = part.Right, B = part.Bottom }, mem + 24, false);
            var u = new ULWI { Size = Marshal.SizeOf(typeof(ULWI)), Sz = mem, Src = c.Dc, SrcPos = mem + 8, Blend = mem + 16, Flags = 2, Dirty = mem + 24 };
            UpdateLayeredWindowIndirect(Handle, ref u);
        }

        public void Draw(Bitmap bmp, Point at, byte alpha)
        {
            IntPtr screen = GetDC(IntPtr.Zero), mem = CreateCompatibleDC(screen), hb = IntPtr.Zero, old = IntPtr.Zero;
            try
            {
                hb = bmp.GetHbitmap(Color.FromArgb(0));
                old = SelectObject(mem, hb);
                var pos = new PT(at.X, at.Y); var size = new SZ(bmp.Width, bmp.Height); var zero = new PT(0, 0);
                var blend = new BLEND { Op = 0, Flags = 0, Alpha = alpha, Format = 1 };
                UpdateLayeredWindow(Handle, screen, ref pos, ref size, mem, ref zero, 0, ref blend, 2);
            }
            finally
            {
                if (old != IntPtr.Zero) SelectObject(mem, old);
                if (hb != IntPtr.Zero) DeleteObject(hb);
                DeleteDC(mem); ReleaseDC(IntPtr.Zero, screen);
            }
        }
    }

    // ---------- Чёткий текст ----------
    // Мелкий текст рисует сама Windows (GDI, ClearType), как в обычных программах: буквы встают по точкам экрана.
    // Так можно только на непрозрачном фоне. GDI стирает прозрачность под буквами, после рисования возвращаем её.
    static class Crisp
    {
        [StructLayout(LayoutKind.Sequential)] struct RC { public int L, T, R, B; }
        [StructLayout(LayoutKind.Sequential)] struct SIZE { public int W, H; }
        [DllImport("gdi32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateFontW(int h, int w, int esc, int ori, int weight, uint it, uint un, uint st, uint cs, uint op, uint cp, uint quality, uint pitch, string face);
        [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
        [DllImport("gdi32.dll")] static extern int SetTextColor(IntPtr dc, int c);
        [DllImport("gdi32.dll")] static extern int SetBkMode(IntPtr dc, int m);
        [DllImport("gdi32.dll")] static extern bool GdiFlush();
        [DllImport("gdi32.dll", CharSet = CharSet.Unicode)] static extern bool GetTextExtentPoint32W(IntPtr dc, string s, int n, out SIZE z);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int DrawTextW(IntPtr dc, string s, int n, ref RC r, uint f);

        static readonly Dictionary<int, IntPtr> fonts = new Dictionary<int, IntPtr>();
        static IntPtr Font(float px, bool bold)
        {
            int h = Math.Max(8, (int)Math.Round(px)), key = h * 2 + (bold ? 1 : 0); IntPtr f;
            if (!fonts.TryGetValue(key, out f)) fonts[key] = f = CreateFontW(-h, 0, 0, 0, bold ? 600 : 400, 0, 0, 0, 1, 0, 0, 5, 0, bold ? "Segoe UI Semibold" : "Segoe UI");
            return f;
        }
        public static int Width(Layer.Canvas c, string s, float px, bool bold) { if (string.IsNullOrEmpty(s)) return 0; SIZE z; var old = SelectObject(c.Dc, Font(px, bold)); GetTextExtentPoint32W(c.Dc, s, s.Length, out z); SelectObject(c.Dc, old); return z.W; }

        // align: 0 слева, 1 по центру, 2 справа. tail — длинный текст показываем с конца (строка поиска)
        public static void Draw(Layer.Canvas c, string s, float px, bool bold, Color col, RectangleF box, int align, bool tail)
        {
            if (string.IsNullOrEmpty(s)) return;
            int w = c.B.Width, h = c.B.Height; var r = new RC { L = Math.Max(0, (int)Math.Round(box.X)), T = Math.Max(0, (int)Math.Round(box.Y)), R = Math.Min(w, (int)Math.Round(box.Right)), B = Math.Min(h, (int)Math.Round(box.Bottom)) };
            if (r.R <= r.L || r.B <= r.T) return;
            GdiFlush();
            // Полупрозрачных букв у GDI нет: смешиваем цвет с тем, что под строкой
            float a = col.A / 255f, br = 0, bg = 0, bb = 0; int y0 = (r.T + r.B) / 2;
            for (int i = 0; i < 8; i++) { int v = Marshal.ReadInt32(c.Bits, (y0 * w + r.L + (Math.Min(r.R, r.L + 160 + r.B - r.T) - 1 - r.L) * i / 7) * 4); br += (v >> 16) & 255; bg += (v >> 8) & 255; bb += v & 255; }
            int R = (int)(col.R * a + br / 8 * (1 - a)), G = (int)(col.G * a + bg / 8 * (1 - a)), B = (int)(col.B * a + bb / 8 * (1 - a));
            var old = SelectObject(c.Dc, Font(px, bold)); SetBkMode(c.Dc, 1); SetTextColor(c.Dc, R | G << 8 | B << 16);
            uint f = 0x20 | 0x4 | 0x800 | (align == 1 ? 1u : align == 2 ? 2u : 0u);
            if (tail) { SIZE z; GetTextExtentPoint32W(c.Dc, s, s.Length, out z); if (z.W > r.R - r.L) f |= 2; } else f |= 0x8000;
            DrawTextW(c.Dc, s, s.Length, ref r, f); SelectObject(c.Dc, old); GdiFlush();
            var row = new int[r.R - r.L];
            for (int y = r.T; y < r.B; y++) { var at = new IntPtr(c.Bits.ToInt64() + ((long)y * w + r.L) * 4); Marshal.Copy(at, row, 0, row.Length); for (int x = 0; x < row.Length; x++) row[x] |= unchecked((int)0xFF000000); Marshal.Copy(row, 0, at, row.Length); }
        }
    }

    // ---------- Рисование текста ----------
    static class Ink
    {
        public static FontFamily Family(string name)
        {
            foreach (string n in new[] { name, "Segoe UI Variable Display", "Segoe UI", "Arial" })
            {
                if (string.IsNullOrEmpty(n)) continue;
                try { var f = new FontFamily(n); if (f.IsStyleAvailable(FontStyle.Bold) || f.IsStyleAvailable(FontStyle.Regular)) return f; } catch { }
            }
            return FontFamily.GenericSansSerif;
        }

        static readonly StringFormat Center = new StringFormat(StringFormat.GenericTypographic) { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Near, Trimming = StringTrimming.EllipsisWord };

        // Контур текста, вписанный по ширине: длинная строка сначала чуть мельче, потом в две
        public static GraphicsPath Fit(string text, FontFamily fam, bool bold, float size, float min, float width, float top, out float height)
        {
            var style = bold && fam.IsStyleAvailable(FontStyle.Bold) ? FontStyle.Bold : FontStyle.Regular;
            for (float em = size; ; em -= Math.Max(1f, size * 0.06f))
            {
                bool last = em <= min;
                if (last) em = min;
                var p = new GraphicsPath { FillMode = FillMode.Winding };
                float lh = em * fam.GetLineSpacing(style) / fam.GetEmHeight(style);
                p.AddString(text, fam, (int)style, em, new RectangleF(0, top, width, last ? lh * 2.1f : lh * 1.05f), Center);
                var one = new GraphicsPath();
                one.AddString(text, fam, (int)style, em, new PointF(0, 0), StringFormat.GenericTypographic);
                float w = one.GetBounds().Width; one.Dispose();
                if (w <= width * 0.98f || last) { height = w <= width * 0.98f ? lh : lh * 2f; return p; }
                p.Dispose();
            }
        }

        // Мягкая тень: читается и на белой странице, и на снегу в игре
        public static void Paint(Graphics g, GraphicsPath p, Color c, float size)
        {
            for (int i = 5; i >= 1; i--)
                using (var pen = new Pen(Color.FromArgb(i == 1 ? 110 : 26, 0, 0, 0), size * 0.055f * i) { LineJoin = LineJoin.Round })
                    g.DrawPath(pen, p);
            using (var b = new SolidBrush(c)) g.FillPath(b, p);
        }

        public static GraphicsPath Round(RectangleF r, float rad)
        {
            var p = new GraphicsPath(); float d = Math.Min(rad * 2, Math.Min(r.Width, r.Height));
            p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure(); return p;
        }

        public static Graphics Open(Bitmap b)
        {
            var g = Graphics.FromImage(b);
            g.SmoothingMode = SmoothingMode.AntiAlias; g.PixelOffsetMode = PixelOffsetMode.HighQuality; g.CompositingQuality = CompositingQuality.HighQuality;
            return g;
        }

        public static void Blit(Graphics g, Bitmap b, float alpha, int dy, int dx)
        {
            if (b == null || alpha <= 0.004f) return;
            using (var a = new ImageAttributes())
            {
                a.SetColorMatrix(new ColorMatrix { Matrix33 = Math.Min(1f, alpha) });
                g.DrawImage(b, new Rectangle(dx, dy, b.Width, b.Height), 0, 0, b.Width, b.Height, GraphicsUnit.Pixel, a);
            }
        }
    }

    // ---------- Экран: текст, подсказка, клавиши ----------
    static class Stage
    {
        [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
        [DllImport("user32.dll", SetLastError = true)] static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
        [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);

        static readonly object Sync = new object();
        static Control ui;            // хозяин потока окон, он же принимает клавиши
        static readonly string PosFile = Path.Combine(Program.Home, "overlay-pos.txt");

        static Control Ui()
        {
            lock (Sync)
            {
                if (ui != null) return ui;
                var ready = new ManualResetEvent(false);
                var t = new Thread(delegate ()
                {
                    // Чёткие буквы на экранах с масштабом 125–200%
                    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
                    var c = new KeySink(); c.CreateControl(); var h = c.Handle;
                    ui = c; ready.Set();
                    Application.Run();
                }, 512 * 1024) { IsBackground = true, Name = "overlay" };
                t.SetApartmentState(ApartmentState.STA);
                t.Start();
                ready.WaitOne(5000);
                return ui;
            }
        }
        // Игра заняла экран целиком: поверх неё Windows ничего не показывает, рисовать незачем
        [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
        static int coveredAt = Environment.TickCount - 9999; static bool covered;
        public static bool Covered()
        {
            int now = Environment.TickCount, st;
            if (now - coveredAt > 400) { coveredAt = now; covered = SHQueryUserNotificationState(out st) == 0 && st == 3; }
            return covered;
        }
        internal static void Do(Action a) { Ui().BeginInvoke((MethodInvoker)delegate { try { a(); } catch (Exception e) { Program.Log("экран: " + e.Message); } }); }
        static T Ask<T>(Func<T> f) { return (T)Ui().Invoke(f); }

        // ----- клавиши из игры -----
        sealed class KeySink : Control
        {
            protected override void WndProc(ref Message m)
            {
                if (m.Msg == 0x312) { if (m.WParam.ToInt32() == DeckId) { Deck.Toggle(); return; } string a; if (keys.TryGetValue(m.WParam.ToInt32(), out a)) Signals.Push("key:" + a); return; }
                base.WndProc(ref m);
            }
        }
        static readonly Dictionary<int, string> keys = new Dictionary<int, string>();

        // Клавиша игровой панели. false — её держит другая программа
        const int DeckId = 900;
        public static bool DeckKey(uint mods, uint vk)
        {
            if (ui == null && vk == 0) return true;
            Ui();
            return Ask(delegate { UnregisterHotKey(ui.Handle, DeckId); return vk == 0 || RegisterHotKey(ui.Handle, DeckId, (mods & 7) | 0x4000u, vk); });
        }

        // set: "действие:модификаторы:код;…". Возвращает действия, клавиши которых занял кто-то другой
        public static string SetKeys(string set)
        {
            if (ui == null && set.Length == 0) return "";
            return Ask(delegate
            {
                foreach (int id in keys.Keys) UnregisterHotKey(ui.Handle, id);
                keys.Clear();
                var busy = new List<string>(); int n = 1;
                foreach (string one in set.Split(';'))
                {
                    string[] p = one.Split(':'); uint mods, vk;
                    if (p.Length != 3 || p[0].Length > 24 || !uint.TryParse(p[1], out mods) || !uint.TryParse(p[2], out vk) || vk == 0 || vk > 254 || keys.Count >= 24) continue;
                    // Громкость можно держать зажатой, остальное срабатывает один раз
                    if (RegisterHotKey(ui.Handle, n, (mods & 7) | (p[0].StartsWith("vol") ? 0u : 0x4000u), vk)) keys[n] = p[0]; else busy.Add(p[0]);
                    n++;
                }
                return string.Join(",", busy.ToArray());
            });
        }

        // ----- короткая подсказка сверху экрана -----
        static Layer tip; static Bitmap tipBmp; static System.Windows.Forms.Timer tipTimer; static int tipStart;

        public static void Flash(string text)
        {
            if (string.IsNullOrEmpty(text)) return;
            if (text.Length > 120) text = text.Substring(0, 119) + "…";
            Do(delegate
            {
                if (tip == null)
                {
                    tip = new Layer(); tip.Show();
                    tipTimer = new System.Windows.Forms.Timer { Interval = 16 };
                    tipTimer.Tick += delegate { TipFrame(); };
                }
                var scr = Screen.PrimaryScreen.Bounds;
                float k = scr.Height / 1080f, em = 19 * k, h;
                int w = (int)(520 * k), pad = (int)(22 * k);
                using (var fam = Ink.Family(""))
                using (var p = Ink.Fit(text, fam, true, em, em * 0.8f, w - pad * 2, 0, out h))
                {
                    var b = p.GetBounds();
                    var bmp = new Bitmap(w, (int)(h + pad * 1.3f) + 2, PixelFormat.Format32bppPArgb);
                    using (var g = Ink.Open(bmp))
                    {
                        float bw = Math.Min(w - 2, b.Width + pad * 2);
                        using (var plate = Ink.Round(new RectangleF((w - bw) / 2, 1, bw, bmp.Height - 2), bmp.Height / 2f))
                        using (var br = new SolidBrush(Color.FromArgb(232, 18, 18, 20))) g.FillPath(br, plate);
                        using (var m = new Matrix()) { m.Translate(w / 2f - (b.X + b.Width / 2), bmp.Height / 2f - (b.Y + b.Height / 2)); p.Transform(m); }
                        using (var br = new SolidBrush(Color.White)) g.FillPath(br, p);
                    }
                    if (tipBmp != null) tipBmp.Dispose();
                    tipBmp = bmp;
                }
                bool shown = tipTimer.Enabled && Environment.TickCount - tipStart < 1600;
                tipStart = Environment.TickCount - (shown ? 160 : 0);
                tip.Raise(); tipTimer.Start(); TipFrame();
            });
        }
        static void TipFrame()
        {
            int t = Environment.TickCount - tipStart; float a = t < 160 ? t / 160f : t < 1700 ? 1f : 1f - (t - 1700) / 260f;
            var scr = Screen.PrimaryScreen.Bounds;
            if (a <= 0) { tipTimer.Stop(); a = 0; }
            tip.Draw(tipBmp, new Point(scr.X + (scr.Width - tipBmp.Width) / 2, scr.Y + (int)(scr.Height * (Pill.Shown && Pill.AtCenter ? 0.105f : 0.045f)) - (int)((1 - Math.Max(0, a)) * 8)), (byte)(255 * a));
            tipTimer.Interval = t > 200 && t < 1650 ? 60 : 16;
        }

        // ----- текст песни -----
        static volatile OverlayStyle style = new OverlayStyle();
        static Layer win;
        static System.Windows.Forms.Timer next, frame, watch;
        static List<Line> lines = new List<Line>();
        static string title = "";
        static int basePos, baseTick; static bool playing; static double rate = 1;
        static int shownIdx = -3; static string shownKey = "";
        static Pic cur, prev; static int fadeAt; static bool hidden = true, moving; static int movingTill;
        static PointF center; static bool hasPos;

        public static bool OverlayOn { get { return style.On; } }
        public static bool Moving { get { return moving; } }

        static int Pos() { return playing ? basePos + (int)((Environment.TickCount - baseTick) * rate) : basePos; }

        public static void SetStyle(Dictionary<string, string> q)
        {
            var s = OverlayStyle.Parse(q, style);
            style = s;
            if (!s.On && win == null) return;
            Do(delegate { Ensure(); if (!s.On) EndMove(); shownKey = ""; Step(); });
        }

        // Текст целиком: «миллисекунды \t строка \t перевод» построчно
        public static void SetSong(string name, string body)
        {
            var l = new List<Line>();
            foreach (string raw in body.Split('\n'))
            {
                string[] p = raw.TrimEnd('\r').Split('\t'); int t;
                if (p.Length < 2 || !int.TryParse(p[0], out t) || l.Count > 2000) continue;
                l.Add(new Line { T = t, Text = Clip(p[1]), Sub = p.Length > 2 ? Clip(p[2]) : "" });
            }
            l.Sort((a, b) => a.T.CompareTo(b.T));
            if (win == null && !style.On) { lines = l; title = name; return; }
            Do(delegate { lines = l; title = name; shownKey = ""; Step(); });
        }
        static string Clip(string s) { s = s.Trim(); return s.Length > 300 ? s.Substring(0, 300) : s; }

        public static void Sync2(int pos, bool play, double speed)
        {
            int tick = Environment.TickCount;
            if (win == null && !style.On) { basePos = pos; baseTick = tick; playing = play; rate = speed; return; }
            Do(delegate { basePos = pos; baseTick = tick; playing = play; rate = speed; Step(); });
        }

        public static void Move(bool on) { Do(delegate { Ensure(); if (on) { moving = true; movingTill = Environment.TickCount + 120000; win.SetMovable(true); shownKey = ""; Step(); } else EndMove(); }); }
        static void EndMove() { if (!moving) return; moving = false; win.SetMovable(false); shownKey = ""; Step(); Signals.Push("overlay:placed"); }
        public static void ResetPos() { try { File.Delete(PosFile); } catch { } Do(delegate { hasPos = false; shownKey = ""; if (win != null) Step(); }); }

        static void Ensure()
        {
            if (win != null) return;
            try
            {
                string[] p = Program.ReadText(PosFile).Split(' '); int x, y;
                if (p.Length == 2 && int.TryParse(p[0], out x) && int.TryParse(p[1], out y)) { center = new PointF(x, y); hasPos = true; }
            }
            catch { }
            win = new Layer(); win.Show();
            win.Moved = delegate
            {
                center = new PointF(win.Left + win.Width / 2f, win.Top + (cur != null ? cur.Mid : win.Height / 2)); hasPos = true;
                try { File.WriteAllText(PosFile, (int)center.X + " " + (int)center.Y); } catch { }
                movingTill = Environment.TickCount + 120000; shownKey = ""; Step();
            };
            win.RightClick = EndMove;
            next = new System.Windows.Forms.Timer(); next.Tick += delegate { next.Stop(); Step(); };
            frame = new System.Windows.Forms.Timer { Interval = 15 }; frame.Tick += delegate { Frame(); };
            watch = new System.Windows.Forms.Timer { Interval = 700 }; watch.Tick += delegate { if (moving && Environment.TickCount - movingTill > 0) EndMove(); Step(); if (!hidden) win.Raise(); };
        }

        static Screen Where() { return hasPos ? Screen.FromPoint(Point.Round(center)) : Screen.PrimaryScreen; }

        static bool ShouldHide()
        {
            if (moving) return false;
            if (!style.On || lines.Count == 0) return true;
            if (!playing && style.HidePaused) return true;
            if (Covered()) return true;
            if (style.HideInSpotify && Spotify.IsForeground()) return true;
            return Spotify.Root() == null;
        }

        // Решает, что показать сейчас, и назначает следующий шаг
        static void Step()
        {
            if (win == null) return;
            watch.Enabled = style.On || moving;
            next.Stop();
            int pos = Pos(), i = -1;
            for (int lo = 0, hi = lines.Count - 1; lo <= hi;) { int mid = (lo + hi) / 2; if (lines[mid].T <= pos) { i = mid; lo = mid + 1; } else hi = mid - 1; }
            bool hide = ShouldHide();
            string main, sub, after;
            if (moving) { main = Lang.T("Drag the text here", "Перетащите текст сюда"); sub = Lang.T("Right-click when done", "Закончить: правая кнопка мыши"); after = ""; }
            else if (hide) { main = sub = after = ""; }
            else
            {
                main = i >= 0 ? lines[i].Text : title; sub = i >= 0 && style.Sub ? lines[i].Sub : "";
                after = style.Next && i + 1 < lines.Count ? lines[i + 1].Text : "";
                if (i >= 0 && main.Length == 0) after = "";   // проигрыш: экран чистый
            }
            string key = main + "\n" + sub + "\n" + after + "\n" + (moving ? "m" : "");
            if (key != shownKey || i != shownIdx)
            {
                if (key != shownKey) { shownKey = key; Show(Render(main, sub, after)); }
                shownIdx = i;
            }
            if (playing && !hide && i + 1 < lines.Count) { next.Interval = Math.Max(10, Math.Min(60000, (int)((lines[i + 1].T - pos) / rate) + 1)); next.Start(); }
        }

        static Pic Render(string main, string sub, string after)
        {
            if (main.Length == 0 && after.Length == 0) return null;
            var area = Where().Bounds;
            float k = area.Height / 1080f, em = style.Size * k;
            int w = (int)Math.Min(area.Width * 0.82f, em * 34), pad = (int)(em * 0.7f);
            using (var fam = Ink.Family(style.Font))
            {
                float y = pad * 0.6f, h1 = 0, h2 = 0, h3 = 0;
                GraphicsPath a = null, b = null, c = null;
                if (main.Length > 0) { a = Ink.Fit(main, fam, true, em, em * 0.72f, w - pad * 2, y, out h1); y += h1 * 1.04f; }
                if (sub.Length > 0) { b = Ink.Fit(sub, fam, false, em * 0.6f, em * 0.5f, w - pad * 2, y, out h2); y += h2 * 1.1f; }
                if (after.Length > 0) { c = Ink.Fit(after, fam, true, em * 0.58f, em * 0.44f, w - pad * 2, y + em * 0.1f, out h3); y += h3 + em * 0.1f; }
                var bmp = new Bitmap(w, (int)(y + pad * 0.6f), PixelFormat.Format32bppPArgb);
                using (var g = Ink.Open(bmp))
                {
                    if (style.Plate || moving)
                    {
                        float bw = 0; foreach (var p in new[] { a, b, c }) if (p != null) bw = Math.Max(bw, p.GetBounds().Width);
                        bw = Math.Min(w - 2, bw + pad * 2.2f);
                        using (var r = Ink.Round(new RectangleF((w - bw) / 2, 1, bw, bmp.Height - 2), em * 0.55f))
                        using (var br = new SolidBrush(Color.FromArgb(moving ? 215 : 168, 14, 14, 16))) g.FillPath(br, r);
                    }
                    using (var m = new Matrix())
                    {
                        m.Translate(pad, 0);
                        foreach (var p in new[] { a, b, c }) if (p != null) p.Transform(m);
                    }
                    if (a != null) Ink.Paint(g, a, style.Color, em);
                    if (b != null) Ink.Paint(g, b, Color.FromArgb(225, 255, 255, 255), em * 0.6f);
                    if (c != null) Ink.Paint(g, c, Color.FromArgb(135, 255, 255, 255), em * 0.58f);
                }
                foreach (var p in new[] { a, b, c }) if (p != null) p.Dispose();
                return new Pic { B = bmp, Mid = (int)(pad * 0.6f + (h1 > 0 ? h1 : em) / 2) };
            }
        }

        static void Show(Pic pic)
        {
            if (prev != null) prev.B.Dispose();
            prev = cur; cur = pic;
            fadeAt = Environment.TickCount;
            if (cur != null) hidden = false;
            frame.Start(); Frame();
        }

        static void Frame()
        {
            float t = moving ? 1f : Math.Min(1f, (Environment.TickCount - fadeAt) / 240f), e = 1 - (1 - t) * (1 - t) * (1 - t);
            Pic a = t < 1f ? prev : null, b = cur;
            int w = Math.Max(a != null ? a.B.Width : 0, b != null ? b.B.Width : 0), mid = Math.Max(a != null ? a.Mid : 0, b != null ? b.Mid : 0);
            int h = Math.Max(a != null ? mid - a.Mid + a.B.Height : 0, b != null ? mid - b.Mid + b.B.Height : 0);
            if (w == 0) { w = h = 1; }   // строка погасла: пустое окно
            var area = Where().Bounds;
            var c = hasPos ? center : new PointF(area.X + area.Width / 2f, area.Y + area.Height * 0.85f);
            using (var bmp = new Bitmap(w, h, PixelFormat.Format32bppPArgb))
            {
                using (var g = Graphics.FromImage(bmp))
                {
                    if (a != null) Ink.Blit(g, a.B, 1 - e, mid - a.Mid - (int)(e * h * 0.05f), (w - a.B.Width) / 2);
                    if (b != null && t < 1f) Ink.Blit(g, b.B, e, mid - b.Mid + (int)((1 - e) * h * 0.07f), (w - b.B.Width) / 2);
                    else if (b != null) g.DrawImageUnscaled(b.B, (w - b.B.Width) / 2, mid - b.Mid);
                }
                int x = (int)Math.Max(area.Left, Math.Min(area.Right - w, c.X - w / 2f)), y = (int)Math.Max(area.Top, Math.Min(area.Bottom - h, c.Y - mid));
                win.Draw(bmp, new Point(x, y), 255);
            }
            if (t >= 1f)
            {
                frame.Stop();
                if (prev != null) { prev.B.Dispose(); prev = null; }
                if (cur == null) hidden = true;
            }
        }
    }

    // ---------- Живой звук для полосок ----------
    // Слушает только Spotify и только пока плашка на экране и играет музыка. Ничего не записывает:
    // в памяти лежат последние 43 мс, из них считается громкость пяти полос от баса до высоких.
    static class Ears
    {
        const int Rate = 24000, N = 1024;
        static readonly float[] Edge = { 40, 120, 320, 950, 3000, 9500 };
        static readonly object Sync = new object();
        static readonly float[] ring = new float[N]; static int head, lastData;
        static readonly AutoResetEvent wake = new AutoResetEvent(false), pull = new AutoResetEvent(false);
        public static void Pull() { pull.Set(); }
        static Thread thread; static volatile bool want, live;
        static readonly float[] re = new float[N], im = new float[N], win = Window();
        static readonly float[] top = { -60, -60, -60, -60, -60 }, low = { -80, -80, -80, -80, -80 };

        // Слышим ли Spotify. На старых Windows 10 такого захвата нет: тогда полоски идут по данным страницы
        public static bool Live { get { return live; } }

        public static void Listen(bool on)
        {
            if (on == want) return;
            want = on;
            if (!on) return;
            if (thread == null) { thread = new Thread(Loop, 256 * 1024) { IsBackground = true, Name = "ears" }; thread.Start(); }
            wake.Set();
        }

        static void Loop()
        {
            string told = "";
            while (true)
            {
                if (!want) { wake.WaitOne(); continue; }
                try { Capture(); }
                catch (Exception e) { if (e.Message != told) Program.Log("полоски: " + (told = e.Message)); }
                live = false;
                if (want) Thread.Sleep(3000);
            }
        }

        static void Capture()
        {
            var root = Spotify.Root(); if (root == null) return;
            IAudioClient cap = null; IntPtr fmt = Audio.FloatFormat(Rate); var ev = new AutoResetEvent(false);
            try
            {
                cap = Audio.ProcessLoopback((uint)root.Id);
                Audio.Check(cap.Initialize(0, Audio.STREAMFLAGS_LOOPBACK | Audio.STREAMFLAGS_EVENTCALLBACK | Audio.STREAMFLAGS_AUTOCONVERTPCM | Audio.STREAMFLAGS_SRC_DEFAULT_QUALITY, 1000000, 0, fmt, IntPtr.Zero), "формат");
                Audio.Check(cap.SetEventHandle(ev.SafeWaitHandle.DangerousGetHandle()), "событие");
                object o; Guid g = Audio.IID_IAudioCaptureClient; Audio.Check(cap.GetService(ref g, out o), "буфер");
                var cc = (IAudioCaptureClient)o; var buf = new float[Rate / 5];
                Audio.Check(cap.Start(), "старт");
                live = true;
                int idle = 0;
                while (idle < 15 && !root.HasExited)          // после паузы держим захват ещё 3 с: песню могут сразу вернуть
                {
                    pull.WaitOne(200); if (want)   // будит плашка, когда ей нужен свежий звук
                        idle = 0; else { idle++; Thread.Sleep(200); }
                    // Усилитель убавляет Spotify в микшере в тысячу раз, возвращаем уровень
                    float k = Program.Boosting ? 0.5f / Spotify.DuckLevel : 0.5f; uint next;
                    while (cc.GetNextPacketSize(out next) >= 0 && next > 0)
                    {
                        IntPtr data; uint frames, flags; ulong a, b;
                        Audio.Check(cc.GetBuffer(out data, out frames, out flags, out a, out b), "чтение");
                        int n = (int)frames; if (buf.Length < n * 2) buf = new float[n * 2];
                        if ((flags & Audio.BUFFERFLAGS_SILENT) != 0) Array.Clear(buf, 0, n * 2); else Marshal.Copy(data, buf, 0, n * 2);
                        cc.ReleaseBuffer(frames);
                        lock (Sync)
                        {
                            for (int i = 0; i < n; i++) { ring[head] = (buf[2 * i] + buf[2 * i + 1]) * k; head = (head + 1) % N; }
                            lastData = Environment.TickCount;
                        }
                    }
                }
            }
            finally { live = false; if (cap != null) { cap.Stop(); Marshal.ReleaseComObject(cap); } Marshal.FreeHGlobal(fmt); ev.Dispose(); }
        }

        static readonly float[] Cos = Wave(true), Sin = Wave(false);
        static float[] Wave(bool cos) { var w = new float[N / 2]; for (int i = 0; i < w.Length; i++) { double a = -2 * Math.PI * i / N; w[i] = (float)(cos ? Math.Cos(a) : Math.Sin(a)); } return w; }
        static float[] Window() { var w = new float[N]; for (int i = 0; i < N; i++) w[i] = (float)(0.5 - 0.5 * Math.Cos(2 * Math.PI * i / (N - 1))); return w; }

        // Уровни полос 0..1. Каждая полоса меряется по своим недавним громким и тихим местам,
        // поэтому двигается и в тихой песне, и в плотно сжатой
        public static void Read(float[] to, float dt)
        {
            lock (Sync)
            {
                bool quiet = Environment.TickCount - lastData > 150;
                for (int i = 0; i < N; i++) { re[i] = quiet ? 0 : ring[(head + i) % N] * win[i]; im[i] = 0; }
            }
            Fft(re, im);
            for (int b = 0; b < 5; b++)
            {
                int from = (int)Math.Round(Edge[b] * N / Rate), till = (int)Math.Round(Edge[b + 1] * N / Rate); double s = 1e-12;
                for (int i = from; i < till; i++) s += re[i] * re[i] + im[i] * im[i];
                float db = (float)(10 * Math.Log10(s / (N * 32.0)));
                if (db < -70) { to[b] = 0; continue; }
                top[b] = db > top[b] ? db : top[b] - 2.5f * dt;
                low[b] = db < low[b] ? low[b] + (db - low[b]) * Math.Min(1, dt * 12) : low[b] + 5f * dt;
                low[b] = Math.Max(top[b] - 26, Math.Min(top[b] - 9, low[b]));
                float v = Math.Max(0, Math.Min(1, (db - low[b]) / (top[b] - low[b])));
                to[b] = v * (0.45f + 0.55f * v);
            }
        }

        static void Fft(float[] x, float[] y)
        {
            for (int i = 1, j = 0; i < N; i++)
            {
                int bit = N >> 1; for (; (j & bit) != 0; bit >>= 1) j ^= bit; j ^= bit;
                if (i < j) { float t = x[i]; x[i] = x[j]; x[j] = t; t = y[i]; y[i] = y[j]; y[j] = t; }
            }
            for (int len = 2; len <= N; len <<= 1)
            {
                for (int i = 0; i < N; i += len)
                {
                    for (int k = 0, step = N / len; k < len / 2; k++)
                    {
                        float cr = Cos[k * step], ci = Sin[k * step];
                        int p = i + k, q = p + len / 2; float ur = x[p], ui = y[p], vr = x[q] * cr - y[q] * ci, vi = x[q] * ci + y[q] * cr;
                        x[p] = ur + vr; y[p] = ui + vi; x[q] = ur - vr; y[q] = ui - vi;
                    }
                }
            }
        }
    }

    // ---------- Плашка с песней ----------
    // Свой плагин и своё окно. Пока мышь над плашкой, вместо полосок звука видны три кнопки.
    // Тень вокруг щелчков не ловит: над ней окно на время пропускает мышь насквозь.
    static class Pill
    {
        const int LevelRate = 6;                     // кадров громкости в секунду, по пять полосок в каждом
        const float PW = 332, PH = 68, PM = 16;      // размер плашки и запас под тень
        static readonly float[] BtnX = { PW - 104, PW - 69, PW - 34 };
        static readonly string[] BtnDo = { "prev", "play", "next" };

        static volatile bool on;
        static bool buttons = true, hidePaused, hideInSpotify; static string at = "center";
        static Layer win; static System.Windows.Forms.Timer watch;
        // Кадры идут в такт экрану: DwmFlush отпускает поток, когда Windows показала очередной кадр
        [DllImport("dwmapi.dll")] static extern int DwmFlush();
        static readonly ManualResetEvent run = new ManualResetEvent(false); static Thread pump; static int waiting;
        static readonly float[] now5 = new float[5], bar5 = new float[5];
        static readonly int[] Order = { 2, 1, 0, 3, 4 };   // бас посередине
        static Bitmap plate, frame, cover; static Layer.Canvas canvas; static bool calm;   // calm: кадр уже собран без кнопок, меняются только полоски
        static int playAt;
        static byte[] levels = new byte[0];
        static string title = "", artist = "", key = "";
        static int basePos, baseTick; static bool playing; static double rate = 1;
        static Func<Point> Mouse = delegate { return Control.MousePosition; };
        static Rectangle area; static int[] under, strip; static readonly int[] drawn = new int[5]; static int beat; static float beatDt;
        static float alpha, hover, press; static bool want, over; static int btn = -1; static Point where;

        public static bool On { get { return on; } }
        public static bool Shown { get { return alpha > 0; } }
        public static bool AtCenter { get { return at == "center"; } }

        static int Pos() { return playing ? basePos + (int)((Environment.TickCount - baseTick) * rate) : basePos; }

        public static void Set(Dictionary<string, string> q)
        {
            string v; bool now = q.TryGetValue("on", out v) && v == "1";
            if (!now && !on) return;
            on = now;
            Stage.Do(delegate
            {
                if (q.TryGetValue("at", out v)) at = v == "left" || v == "right" ? v : "center";
                if (q.TryGetValue("buttons", out v)) buttons = v == "1";
                if (q.TryGetValue("paused", out v)) hidePaused = v == "1";
                if (q.TryGetValue("inspotify", out v)) hideInSpotify = v == "1";
                Step();
            });
        }

        // Четыре строки: название, исполнитель, обложка (JPEG в base64), громкость полосок цифрами 0–9
        public static void Song(string body)
        {
            if (!on) return;
            string[] p = body.Split('\n');
            Bitmap art = null;
            if (p.Length > 2 && p[2].Length > 100)
                try { using (var m = new MemoryStream(Convert.FromBase64String(p[2].Trim()))) using (var i = Image.FromStream(m)) if (i.Width <= 1024 && i.Height <= 1024) art = new Bitmap(i); } catch { }
            var l = new byte[p.Length > 3 ? Math.Min(p[3].Length, 200000) : 0];
            for (int i = 0; i < l.Length; i++) l[i] = (byte)Math.Max(0, Math.Min(9, p[3][i] - '0'));
            string t = Clip(p[0]), a = p.Length > 1 ? Clip(p[1]) : "";
            Stage.Do(delegate
            {
                if (cover != null) cover.Dispose();
                cover = art; levels = l; title = t; artist = a; key = "";
                Step();
            });
        }
        static string Clip(string s) { s = s.Trim(); return s.Length > 300 ? s.Substring(0, 300) : s; }

        public static void Sync(int pos, bool play, double speed)
        {
            if (!on) return;
            int now = Environment.TickCount;
            Stage.Do(delegate { basePos = pos; baseTick = now; if (play == playing || now - playAt > 1200) playing = play; rate = speed; Step(); });
        }

        static void Step()
        {
            if (watch == null)
            {
                if (!on) return;
                watch = new System.Windows.Forms.Timer { Interval = 700 };
                watch.Tick += delegate { Step(); if (alpha > 0) win.Raise(); };
            }
            watch.Enabled = on;
            // Паузу могли нажать на самой плашке: пока мышь на ней, она не прячется
            want = on && title.Length > 0 && !(hidePaused && !playing && !over) && !(hideInSpotify && Spotify.IsForeground()) && !Stage.Covered() && Spotify.Root() != null;
            if (!want && alpha <= 0) return;
            if (win == null)
            {
                win = new Layer(); win.Show();
                win.Hit = Wake;
                win.MouseDown += delegate (object s, MouseEventArgs e) { if (e.Button == MouseButtons.Left) Click(); };
                pump = new Thread(Pump, 256 * 1024) { IsBackground = true, Name = "pill" }; pump.Start();
            }
            area = Screen.PrimaryScreen.Bounds;
            string k = title + "\n" + artist + "\n" + area;
            if (want && k != key)
            {
                key = k; float s = area.Height / 1080f;
                if (plate != null) plate.Dispose();
                if (canvas != null) canvas.Dispose();
                plate = Plate(cover, s);
                canvas = new Layer.Canvas(plate.Width, plate.Height); frame = canvas.B; calm = false; under = null;
            }
            Wake();
        }

        static void Wake() { if (pump != null && frame != null && !run.WaitOne(0)) { clock.Restart(); run.Set(); } }

        static readonly Stopwatch clock = new Stopwatch(), pace = Stopwatch.StartNew();
        static void Pump()
        {
            while (true)
            {
                run.WaitOne();
                bool ok = false; try { ok = DwmFlush() >= 0; } catch { }
                if (!ok) Thread.Sleep(15);
                if (pace.Elapsed.TotalMilliseconds < 11) continue;      // на экранах 120 Гц и выше хватает каждого второго кадра
                pace.Restart();
                if (Interlocked.Exchange(ref waiting, 1) == 0) Stage.Do(delegate { waiting = 0; if (run.WaitOne(0)) Frame(); });
            }
        }

        static bool Inside(float x, float y)   // координаты от угла самой плашки
        {
            float r = PH / 2, cx = Math.Max(r, Math.Min(PW - r, x)), dx = x - cx, dy = y - r;
            return dx * dx + dy * dy <= r * r;
        }
        static int ButtonAt(float x) { for (int i = 0; i < 3; i++) if (Math.Abs(x - BtnX[i]) <= 17.5f) return i; return -1; }

        static void Click()
        {
            if (!over) return;
            float k = Screen.PrimaryScreen.Bounds.Height / 1080f;
            int b = ButtonAt((Mouse().X - where.X) / k - PM);
            if (b < 0) { if (Deck.On) Deck.Toggle(); return; }   // щелчок мимо кнопок открывает игровую панель
            btn = b; press = 1;
            if (b == 1) { int now = Pos(); basePos = now; baseTick = playAt = Environment.TickCount; playing = !playing; }   // не ждём ответа страницы
            Signals.Push("pill:" + BtnDo[b] + (b == 1 ? playing ? ":1" : ":0" : ""));
            Wake();
        }

        static float To(float v, float target, float step) { return v < target ? Math.Min(target, v + step) : Math.Max(target, v - step); }

        static void Frame()
        {
            float dt = Math.Min(100, (float)clock.Elapsed.TotalMilliseconds); clock.Restart();
            float k = area.Height / 1080f, was = alpha;
            alpha = To(alpha, want ? 1 : 0, dt / 260f);
            float e = 1 - (1 - alpha) * (1 - alpha);
            int x = at == "left" ? area.Left + (int)(10 * k) : at == "right" ? area.Right - frame.Width - (int)(10 * k) : area.Left + (area.Width - frame.Width) / 2;
            where = new Point(x, area.Top + (int)(2 * k) - (int)((1 - e) * 14 * k));

            var m = Mouse();
            bool near = buttons && want && new Rectangle(where, frame.Size).Contains(m);
            float mx = (m.X - where.X) / k - PM, my = (m.Y - where.Y) / k - PM;
            over = near && Inside(mx, my);
            btn = over ? ButtonAt(mx) : -1;
            win.SetThrough(!buttons || !want || (near && !over));
            var cur = btn >= 0 || (over && Deck.On) ? Cursors.Hand : Cursors.Default; if (win.Cursor != cur) win.Cursor = cur;
            hover = To(hover, over ? 1 : 0, dt / 160f); press = To(press, 0, dt / 220f);

            bool rest = Levels(dt / 1000f);
            if (calm && hover <= 0 && alpha >= 1 && was >= 1) FastBars(k);
            else { Compose(k); win.Draw(canvas, where, (byte)(255 * e)); }

            // Стоящей плашке не нужен ни один кадр
            bool moves = (alpha > 0 && alpha < 1) || (hover > 0 && hover < 1) || press > 0;
            if (alpha <= 0 || (!moves && !near && !playing && rest)) { run.Reset(); Ears.Listen(false); }
        }

        static void Compose(float k)
        {
            bool all = !(calm && hover <= 0); float h = hover * hover * (3 - 2 * hover);
            using (var g = Graphics.FromImage(frame))
            {
                if (calm && hover <= 0) g.SetClip(new Rectangle((int)((PM + PW - 60) * k), (int)((PM + 14) * k), (int)(44 * k), (int)(40 * k)));
                calm = hover <= 0;
                g.CompositingMode = CompositingMode.SourceCopy; g.DrawImageUnscaled(plate, 0, 0);
                g.CompositingMode = CompositingMode.SourceOver; g.SmoothingMode = SmoothingMode.AntiAlias; g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                if (h < 1) Bars(g, k, 1 - h);
                if (h > 0) Buttons(g, k, h);
                g.Flush(FlushIntention.Sync);
            }
            if (!all) return;
            float w = (PW - 72 - (h > 0.35f ? 128 : 68)) * k, x = (PM + 72) * k, y = PM * k;
            Crisp.Draw(canvas, title, 15 * k, true, Color.FromArgb(255, 242, 245, 250), new RectangleF(x, y + (artist.Length > 0 ? 12 : 22) * k, w, 24 * k), 0, false);
            Crisp.Draw(canvas, artist, 13 * k, false, Color.FromArgb(158, 242, 245, 250), new RectangleF(x, y + 34 * k, w, 20 * k), 0, false);
        }

        // Куда полоскам прийти и плавный ход туда: вверх быстро, вниз мягче. true — все улеглись
        static bool Levels(float dt)
        {
            Ears.Listen(want && playing);
            // Звук слушаем через кадр, а полоски плавно идут к новым уровням в каждом
            if (playing && Ears.Live) { beatDt += dt; if ((++beat & 1) != 0) Ears.Pull(); else { Ears.Read(now5, beatDt); beatDt = 0; } }
            else
            {
                float f = Pos() / 1000f * LevelRate; int i = Math.Max(0, (int)f), n = levels.Length / 5; float t = f - i;
                for (int b = 0; b < 5; b++) now5[b] = !playing || i + 1 >= n ? 0 : (levels[i * 5 + b] * (1 - t) + levels[(i + 1) * 5 + b] * t) / 9f;
            }
            bool rest = true;
            for (int b = 0; b < 5; b++)
            {
                float d = now5[b] - bar5[b]; bar5[b] += d * (1 - (float)Math.Exp(-dt / (d > 0 ? 0.028f : 0.11f)));
                if (bar5[b] > 0.004f) rest = false; else if (now5[b] <= 0) bar5[b] = 0;
            }
            return rest;
        }

        // Почти всегда меняются только полоски. Их пять, поэтому точки считаем сами, без GDI+,
        // и отдаём Windows один маленький прямоугольник. Не сдвинулись — кадра нет совсем
        static void FastBars(float k)
        {
            var box = new Rectangle((int)((PM + PW - 60) * k), (int)((PM + 14) * k), (int)(44 * k), (int)(40 * k)); int w = box.Width, h = box.Height;
            bool same = under != null;
            for (int b = 0; b < 5; b++) { int q = (int)((4.5f + 29.5f * bar5[Order[b]]) * k * 8); if (q != drawn[b]) { drawn[b] = q; same = false; } }
            if (same) return;
            if (under == null || under.Length != w * h)
            {
                under = new int[w * h]; strip = new int[w * h];
                var d = plate.LockBits(box, ImageLockMode.ReadOnly, PixelFormat.Format32bppPArgb);
                try { for (int y = 0; y < h; y++) Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), under, y * w, w); } finally { plate.UnlockBits(d); }
            }
            Array.Copy(under, strip, strip.Length);
            float r = 1.9f * k, my = (PM + PH / 2) * k - box.Y;
            for (int b = 0; b < 5; b++)
            {
                float cx = (PM + PW - 57 + b * 7.4f) * k + r - box.X, half = Math.Max(0, drawn[b] / 16f - r);
                int x0 = Math.Max(0, (int)(cx - r - 1)), x1 = Math.Min(w - 1, (int)(cx + r + 1)), y0 = Math.Max(0, (int)(my - half - r - 1)), y1 = Math.Min(h - 1, (int)(my + half + r + 1));
                for (int y = y0; y <= y1; y++)
                {
                    float dy = Math.Max(0, Math.Abs(y + 0.5f - my) - half);
                    for (int x = x0; x <= x1; x++)
                    {
                        float dx = x + 0.5f - cx, a = r + 0.5f - (float)Math.Sqrt(dx * dx + dy * dy);
                        if (a <= 0) continue; if (a > 1) a = 1; a *= 236 / 255f;
                        int o = strip[y * w + x], R = (int)(242 * a + ((o >> 16) & 255) * (1 - a)), G = (int)(245 * a + ((o >> 8) & 255) * (1 - a)), B = (int)(250 * a + (o & 255) * (1 - a));
                        strip[y * w + x] = unchecked((int)0xFF000000) | R << 16 | G << 8 | B;
                    }
                }
            }
            for (int y = 0; y < h; y++) Marshal.Copy(strip, y * w, new IntPtr(canvas.Bits.ToInt64() + ((long)(box.Y + y) * canvas.B.Width + box.X) * 4), w);
            win.DrawPart(canvas, box);
        }

        static void Bars(Graphics g, float k, float a)
        {
            using (var br = new SolidBrush(Color.FromArgb((int)(236 * a), 242, 245, 250)))
                for (int b = 0; b < 5; b++)
                {
                    float h = (4.5f + 29.5f * bar5[Order[b]]) * k, x = (PM + PW - 57 + b * 7.4f) * k;
                    using (var r = Ink.Round(new RectangleF(x, (PM + PH / 2) * k - h / 2, 3.8f * k, h), 1.9f * k)) g.FillPath(br, r);
                }
        }

        static void Buttons(Graphics g, float k, float a)
        {
            for (int i = 0; i < 3; i++)
            {
                var st = g.Save();
                g.TranslateTransform((PM + BtnX[i]) * k, (PM + PH / 2) * k);
                float s = k * (0.86f + 0.14f * a) * (i == btn ? 1 - 0.1f * press : 1); g.ScaleTransform(s, s);
                if (i == btn) using (var br = new SolidBrush(Color.FromArgb((int)((30 + 40 * press) * a), 255, 255, 255))) g.FillEllipse(br, -17, -17, 34, 34);
                using (var br = new SolidBrush(Color.FromArgb((int)((i == btn || i == 1 ? 245 : 190) * a), 242, 245, 250)))
                using (var pen = new Pen(br, 2.4f) { LineJoin = LineJoin.Round })
                using (var p = new GraphicsPath { FillMode = FillMode.Winding })
                {
                    if (i == 1 && playing)
                    {
                        using (var l = Ink.Round(new RectangleF(-6.6f, -8, 4.6f, 16), 1.5f)) g.FillPath(br, l);
                        using (var r = Ink.Round(new RectangleF(2, -8, 4.6f, 16), 1.5f)) g.FillPath(br, r);
                    }
                    else if (i == 1) { p.AddPolygon(new[] { new PointF(-4.4f, -7), new PointF(7.4f, 0), new PointF(-4.4f, 7) }); g.FillPath(br, p); g.DrawPath(pen, p); }
                    else
                    {
                        if (i == 0) g.ScaleTransform(-1, 1);
                        p.AddPolygon(new[] { new PointF(-5.6f, -5), new PointF(2.6f, 0), new PointF(-5.6f, 5) }); g.FillPath(br, p); g.DrawPath(pen, p);
                        using (var r = Ink.Round(new RectangleF(5, -6.2f, 2.6f, 12.4f), 1.2f)) g.FillPath(br, r);
                    }
                }
                g.Restore(st);
            }
        }

        static Bitmap Blank(float k) { return new Bitmap((int)Math.Ceiling((PW + PM * 2) * k), (int)Math.Ceiling((PH + PM * 2) * k), PixelFormat.Format32bppPArgb); }

        static Bitmap Plate(Bitmap art, float k)
        {
            var bmp = Blank(k);
            using (var g = Ink.Open(bmp))
            {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                var box = new RectangleF(PM * k, PM * k, PW * k, PH * k);
                for (int i = 12; i >= 1; i--)
                    using (var p = Ink.Round(new RectangleF(box.X - i * k, box.Y - i * k + 3 * k, box.Width + 2 * i * k, box.Height + 2 * i * k), box.Height / 2 + i * k))
                    using (var br = new SolidBrush(Color.FromArgb(5, 0, 0, 0))) g.FillPath(br, p);
                using (var p = Ink.Round(box, box.Height / 2))
                {
                    using (var br = new LinearGradientBrush(box, Color.FromArgb(255, 35, 31, 38), Color.FromArgb(255, 28, 26, 32), 90f)) g.FillPath(br, p);
                    using (var br = new LinearGradientBrush(box, Color.White, Color.White, 12f))
                    {
                        br.InterpolationColors = new ColorBlend { Colors = new[] { Color.FromArgb(105, 255, 255, 255), Color.FromArgb(28, 255, 255, 255), Color.FromArgb(62, 255, 255, 255) }, Positions = new[] { 0f, 0.45f, 1f } };
                        using (var pen = new Pen(br, 1.4f * k)) g.DrawPath(pen, p);
                    }
                }
                var c = new RectangleF(box.X + 9 * k, box.Y + 9 * k, 50 * k, 50 * k);
                if (art == null) using (var br = new SolidBrush(Color.FromArgb(255, 58, 53, 64))) g.FillEllipse(br, c);
                else
                    using (var br = new TextureBrush(art, WrapMode.Clamp))
                    {
                        br.TranslateTransform(c.X, c.Y); br.ScaleTransform(c.Width / art.Width, c.Height / art.Height);
                        g.FillEllipse(br, c);
                    }
            }
            return bmp;
        }
    }
}
