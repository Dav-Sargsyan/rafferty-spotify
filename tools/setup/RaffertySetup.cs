// RaffertySetup.exe: установщик Rafferty для Spotify Desktop.
// Внутри — архив релиза rafferty.zip (вшит при сборке: csc /resource:rafferty.zip,rafferty.zip),
// поэтому интернет для установки не нужен. Ставит для текущего пользователя, без прав администратора:
//   %LOCALAPPDATA%\rafferty-spotify  ← dist, bin\rafferty-audio.exe, rafferty.ps1, команда rafferty-spotify
//   HKCU\...\Uninstall\RaffertySpotify ← строка в «Установленных приложениях»
// Дальше всё делает rafferty.ps1 (патч Spotify, аудиомодуль, автозапуск), как и однострочник PowerShell.
//
//   RaffertySetup.exe              окно установки
//   RaffertySetup.exe /uninstall   окно удаления (так его вызывает «Установленные приложения»)
//   RaffertySetup.exe /quiet       тихая установка (без окна, Spotify не закрывается)
//
// C# 5 (.NET Framework 4 csc): без интерполяции строк и ?.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Rafferty Setup")]
[assembly: AssemblyProduct("Rafferty for Spotify")]
[assembly: AssemblyDescription("Rafferty installer for Spotify Desktop")]

namespace Rafferty.Setup
{
    // Русский — в русской Windows, во всех остальных английский
    static class Lang
    {
        static readonly bool Ru = Array.IndexOf(new[] { "ru", "be" }, System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName) >= 0;
        public static string T(string en, string ru) { return Ru ? ru : en; }
    }

    static class Core
    {
        public const string Repo = "Dav-Sargsyan/rafferty-spotify";
        public const string UninstKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\RaffertySpotify";
        public static readonly string Home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "rafferty-spotify");
        public static readonly string SpotifyExe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), @"Spotify\Spotify.exe");
        public static readonly string SetupCopy = Path.Combine(Home, "RaffertySetup.exe");

        public static Stream Package()
        {
            return Assembly.GetExecutingAssembly().GetManifestResourceStream("rafferty.zip");
        }

        public static string PackageVersion()
        {
            try
            {
                using (Stream s = Package())
                using (ZipArchive z = new ZipArchive(s, ZipArchiveMode.Read))
                {
                    foreach (ZipArchiveEntry e in z.Entries)
                    {
                        if (e.FullName.Replace('\\', '/') != "dist/version.txt") continue;
                        using (StreamReader r = new StreamReader(e.Open())) return r.ReadToEnd().Trim();
                    }
                }
            }
            catch { }
            return "?";
        }

        public static string InstalledVersion()
        {
            try { return File.ReadAllText(Path.Combine(Home, @"dist\version.txt")).Trim(); }
            catch { return null; }
        }

        static bool Autostarts()
        {
            using (RegistryKey k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run"))
                return k != null && k.GetValue("RaffertySpotify") != null;
        }

        public static bool SpotifyInstalled() { return File.Exists(SpotifyExe); }

        // Остановить аудиомодуль и вернуть Spotify громкость (при усилении он её приглушает)
        public static void KillAudio()
        {
            bool killed = false;
            // Без этого файла сторож модуля решит, что модуль закрыли случайно, и запустит его снова
            try { if (Directory.Exists(Home)) File.WriteAllText(Path.Combine(Home, "audio.stop"), ""); } catch { }
            foreach (Process p in Process.GetProcessesByName("rafferty-audio"))
            {
                try { p.Kill(); p.WaitForExit(3000); killed = true; } catch { }
            }
            string exe = Path.Combine(Home, "bin", "rafferty-audio.exe");
            if (!killed || !File.Exists(exe)) return;
            try
            {
                ProcessStartInfo si = new ProcessStartInfo(exe, "--restore");
                si.UseShellExecute = false; si.CreateNoWindow = true;
                using (Process r = Process.Start(si)) r.WaitForExit(5000);
            }
            catch { }
        }

        // Распаковка вшитого архива в Home. Каталог dist заменяется целиком.
        public static void Extract()
        {
            Directory.CreateDirectory(Home);
            string dist = Path.Combine(Home, "dist");
            if (Directory.Exists(dist)) Directory.Delete(dist, true);
            string root = Path.GetFullPath(Home).TrimEnd('\\') + "\\";
            using (Stream s = Package())
            using (ZipArchive z = new ZipArchive(s, ZipArchiveMode.Read))
            {
                foreach (ZipArchiveEntry e in z.Entries)
                {
                    string rel = e.FullName.Replace('/', '\\');
                    if (rel.Length == 0 || rel.EndsWith("\\")) continue;
                    string to = Path.GetFullPath(Path.Combine(Home, rel));
                    if (!to.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new Exception(Lang.T("Suspicious path in the archive: ", "Подозрительный путь в архиве: ") + e.FullName);
                    Directory.CreateDirectory(Path.GetDirectoryName(to));
                    for (int i = 0; ; i++)
                    {
                        try { e.ExtractToFile(to, true); break; }
                        catch (IOException)
                        {
                            // Аудиомодуль мог ещё не отпустить свой exe
                            if (i >= 20) throw;
                            KillAudio();
                            Thread.Sleep(250);
                        }
                    }
                }
            }
            File.WriteAllText(Path.Combine(Home, "repo.txt"), Repo, Encoding.ASCII);
        }

        // Команда rafferty-spotify в PATH пользователя
        public static void AddCommand()
        {
            File.WriteAllText(Path.Combine(Home, "rafferty-spotify.cmd"),
                "@echo off\r\npowershell -NoProfile -ExecutionPolicy Bypass -File \"%~dp0rafferty.ps1\" %*\r\n", Encoding.ASCII);
            RegistryValueKind kind;
            string path = ReadUserPath(out kind);
            foreach (string p in path.Split(';')) if (string.Equals(p.Trim().TrimEnd('\\'), Home, StringComparison.OrdinalIgnoreCase)) return;
            WriteUserPath(path.TrimEnd(';') + (path.Length > 0 ? ";" : "") + Home, kind);
        }

        // Path пользователя читаем как есть: иначе ссылки вида %USERPROFILE% в нём превратились бы в обычный текст
        static string ReadUserPath(out RegistryValueKind kind)
        {
            kind = RegistryValueKind.ExpandString;
            using (RegistryKey k = Registry.CurrentUser.OpenSubKey("Environment"))
            {
                if (k == null) return "";
                string v = k.GetValue("Path", null, RegistryValueOptions.DoNotExpandEnvironmentNames) as string;
                if (v == null) return "";
                kind = k.GetValueKind("Path");
                return v;
            }
        }
        static void WriteUserPath(string value, RegistryValueKind kind)
        {
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey("Environment")) k.SetValue("Path", value, kind);
            Environment.SetEnvironmentVariable("RaffertyPathChanged", null, EnvironmentVariableTarget.User);   // оповещает Windows, что Path изменился
        }

        public static void RemoveCommand()
        {
            RegistryValueKind kind;
            string path = ReadUserPath(out kind);
            if (path.Length == 0) return;
            StringBuilder sb = new StringBuilder();
            bool changed = false;
            foreach (string p in path.Split(';'))
            {
                if (p.Length == 0) continue;
                if (string.Equals(p.Trim().TrimEnd('\\'), Home, StringComparison.OrdinalIgnoreCase)) { changed = true; continue; }
                if (sb.Length > 0) sb.Append(';');
                sb.Append(p);
            }
            if (changed) WriteUserPath(sb.ToString(), kind);
        }

        // Строка в «Параметры → Приложения → Установленные приложения»
        public static void Register(string version)
        {
            string self = Assembly.GetExecutingAssembly().Location;
            if (!string.Equals(Path.GetFullPath(self), SetupCopy, StringComparison.OrdinalIgnoreCase))
                File.Copy(self, SetupCopy, true);
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(UninstKey))
            {
                k.SetValue("DisplayName", "Rafferty for Spotify");
                k.SetValue("DisplayVersion", version);
                k.SetValue("Publisher", "Rafferty");
                k.SetValue("DisplayIcon", SetupCopy + ",0");
                k.SetValue("InstallLocation", Home);
                k.SetValue("UninstallString", "\"" + SetupCopy + "\" /uninstall");
                k.SetValue("QuietUninstallString", "\"" + SetupCopy + "\" /uninstall /quiet");
                k.SetValue("URLInfoAbout", "https://github.com/" + Repo);
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                k.SetValue("EstimatedSize", 600, RegistryValueKind.DWord);
            }
        }

        public static void Unregister()
        {
            try { Registry.CurrentUser.DeleteSubKeyTree(UninstKey, false); } catch { }
        }

        // rafferty.ps1 <args>. Вывод построчно в log, UTF-8 (скрипт пишет по-русски).
        public static int RunScript(string args, Action<string> log)
        {
            string ps1 = Path.Combine(Home, "rafferty.ps1");
            if (!File.Exists(ps1)) throw new Exception(Lang.T("Not found: ", "Не найден ") + ps1);
            // rafferty.ps1 сам переключает вывод на UTF-8, когда он перенаправлен
            ProcessStartInfo si = new ProcessStartInfo("powershell.exe",
                "-NoProfile -ExecutionPolicy Bypass -File \"" + ps1 + "\" " + args);
            si.UseShellExecute = false;
            si.CreateNoWindow = true;
            si.RedirectStandardOutput = true;
            si.RedirectStandardError = true;
            si.StandardOutputEncoding = Encoding.UTF8;
            si.StandardErrorEncoding = Encoding.UTF8;
            using (Process p = new Process())
            {
                p.StartInfo = si;
                DataReceivedEventHandler h = delegate(object o, DataReceivedEventArgs e) { if (e.Data != null && e.Data.Trim().Length > 0) log(e.Data.Trim()); };
                p.OutputDataReceived += h;
                p.ErrorDataReceived += h;
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                // WaitForExit() без таймаута ждёт ещё и закрытия вывода. Аудиомодуль, которого
                // запускает скрипт, наследует этот вывод и живёт дальше, так что ждём только сам процесс.
                while (!p.WaitForExit(250)) { }
                Thread.Sleep(150);   // дочитать последние строки
                try { p.CancelOutputRead(); p.CancelErrorRead(); } catch { }
                return p.ExitCode;
            }
        }

        public static void Install(bool restartSpotify, Action<string> step, Action<string> log)
        {
            if (!SpotifyInstalled())
                throw new Exception(Lang.T("Spotify was not found. Install it from spotify.com/download (the Microsoft Store version will not work) and run this installer again.", "Spotify не найден. Установите его с spotify.com/download (версия из Microsoft Store не подходит) и запустите установщик снова."));
            string version = PackageVersion();
            bool autostart = InstalledVersion() == null || Autostarts();   // выключенный человеком автозапуск не возвращаем
            step(Lang.T("Getting ready…", "Готовлю место…"));
            KillAudio();
            step(Lang.T("Copying files…", "Копирую файлы…"));
            Extract();
            AddCommand();
            Register(version);
            step(restartSpotify ? Lang.T("Adding to Spotify, it will restart…", "Добавляю в Spotify, он перезапустится…") : Lang.T("Adding to Spotify…", "Добавляю в Spotify…"));
            int code = RunScript("install" + (restartSpotify ? "" : " -NoKill"), log);
            if (code != 0) throw new Exception(Lang.T("Could not install into Spotify (code ", "Установка в Spotify не удалась (код ") + code + ").");
            step(Lang.T("Almost done…", "Почти готово…"));
            RunScript(autostart ? "autostart" : "autostart-off", log);
        }

        public static void Uninstall(Action<string> step, Action<string> log)
        {
            if (File.Exists(Path.Combine(Home, "rafferty.ps1")))
            {
                step(Lang.T("Restoring Spotify…", "Возвращаю Spotify в исходный вид…"));
                int code = RunScript("uninstall", log);
                if (code != 0) throw new Exception(Lang.T("Could not restore Spotify (code ", "Не удалось снять патч со Spotify (код ") + code + ").");
            }
            step(Lang.T("Removing files…", "Удаляю файлы…"));
            KillAudio();
            RemoveCommand();
            Unregister();
        }

        // Папку нельзя удалить, пока из неё запущен этот exe: удаляем после выхода
        public static void DeleteHomeAfterExit()
        {
            string cmd = "/c ping -n 3 127.0.0.1 >nul & rmdir /s /q \"" + Home + "\"";
            ProcessStartInfo si = new ProcessStartInfo("cmd.exe", cmd);
            si.CreateNoWindow = true;
            si.UseShellExecute = false;
            si.WorkingDirectory = Path.GetTempPath();
            Process.Start(si);
        }
    }

    // ---------- Окно ----------
    // Вид как у сайта: тёмный фон с цветным свечением, логотип, один переключатель и одна белая кнопка.
    static class Palette
    {
        public static readonly Color Bg = Color.FromArgb(21, 19, 28);
        public static readonly Color Text = Color.FromArgb(250, 248, 245);
        public static readonly Color Sub = Color.FromArgb(184, 179, 190);
        public static readonly Color Ink = Color.FromArgb(21, 19, 28);
        public static readonly Color Err = Color.FromArgb(255, 158, 140);
    }

    static class Ui
    {
        public static GraphicsPath Round(RectangleF r, float radius)
        {
            GraphicsPath p = new GraphicsPath();
            float d = Math.Max(0.5f, Math.Min(radius * 2, Math.Min(r.Width, r.Height)));
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        public static Font Font(float px, bool bold) { return new Font(bold ? "Segoe UI Semibold" : "Segoe UI", px, FontStyle.Regular, GraphicsUnit.Pixel); }

        public static void Center(Graphics g, string text, Font f, Color c, RectangleF r)
        {
            g.TextRenderingHint = TextRenderingHint.AntiAlias;
            using (StringFormat sf = new StringFormat(StringFormat.GenericTypographic))
            using (SolidBrush b = new SolidBrush(c))
            {
                sf.Alignment = StringAlignment.Center; sf.LineAlignment = StringAlignment.Center;
                g.DrawString(text, f, b, r, sf);
            }
        }

        // Свечение считаем по точкам и чуть зерним: обычный градиент на тёмном фоне идёт полосами
        public static Bitmap Glow(int w, int h, float k)
        {
            Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb);
            BitmapData d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
            byte[] row = new byte[d.Stride];
            Random rnd = new Random(7);
            // x, y, ширина, высота пятна, цвет
            float[][] spots =
            {
                new float[] { 400, 20, 190, 170, 158, 92, 22 },
                new float[] { 40, 70, 170, 150, 104, 34, 66 },
                new float[] { 210, 250, 230, 120, 10, 62, 74 }
            };
            for (int y = 0; y < h; y++)
            {
                for (int x = 0; x < w; x++)
                {
                    double r = 21, g = 19, b = 28;
                    foreach (float[] s in spots)
                    {
                        double dx = (x / k - s[0]) / s[2], dy = (y / k - s[1]) / s[3], a = Math.Exp(-(dx * dx + dy * dy) * 1.15) * 0.85;
                        r += (s[4] - r) * a; g += (s[5] - g) * a; b += (s[6] - b) * a;
                    }
                    double n = rnd.NextDouble();
                    row[x * 4] = (byte)(b + n); row[x * 4 + 1] = (byte)(g + n); row[x * 4 + 2] = (byte)(r + n);
                }
                Marshal.Copy(row, 0, new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), d.Stride);
            }
            bmp.UnlockBits(d);
            return bmp;
        }

        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
        public static void Chrome(Form f)
        {
            try
            {
                int round = 2, border = 0x00403438;                      // COLORREF 0x00BBGGRR
                DwmSetWindowAttribute(f.Handle, 33, ref round, 4);       // скруглённые углы Windows 11
                DwmSetWindowAttribute(f.Handle, 34, ref border, 4);
            }
            catch { }
        }
    }

    // Общее для кнопок и переключателей: прозрачный фон, клавиатура, плавное состояние
    abstract class Soft : Control
    {
        protected bool Hover, Down;
        protected float Anim;                 // 0..1, к Target()
        readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
        protected Soft(string text)
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor | ControlStyles.Selectable, true);
            BackColor = Color.Transparent;
            Cursor = Cursors.Hand;
            Text = text; AccessibleName = text;
            timer.Interval = 15;
            timer.Tick += delegate
            {
                float t = Target(); Anim += (t - Anim) * 0.3f;
                if (Math.Abs(t - Anim) < 0.01f) { Anim = t; timer.Stop(); }
                Invalidate();
            };
        }
        protected abstract float Target();
        protected void Animate() { timer.Start(); Invalidate(); }
        protected float K { get { return DeviceDpi / 96f; } }
        protected override void OnMouseEnter(EventArgs e) { Hover = true; Animate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { Hover = Down = false; Animate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { Down = true; Animate(); base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { Down = false; Animate(); base.OnMouseUp(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
        protected override void OnTextChanged(EventArgs e) { AccessibleName = Text; Invalidate(); base.OnTextChanged(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
        protected override void OnKeyDown(KeyEventArgs e) { if (e.KeyCode == Keys.Space) { e.Handled = true; OnClick(EventArgs.Empty); } base.OnKeyDown(e); }
        protected override void Dispose(bool d) { if (d) timer.Dispose(); base.Dispose(d); }
        // Рамка фокуса видна, только когда по окну ходят клавишей Tab
        protected void Ring(Graphics g, RectangleF r, float radius)
        {
            if (!Focused || !ShowFocusCues) return;
            using (GraphicsPath p = Ui.Round(r, radius)) using (Pen pen = new Pen(Color.FromArgb(200, 255, 255, 255), 2 * K)) g.DrawPath(pen, p);
        }
    }

    class PillButton : Soft
    {
        public PillButton(string text) : base(text) { AccessibleRole = AccessibleRole.PushButton; }
        protected override float Target() { return Down ? -1 : Hover ? 1 : 0; }
        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics; float k = K;
            g.SmoothingMode = SmoothingMode.AntiAlias; g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            float d = (3 - Anim) * k;            // под мышью чуть больше, при нажатии чуть меньше
            RectangleF r = new RectangleF(d, d, Width - 2 * d, Height - 2 * d);
            using (GraphicsPath p = Ui.Round(r, r.Height / 2)) using (SolidBrush b = new SolidBrush(Enabled ? Color.White : Color.FromArgb(34, 255, 255, 255))) g.FillPath(b, p);
            using (Font f = Ui.Font(16 * k, true)) Ui.Center(g, Text, f, Enabled ? Palette.Ink : Palette.Sub, new RectangleF(0, 0, Width, Height));
            if (Focused && ShowFocusCues) using (GraphicsPath p = Ui.Round(RectangleF.Inflate(r, -4 * k, -4 * k), r.Height / 2)) using (Pen pen = new Pen(Palette.Ink, 1.6f * k)) g.DrawPath(pen, p);
        }
    }

    class SwitchRow : Soft
    {
        public bool Checked = true;
        public SwitchRow(string text) : base(text) { AccessibleRole = AccessibleRole.CheckButton; Anim = 1; }
        protected override float Target() { return Checked ? 1 : 0; }
        protected override void OnClick(EventArgs e) { Checked = !Checked; Animate(); base.OnClick(e); }
        protected override AccessibleObject CreateAccessibilityInstance() { return new Access(this); }
        class Access : ControlAccessibleObject
        {
            readonly SwitchRow row;
            public Access(SwitchRow r) : base(r) { row = r; }
            public override AccessibleStates State { get { return base.State | (row.Checked ? AccessibleStates.Checked : AccessibleStates.None); } }
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics; float k = K;
            g.SmoothingMode = SmoothingMode.AntiAlias; g.PixelOffsetMode = PixelOffsetMode.HighQuality; g.TextRenderingHint = TextRenderingHint.AntiAlias;
            using (Font f = Ui.Font(15 * k, false)) using (SolidBrush b = new SolidBrush(Palette.Text)) using (StringFormat sf = new StringFormat(StringFormat.GenericTypographic))
            {
                sf.LineAlignment = StringAlignment.Center; sf.FormatFlags |= StringFormatFlags.NoWrap;
                g.DrawString(Text, f, b, new RectangleF(0, 0, Width - 50 * k, Height), sf);
            }
            RectangleF t = new RectangleF(Width - 45 * k, (Height - 24 * k) / 2, 42 * k, 24 * k);
            using (GraphicsPath p = Ui.Round(t, t.Height / 2)) using (SolidBrush b = new SolidBrush(Mix(Color.FromArgb(Hover ? 70 : 52, 255, 255, 255), Color.White, Anim))) g.FillPath(b, p);
            float s = 18 * k, x = t.X + 3 * k + (t.Width - s - 6 * k) * Anim;
            using (SolidBrush b = new SolidBrush(Mix(Palette.Text, Palette.Ink, Anim))) g.FillEllipse(b, x, t.Y + 3 * k, s, s);
            Ring(g, RectangleF.Inflate(t, 2 * k, 2 * k), t.Height);
        }
        static Color Mix(Color a, Color b, float t)
        {
            return Color.FromArgb((int)(a.A + (b.A - a.A) * t), (int)(a.R + (b.R - a.R) * t), (int)(a.G + (b.G - a.G) * t), (int)(a.B + (b.B - a.B) * t));
        }
    }

    class CloseButton : Soft
    {
        public CloseButton() : base(Lang.T("Close", "Закрыть")) { AccessibleRole = AccessibleRole.PushButton; }
        protected override float Target() { return Hover ? 1 : 0; }
        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics; float k = K, c = Width / 2f, a = 5 * k;
            g.SmoothingMode = SmoothingMode.AntiAlias; g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            using (SolidBrush b = new SolidBrush(Color.FromArgb((int)(38 * Anim), 255, 255, 255))) g.FillEllipse(b, 0, 0, Width, Height);
            if (!Enabled) return;
            using (Pen p = new Pen(Color.FromArgb(190 + (int)(60 * Anim), 255, 255, 255), 1.6f * k))
            {
                p.StartCap = p.EndCap = LineCap.Round;
                g.DrawLine(p, c - a, c - a, c + a, c + a); g.DrawLine(p, c + a, c - a, c - a, c + a);
            }
            Ring(g, new RectangleF(k, k, Width - 2 * k, Height - 2 * k), Width);
        }
    }

    class Bar : Control
    {
        float phase = -0.4f;
        readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
        public Bar()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
            BackColor = Color.Transparent;
            timer.Interval = 16;
            timer.Tick += delegate { phase += 0.014f; if (phase > 1.1f) phase = -0.4f; Invalidate(); };
        }
        protected override void OnVisibleChanged(EventArgs e) { timer.Enabled = Visible; base.OnVisibleChanged(e); }
        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias; g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            using (GraphicsPath p = Ui.Round(new RectangleF(0, 0, Width, Height), Height / 2f))
            using (SolidBrush b = new SolidBrush(Color.FromArgb(40, 255, 255, 255))) g.FillPath(b, p);
            float x0 = Math.Max(0, phase * Width), x1 = Math.Min(Width, (phase + 0.4f) * Width);
            if (x1 - x0 < 1) return;
            using (GraphicsPath p = Ui.Round(new RectangleF(x0, 0, x1 - x0, Height), Height / 2f))
            using (SolidBrush b = new SolidBrush(Color.White)) g.FillPath(b, p);
        }
        protected override void Dispose(bool d) { if (d) timer.Dispose(); base.Dispose(d); }
    }

    class SetupForm : Form
    {
        enum Stage { Ready, NoSpotify, Working, Failed, Finished }
        const int W = 460, H = 440, LogH = 170;

        readonly bool uninstallMode;
        readonly string pkgVersion = Core.PackageVersion();
        readonly string installed = Core.InstalledVersion();
        readonly SwitchRow restart = new SwitchRow(Lang.T("Restart Spotify now", "Сразу перезапустить Spotify"));
        readonly PillButton main = new PillButton("");
        readonly CloseButton close = new CloseButton();
        readonly Bar bar = new Bar();
        readonly TextBox logBox = new TextBox();
        readonly LinkLabel details = new LinkLabel();
        Stage stage;
        string status = "";
        bool deleteHome;
        Bitmap back;

        public SetupForm(bool uninstall)
        {
            uninstallMode = uninstall;
            Text = uninstall ? Lang.T("Remove Rafferty", "Удаление Rafferty") : Lang.T("Rafferty Setup", "Установка Rafferty");
            AutoScaleMode = AutoScaleMode.None;           // размеры считаем сами, см. Place
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Palette.Bg;
            DoubleBuffered = true;
            KeyPreview = true;
            try { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); } catch { }

            logBox.Multiline = true; logBox.ReadOnly = true; logBox.BorderStyle = BorderStyle.None; logBox.TabStop = false;
            logBox.ScrollBars = ScrollBars.None;          // светлая системная полоса выбивается; колесо мыши работает
            logBox.BackColor = Palette.Bg; logBox.ForeColor = Palette.Sub;
            details.BackColor = Color.Transparent; details.TextAlign = ContentAlignment.MiddleCenter;
            details.LinkColor = details.ActiveLinkColor = Palette.Sub; details.LinkBehavior = LinkBehavior.HoverUnderline;

            main.Click += delegate { Press(); };
            close.Click += delegate { Close(); };
            details.LinkClicked += delegate { ShowLog(!logBox.Visible); };
            Controls.AddRange(new Control[] { restart, bar, main, details, close, logBox });
            logBox.Visible = false;
            Place();
            Set(!uninstall && !Core.SpotifyInstalled() ? Stage.NoSpotify : Stage.Ready, null);
        }

        float K { get { return DeviceDpi / 96f; } }
        void Put(Control c, float x, float y, float w, float h) { float k = K; c.SetBounds((int)(x * k), (int)(y * k), (int)(w * k), (int)(h * k)); }
        void Place()
        {
            ClientSize = new Size((int)(W * K), (int)(H * K));
            Put(restart, 40, 256, W - 80, 44);
            Put(bar, 40, 300, W - 80, 4);
            Put(main, 37, 341, W - 74, 54);
            Put(details, 40, 402, W - 80, 24);
            Put(close, W - 48, 12, 36, 36);
            Put(logBox, 40, H + 4, W - 80, LogH - 28);
            details.Font = Ui.Font(13 * K, false);
            logBox.Font = new Font("Consolas", 11.5f * K, GraphicsUnit.Pixel);
        }

        void Set(Stage s, string text)
        {
            stage = s;
            bool rows = s == Stage.Ready && !uninstallMode;
            restart.Visible = rows;
            bar.Visible = s == Stage.Working;
            details.Visible = s == Stage.Working || s == Stage.Failed;
            details.Text = logBox.Visible ? Lang.T("Hide details", "Скрыть подробности") : Lang.T("Details", "Подробнее");
            close.Enabled = main.Enabled = s != Stage.Working;
            switch (s)
            {
                case Stage.Ready: main.Text = uninstallMode ? Lang.T("Remove", "Удалить") : installed == null ? Lang.T("Install", "Установить") : installed == pkgVersion ? Lang.T("Reinstall", "Переустановить") : Lang.T("Update", "Обновить"); break;
                case Stage.NoSpotify: main.Text = Lang.T("Download Spotify", "Скачать Spotify"); break;
                case Stage.Working: main.Text = uninstallMode ? Lang.T("Removing", "Удаляю") : Lang.T("Installing", "Устанавливаю"); break;
                case Stage.Failed: main.Text = Lang.T("Try again", "Повторить"); break;
                case Stage.Finished: main.Text = Lang.T("Done", "Готово"); break;
            }
            status = text ?? (s == Stage.NoSpotify ? Lang.T("First install Spotify from its official site. The Microsoft Store version will not work.", "Сначала установите Spotify с официального сайта. Версия из Microsoft Store не подойдёт.")
                : s == Stage.Ready && uninstallMode ? Lang.T("Spotify will look the way it did before.", "Spotify станет таким, каким был до установки.") : "");
            AccessibleDescription = status;
            Invalidate();
        }

        void Press()
        {
            if (stage == Stage.Finished) Close();
            else if (stage == Stage.NoSpotify) { try { Process.Start("https://www.spotify.com/download/windows/"); } catch { } }
            else if (stage != Stage.Working) Go();
        }

        void ShowLog(bool show)
        {
            logBox.Visible = show;
            ClientSize = new Size(ClientSize.Width, (int)((show ? H + LogH : H) * K));
            details.Text = show ? Lang.T("Hide details", "Скрыть подробности") : Lang.T("Details", "Подробнее");
        }

        // Человек поставил Spotify и вернулся: продолжаем без перезапуска установщика
        protected override void OnActivated(EventArgs e)
        {
            base.OnActivated(e);
            if (stage == Stage.NoSpotify && Core.SpotifyInstalled()) Set(Stage.Ready, null);
        }

        protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); Ui.Chrome(this); }

        // Рамки нет, но на панели задач окно сворачивается, как обычное, и отбрасывает тень
        protected override CreateParams CreateParams
        {
            get { CreateParams p = base.CreateParams; p.Style |= 0x20000 | 0x80000; p.ClassStyle |= 0x20000; return p; }
        }

        protected override void WndProc(ref Message m)
        {
            base.WndProc(ref m);
            if (m.Msg == 0x84 && m.Result == new IntPtr(1)) m.Result = new IntPtr(2);   // тащим за любое пустое место
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Enter && !close.Focused && !details.Focused) { e.Handled = true; Press(); }
            if (e.KeyCode == Keys.Escape) Close();
            base.OnKeyDown(e);
        }

        protected override void OnPaintBackground(PaintEventArgs e)
        {
            if (back == null || back.Size != ClientSize) { if (back != null) back.Dispose(); back = Ui.Glow(Math.Max(1, ClientSize.Width), Math.Max(1, ClientSize.Height), K); }
            e.Graphics.DrawImageUnscaled(back, 0, 0);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics; float k = K;
            g.SmoothingMode = SmoothingMode.AntiAlias; g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            // Логотип контуром: ровный край при любом масштабе. Ставим по центру самих букв
            using (FontFamily fam = Family("Gabriola", "Segoe UI"))
            using (GraphicsPath p = new GraphicsPath())
            using (Matrix m = new Matrix())
            {
                p.AddString("rafferty", fam, 0, 96 * k, PointF.Empty, StringFormat.GenericTypographic);
                RectangleF b = p.GetBounds();
                m.Translate(W * k / 2 - b.X - b.Width / 2, 112 * k - b.Y - b.Height / 2);
                p.Transform(m);
                using (SolidBrush w = new SolidBrush(Color.White)) g.FillPath(w, p);
            }
            string v = uninstallMode || installed == null || installed == pkgVersion ? Lang.T("Version ", "Версия ") + (uninstallMode && installed != null ? installed : pkgVersion) : installed + Lang.T(" will be updated to ", " обновится до ") + pkgVersion;
            using (Font f = Ui.Font(13.5f * k, false)) Ui.Center(g, v, f, Palette.Sub, new RectangleF(0, 168 * k, W * k, 24 * k));
            if (status.Length > 0)
                using (Font f = Ui.Font(15 * k, false)) Ui.Center(g, status, f, stage == Stage.Failed ? Palette.Err : Palette.Text, new RectangleF(40 * k, (stage == Stage.Working ? 236 : 218) * k, (W - 80) * k, (stage == Stage.Working ? 50 : 106) * k));
        }
        static FontFamily Family(params string[] names)
        {
            foreach (string n in names) try { return new FontFamily(n); } catch { }
            return FontFamily.GenericSansSerif;
        }

        void Log(string line)
        {
            if (InvokeRequired) { BeginInvoke(new Action<string>(Log), line); return; }
            logBox.AppendText((logBox.TextLength > 0 ? "\r\n" : "") + line);
        }
        void Step(string text)
        {
            if (InvokeRequired) { BeginInvoke(new Action<string>(Step), text); return; }
            Log("> " + text);
            if (stage == Stage.Working) Set(Stage.Working, text);
        }

        void Go()
        {
            Set(Stage.Working, Lang.T("Starting…", "Начинаю…"));
            bool rs = restart.Checked;
            Thread t = new Thread(delegate()
            {
                string error = null;
                try
                {
                    if (uninstallMode) Core.Uninstall(Step, Log);
                    else Core.Install(rs, Step, Log);
                }
                catch (Exception ex) { error = ex.Message; }
                BeginInvoke(new Action(delegate { Done(error); }));
            });
            t.IsBackground = true;
            t.Start();
        }

        void Done(string error)
        {
            if (error != null)
            {
                Log("[x] " + error);
                Set(Stage.Failed, error);
                ShowLog(true);
                return;
            }
            ShowLog(false);
            deleteHome = uninstallMode;
            Set(Stage.Finished, uninstallMode ? Lang.T("Rafferty is removed", "Rafferty удалён") : restart.Checked ? Lang.T("Installed\nClick the word rafferty at the top of Spotify", "Установлено\nНажмите на слово rafferty вверху Spotify") : Lang.T("Installed\nRafferty will appear when you open Spotify again", "Установлено\nRafferty появится, когда вы снова откроете Spotify"));
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (stage == Stage.Working) { e.Cancel = true; return; }
            base.OnFormClosing(e);
        }
        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            base.OnFormClosed(e);
            if (deleteHome) try { Core.DeleteHomeAfterExit(); } catch { }
        }
    }

    static class Program
    {
        [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

        [STAThread]
        static int Main(string[] args)
        {
            bool uninstall = false, quiet = false;
            foreach (string a in args)
            {
                string s = a.ToLowerInvariant().TrimStart('/', '-');
                if (s == "uninstall" || s == "u") uninstall = true;
                if (s == "quiet" || s == "q" || s == "s" || s == "silent") quiet = true;
            }
            bool hasPackage;
            using (Stream pkg = Core.Package()) hasPackage = pkg != null;
            if (!hasPackage && !uninstall)
            {
                MessageBox.Show(Lang.T("This installer has no Rafferty inside. Download RaffertySetup.exe from the releases page:\nhttps://github.com/", "Установщик собран без архива Rafferty. Скачайте RaffertySetup.exe со страницы релизов:\nhttps://github.com/") + Core.Repo + "/releases", "Rafferty", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 2;
            }
            if (quiet)
            {
                try
                {
                    Action<string> sink = delegate(string line) { Console.WriteLine(line); };
                    if (uninstall) { Core.Uninstall(sink, sink); Core.DeleteHomeAfterExit(); }
                    else Core.Install(false, sink, sink);
                    return 0;
                }
                catch (Exception ex) { Console.Error.WriteLine(ex.Message); return 1; }
            }
            try { SetProcessDPIAware(); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm(uninstall));
            return 0;
        }
    }
}
