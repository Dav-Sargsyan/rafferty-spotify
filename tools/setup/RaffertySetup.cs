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
[assembly: AssemblyDescription("Установщик Rafferty для Spotify Desktop")]

namespace Rafferty.Setup
{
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
                    if (!to.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new Exception("Подозрительный путь в архиве: " + e.FullName);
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
            if (!File.Exists(ps1)) throw new Exception("Не найден " + ps1);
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

        public static void Install(bool autostart, bool restartSpotify, Action<string> step, Action<string> log)
        {
            if (!SpotifyInstalled())
                throw new Exception("Spotify не найден. Установите его с spotify.com/download (версия из Microsoft Store не подходит) и запустите установщик снова.");
            string version = PackageVersion();
            step("Останавливаю аудиомодуль…");
            KillAudio();
            step("Копирую файлы…");
            Extract();
            AddCommand();
            Register(version);
            step(restartSpotify ? "Устанавливаю в Spotify (он перезапустится)…" : "Устанавливаю в Spotify…");
            int code = RunScript("install" + (restartSpotify ? "" : " -NoKill"), log);
            if (code != 0) throw new Exception("Установка в Spotify не удалась (код " + code + "). Подробности выше.");
            step(autostart ? "Включаю автозапуск и автообновление…" : "Выключаю автозапуск…");
            RunScript(autostart ? "autostart" : "autostart-off", log);
        }

        public static void Uninstall(Action<string> step, Action<string> log)
        {
            if (File.Exists(Path.Combine(Home, "rafferty.ps1")))
            {
                step("Возвращаю Spotify в исходный вид…");
                int code = RunScript("uninstall", log);
                if (code != 0) throw new Exception("Не удалось снять патч со Spotify (код " + code + ").");
            }
            step("Удаляю файлы…");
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
    static class Palette
    {
        public static readonly Color Bg = Color.FromArgb(14, 14, 20);
        public static readonly Color Panel = Color.FromArgb(24, 24, 33);
        public static readonly Color Line = Color.FromArgb(44, 44, 58);
        public static readonly Color Text = Color.FromArgb(245, 245, 247);
        public static readonly Color Sub = Color.FromArgb(150, 150, 165);
        public static readonly Color Accent = Color.FromArgb(167, 139, 250);
        public static readonly Color AccentLight = Color.FromArgb(221, 211, 253);
        public static readonly Color Ok = Color.FromArgb(52, 211, 153);
        public static readonly Color Err = Color.FromArgb(255, 128, 149);
    }

    class FlatButton : Control
    {
        public bool Primary;
        bool hover, down;
        public FlatButton(string text, bool primary)
        {
            Text = text; Primary = primary;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
            Cursor = Cursors.Hand;
            Font = new Font("Segoe UI Semibold", 10f);
            Size = new Size(140, 40);
            BackColor = Color.Transparent;
        }
        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; down = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { down = true; Invalidate(); base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { down = false; Invalidate(); base.OnMouseUp(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath path = Ui.Round(r, Height / 2))
            {
                Color fill = Primary ? Palette.Accent : (hover ? Color.FromArgb(38, 38, 50) : Palette.Panel);
                if (Primary && hover) fill = Color.FromArgb(185, 162, 251);
                if (down) fill = ControlPaint.Dark(fill, 0.05f);
                if (!Enabled) fill = Color.FromArgb(40, 40, 50);
                using (SolidBrush b = new SolidBrush(fill)) g.FillPath(b, path);
                if (!Primary) using (Pen p = new Pen(Palette.Line)) g.DrawPath(p, path);
            }
            Color tc = !Enabled ? Palette.Sub : (Primary ? Color.FromArgb(12, 10, 20) : Palette.Text);
            TextRenderer.DrawText(g, Text, Font, r, tc, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        }
    }

    class CheckRow : Control
    {
        public bool Checked = true;
        public string Hint;
        public CheckRow(string text, string hint)
        {
            Text = text; Hint = hint;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            Cursor = Cursors.Hand;
            Font = new Font("Segoe UI Semibold", 10f);
            Height = 46;
        }
        protected override void OnClick(EventArgs e) { if (Enabled) { Checked = !Checked; Invalidate(); } base.OnClick(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Palette.Bg);
            float k = Height / 46f;
            int s = (int)(20 * k), y = (int)(4 * k);
            Rectangle box = new Rectangle(0, y, s, s);
            using (GraphicsPath p = Ui.Round(box, (int)(6 * k)))
            {
                if (Checked) using (SolidBrush b = new SolidBrush(Enabled ? Palette.Accent : Palette.Line)) g.FillPath(b, p);
                else using (Pen pen = new Pen(Palette.Sub, 1.6f)) g.DrawPath(pen, p);
            }
            if (Checked)
                using (Pen pen = new Pen(Color.FromArgb(12, 10, 20), 2.4f * k))
                {
                    pen.StartCap = pen.EndCap = LineCap.Round;
                    g.DrawLines(pen, new PointF[] { new PointF(5 * k, y + 10.5f * k), new PointF(8.6f * k, y + 14 * k), new PointF(15 * k, y + 6.5f * k) });
                }
            int tx = s + (int)(12 * k);
            TextRenderer.DrawText(g, Text, Font, new Point(tx, y - (int)(2 * k)), Enabled ? Palette.Text : Palette.Sub);
            using (Font f = new Font("Segoe UI", 9f))
                TextRenderer.DrawText(g, Hint, f, new Point(tx, y + (int)(20 * k)), Palette.Sub);
        }
    }

    class Bar : Control
    {
        public bool Busy;
        public float Done = -1;   // 0..1 для завершения, -1 — бегущая полоса
        float phase;
        readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
        public Color Fill = Palette.Accent;
        public Bar()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            Height = 6;
            timer.Interval = 16;
            timer.Tick += delegate { phase += 0.012f; if (phase > 1.4f) phase = -0.4f; Invalidate(); };
        }
        public void Start() { Busy = true; Done = -1; Fill = Palette.Accent; timer.Start(); Invalidate(); }
        public void Finish(Color c) { Busy = false; Done = 1; Fill = c; timer.Stop(); Invalidate(); }
        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Palette.Bg);
            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath p = Ui.Round(r, Height / 2)) using (SolidBrush b = new SolidBrush(Palette.Panel)) g.FillPath(b, p);
            if (!Busy && Done < 0) return;
            RectangleF seg = Busy ? new RectangleF(phase * Width, 0, Width * 0.35f, Height - 1) : new RectangleF(0, 0, Width - 1, Height - 1);
            g.SetClip(r);
            using (GraphicsPath p = Ui.Round(Rectangle.Round(seg), Height / 2))
            using (LinearGradientBrush b = new LinearGradientBrush(new RectangleF(seg.X - 1, 0, seg.Width + 2, Height), Busy ? Palette.AccentLight : Fill, Fill, 0f))
                g.FillPath(b, p);
        }
    }

    static class Ui
    {
        public static GraphicsPath Round(Rectangle r, int radius)
        {
            GraphicsPath p = new GraphicsPath();
            int d = Math.Max(1, Math.Min(radius * 2, Math.Min(r.Width, r.Height)));
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
        public static void DarkTitle(Form f)
        {
            try
            {
                int on = 1;
                DwmSetWindowAttribute(f.Handle, 20, ref on, 4);          // тёмный заголовок
                int caption = 0x00140E0E;                                // COLORREF 0x00BBGGRR = Palette.Bg
                DwmSetWindowAttribute(f.Handle, 35, ref caption, 4);
            }
            catch { }
        }

        // Иконка окна: тот же значок, что в Spotify рядом со стрелками
        public static Icon MakeIcon()
        {
            Bitmap bmp = new Bitmap(64, 64);
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                using (GraphicsPath p = Round(new Rectangle(2, 2, 60, 60), 16))
                using (LinearGradientBrush b = new LinearGradientBrush(new Rectangle(0, 0, 64, 64), Palette.AccentLight, Palette.Accent, 45f))
                    g.FillPath(b, p);
                using (Font f = new Font("Gabriola", 46f, FontStyle.Bold, GraphicsUnit.Pixel))
                using (SolidBrush b = new SolidBrush(Color.FromArgb(20, 14, 36)))
                {
                    StringFormat sf = new StringFormat();
                    sf.Alignment = StringAlignment.Center; sf.LineAlignment = StringAlignment.Center;
                    g.DrawString("r", f, b, new RectangleF(0, 4, 64, 64), sf);
                }
            }
            return Icon.FromHandle(bmp.GetHicon());
        }
    }

    class SetupForm : Form
    {
        readonly bool uninstallMode;
        readonly string pkgVersion = Core.PackageVersion();
        readonly string installed = Core.InstalledVersion();
        readonly Label status = new Label();
        readonly Bar bar = new Bar();
        readonly TextBox logBox = new TextBox();
        readonly Label details = new Label();
        int baseHeight;
        readonly CheckRow autostart = new CheckRow("Запускать вместе с Windows", "Sound Booster и автообновление Rafferty работают в фоне");
        readonly CheckRow restart = new CheckRow("Перезапустить Spotify сейчас", "Иначе Rafferty появится при следующем запуске Spotify");
        readonly FlatButton main;
        readonly FlatButton second;
        bool working, finished, deleteHome;

        public SetupForm(bool uninstall)
        {
            uninstallMode = uninstall;
            Text = uninstall ? "Удаление Rafferty" : "Установка Rafferty";
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96f, 96f);
            ClientSize = new Size(560, uninstall ? 300 : 404);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Palette.Bg;
            ForeColor = Palette.Text;
            Font = new Font("Segoe UI", 9.5f);
            DoubleBuffered = true;
            // Иконка окна — та же, что у файла установщика
            try { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); }
            catch { try { Icon = Ui.MakeIcon(); } catch { } }

            int x = 36, w = ClientSize.Width - 72, y = 132;
            if (!uninstall)
            {
                autostart.SetBounds(x, y, w, 46); y += 56;
                restart.SetBounds(x, y, w, 46); y += 64;
                Controls.Add(autostart);
                Controls.Add(restart);
            }
            else y += 8;

            status.SetBounds(x, y, w, 24);
            status.ForeColor = Palette.Text;
            status.Font = new Font("Segoe UI Semibold", 10f);
            status.Text = uninstall
                ? "Spotify вернётся в исходный вид, файлы Rafferty будут удалены."
                : (Core.SpotifyInstalled() ? (installed != null ? "Сейчас установлена версия " + installed + "." : "Всё готово к установке.") : "Spotify не найден: сначала установите его с spotify.com/download.");
            if (!uninstall && !Core.SpotifyInstalled()) status.ForeColor = Palette.Err;
            Controls.Add(status);
            y += 32;
            bar.SetBounds(x, y, w, 6);
            bar.Visible = false;                  // пустая полоса до начала установки выглядит как поле ввода
            Controls.Add(bar);

            // Журнал спрятан под окном: «Подробнее» раздвигает окно вниз
            logBox.Multiline = true;
            logBox.ReadOnly = true;
            logBox.ScrollBars = ScrollBars.None;   // светлая системная полоса выбивается из тёмного окна; колесо мыши работает
            logBox.BorderStyle = BorderStyle.None;
            logBox.BackColor = Palette.Panel;
            logBox.ForeColor = Palette.Sub;
            logBox.Font = new Font("Consolas", 8.5f);
            logBox.SetBounds(x, ClientSize.Height + 4, w, 150);
            Controls.Add(logBox);
            details.Text = "Подробнее";
            details.ForeColor = Palette.Sub;
            details.Font = new Font("Segoe UI", 9.5f, FontStyle.Underline);
            details.Cursor = Cursors.Hand;
            details.AutoSize = true;
            details.Visible = false;
            details.Location = new Point(x, ClientSize.Height - 52);
            details.Click += delegate { ToggleLog(); };
            Controls.Add(details);

            main = new FlatButton(uninstall ? "Удалить" : (installed == null ? "Установить" : (installed == pkgVersion ? "Переустановить" : "Обновить")), true);
            second = new FlatButton("Отмена", false);
            main.Location = new Point(ClientSize.Width - 36 - main.Width, ClientSize.Height - 62);
            second.Location = new Point(main.Left - 12 - second.Width, main.Top);
            main.Click += delegate { if (finished) Close(); else if (!working) Go(); };
            second.Click += delegate { if (!working) Close(); };
            Controls.Add(main);
            Controls.Add(second);
            AcceptButtonLike();
        }

        void ToggleLog() { ShowLog(ClientSize.Height == baseHeight); }
        void ShowLog(bool show)
        {
            if (baseHeight == 0) baseHeight = ClientSize.Height;
            int extra = logBox.Bottom - baseHeight + (int)(24 * DeviceDpi / 96f);
            ClientSize = new Size(ClientSize.Width, show ? baseHeight + extra : baseHeight);
            details.Text = show ? "Скрыть подробности" : "Подробнее";
        }

        protected override void OnShown(EventArgs e) { base.OnShown(e); baseHeight = ClientSize.Height; }

        void AcceptButtonLike()
        {
            KeyPreview = true;
            KeyDown += delegate(object s, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Enter && !working) { if (finished) Close(); else Go(); }
                if (e.KeyCode == Keys.Escape && !working) Close();
            };
        }

        protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); Ui.DarkTitle(this); }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            float k = DeviceDpi / 96f;
            // Вордмарк как в Spotify: Gabriola, градиент от светлого акцента к акценту
            using (Font f = new Font("Gabriola", 46f * k, FontStyle.Bold, GraphicsUnit.Pixel))
            {
                SizeF sz = g.MeasureString("rafferty", f);
                RectangleF r = new RectangleF(30 * k, 18 * k, sz.Width, sz.Height);
                using (LinearGradientBrush b = new LinearGradientBrush(r, Palette.AccentLight, Palette.Accent, 0f))
                    g.DrawString("rafferty", f, b, r.Location);
                using (SolidBrush dot = new SolidBrush(Palette.Accent))
                    g.FillEllipse(dot, r.Right - 4 * k, r.Top + sz.Height * 0.62f, 7 * k, 7 * k);
            }
            using (Font f = new Font("Segoe UI", 10f))
                TextRenderer.DrawText(g, "Плагины, темы, тексты на весь экран и Sound Booster для Spotify", f, new Point((int)(36 * k), (int)(86 * k)), Palette.Sub);
            using (Font f = new Font("Segoe UI Semibold", 9f))
            {
                string v = "версия " + pkgVersion;
                Size vs = TextRenderer.MeasureText(v, f);
                Rectangle pill = new Rectangle(ClientSize.Width - (int)(36 * k) - vs.Width - (int)(20 * k), (int)(34 * k), vs.Width + (int)(20 * k), (int)(26 * k));
                using (GraphicsPath p = Ui.Round(pill, pill.Height / 2)) using (SolidBrush b = new SolidBrush(Palette.Panel)) g.FillPath(b, p);
                TextRenderer.DrawText(g, v, f, pill, Palette.AccentLight, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
            }
            using (Pen p = new Pen(Palette.Line)) g.DrawLine(p, 36 * k, 118 * k, ClientSize.Width - 36 * k, 118 * k);
        }

        void Log(string line)
        {
            if (InvokeRequired) { BeginInvoke(new Action<string>(Log), line); return; }
            logBox.AppendText((logBox.TextLength > 0 ? "\r\n" : "") + line);
        }
        void Step(string text)
        {
            if (InvokeRequired) { BeginInvoke(new Action<string>(Step), text); return; }
            status.ForeColor = Palette.Text;
            status.Text = text;
            Log("> " + text);
        }

        void Go()
        {
            if (!uninstallMode && !Core.SpotifyInstalled())
            {
                status.ForeColor = Palette.Err;
                status.Text = "Spotify не найден: сначала установите его с spotify.com/download.";
                return;
            }
            working = true;
            bar.Visible = true;
            details.Visible = true;
            main.Enabled = false; second.Enabled = false;
            autostart.Enabled = false; restart.Enabled = false;
            bar.Start();
            bool auto = autostart.Checked, rs = restart.Checked;
            Thread t = new Thread(delegate()
            {
                string error = null;
                try
                {
                    if (uninstallMode) Core.Uninstall(Step, Log);
                    else Core.Install(auto, rs, Step, Log);
                }
                catch (Exception ex) { error = ex.Message; }
                BeginInvoke(new Action(delegate { Done(error); }));
            });
            t.IsBackground = true;
            t.Start();
        }

        void Done(string error)
        {
            working = false;
            if (error != null)
            {
                bar.Finish(Palette.Err);
                status.ForeColor = Palette.Err;
                status.Text = "Ошибка: " + error;
                Log("[x] " + error);
                ShowLog(true);
                main.Text = "Повторить"; main.Enabled = true; second.Enabled = true;
                autostart.Enabled = true; restart.Enabled = true;
                return;
            }
            finished = true;
            bar.Finish(Palette.Ok);
            status.ForeColor = Palette.Ok;
            if (uninstallMode)
            {
                status.Text = "Rafferty удалён. Spotify в исходном виде.";
                deleteHome = true;
            }
            else
            {
                status.Text = restart.Checked
                    ? "Готово! Rafferty " + pkgVersion + " установлен, Spotify перезапущен."
                    : "Готово! Rafferty " + pkgVersion + " появится при следующем запуске Spotify.";
                Log("Меню Rafferty: логотип rafferty рядом со стрелками или Ctrl+Shift+K.");
                Log("Команда в терминале: rafferty-spotify status | update | uninstall");
            }
            main.Text = "Закрыть"; main.Enabled = true;
            second.Visible = false;
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (working) { e.Cancel = true; return; }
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
                MessageBox.Show("Установщик собран без архива Rafferty. Скачайте RaffertySetup.exe со страницы релизов:\nhttps://github.com/" + Core.Repo + "/releases", "Rafferty", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 2;
            }
            if (quiet)
            {
                try
                {
                    Action<string> sink = delegate(string line) { Console.WriteLine(line); };
                    if (uninstall) { Core.Uninstall(sink, sink); Core.DeleteHomeAfterExit(); }
                    else Core.Install(true, false, sink, sink);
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
