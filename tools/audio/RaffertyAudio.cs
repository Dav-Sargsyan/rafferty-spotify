// Rafferty Audio: усилитель громкости для Spotify Desktop (Windows 10 2004+).
//
// Spotify играет музыку нативным движком, мимо страницы, поэтому усилить её изнутри клиента
// нельзя. Модуль берёт звук только процесса Spotify (WASAPI process loopback), усиливает его,
// пропускает через ограничитель (без хрипа) и отдаёт на устройство вывода. Оригинальный звук
// Spotify на это время глушится в микшере Windows и возвращается, когда усиление 100%,
// Spotify закрыт или модуль завершён.
//
// Управление: http://127.0.0.1:47801 только со страницы Spotify (проверяется Origin).
//   GET /status        состояние
//   GET /boost?v=200   усиление в процентах (100–400)
//   GET /eq, /hp, /level   эквалайзер, коррекция наушников, ровная громкость
//   GET /events        ждёт события: клавиша из игры, сменились наушники
//   GET /overlay/…, POST /overlay/song   текст песни поверх окон (Overlay.cs)
// Пока звук не нужно менять, модуль его не трогает и почти не работает: ждёт команды.
//
// Сборка: csc /target:winexe /optimize /out:rafferty-audio.exe RaffertyAudio.cs Overlay.cs (см. build.mjs)

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace RaffertyAudio
{
    // ---------- COM: Core Audio ----------

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumeratorCom { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
    }

    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection
    {
        [PreserveSig] int GetCount(out uint count);
        [PreserveSig] int Item(uint index, out IMMDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        [PreserveSig] int OpenPropertyStore(int access, out IntPtr store);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioClient
    {
        [PreserveSig] int Initialize(int shareMode, uint streamFlags, long bufferDuration, long periodicity, IntPtr format, IntPtr sessionGuid);
        [PreserveSig] int GetBufferSize(out uint frames);
        [PreserveSig] int GetStreamLatency(out long latency);
        [PreserveSig] int GetCurrentPadding(out uint padding);
        [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
        [PreserveSig] int GetMixFormat(out IntPtr format);
        [PreserveSig] int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(IntPtr handle);
        [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioCaptureClient
    {
        [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
        [PreserveSig] int ReleaseBuffer(uint frames);
        [PreserveSig] int GetNextPacketSize(out uint frames);
    }

    [ComImport, Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioRenderClient
    {
        [PreserveSig] int GetBuffer(uint frames, out IntPtr data);
        [PreserveSig] int ReleaseBuffer(uint frames, uint flags);
    }

    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2
    {
        [PreserveSig] int GetAudioSessionControl(IntPtr sessionGuid, int flags, out IntPtr control);
        [PreserveSig] int GetSimpleAudioVolume(IntPtr sessionGuid, int flags, out IntPtr volume);
        [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
    }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator
    {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session);
    }

    [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2
    {
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName(out IntPtr name);
        [PreserveSig] int SetDisplayName(IntPtr name, IntPtr context);
        [PreserveSig] int GetIconPath(out IntPtr path);
        [PreserveSig] int SetIconPath(IntPtr path, IntPtr context);
        [PreserveSig] int GetGroupingParam(out Guid grouping);
        [PreserveSig] int SetGroupingParam(IntPtr grouping, IntPtr context);
        [PreserveSig] int RegisterAudioSessionNotification(IntPtr client);
        [PreserveSig] int UnregisterAudioSessionNotification(IntPtr client);
        [PreserveSig] int GetSessionIdentifier(out IntPtr id);
        [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr id);
        [PreserveSig] int GetProcessId(out uint pid);
    }

    [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISimpleAudioVolume
    {
        [PreserveSig] int SetMasterVolume(float level, IntPtr context);
        [PreserveSig] int GetMasterVolume(out float level);
        [PreserveSig] int SetMute(int mute, IntPtr context);
        [PreserveSig] int GetMute(out int mute);
    }

    [ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IActivateAudioInterfaceCompletionHandler
    {
        void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation);
    }

    [ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IActivateAudioInterfaceAsyncOperation
    {
        void GetActivateResult(out int hr, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    }

    [ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IAgileObject { }

    [ClassInterface(ClassInterfaceType.None), ComVisible(true)]
    public class ActivationHandler : IActivateAudioInterfaceCompletionHandler, IAgileObject
    {
        public readonly ManualResetEvent Done = new ManualResetEvent(false);
        public int Hr;
        public object Result;
        public void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation)
        {
            int hr; object o;
            operation.GetActivateResult(out hr, out o);
            Hr = hr; Result = o;
            Done.Set();
        }
    }

    static class Native
    {
        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool SetHandleInformation(IntPtr h, uint mask, uint flags);

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr hWnd);

        [DllImport("psapi.dll", SetLastError = true)]
        public static extern bool EmptyWorkingSet(IntPtr hProcess);

        [DllImport("Mmdevapi.dll", ExactSpelling = true, PreserveSig = false)]
        public static extern void ActivateAudioInterfaceAsync(
            [MarshalAs(UnmanagedType.LPWStr)] string deviceInterfacePath,
            [MarshalAs(UnmanagedType.LPStruct)] Guid riid,
            IntPtr activationParams,
            IActivateAudioInterfaceCompletionHandler completionHandler,
            out IActivateAudioInterfaceAsyncOperation operation);

        [DllImport("avrt.dll", CharSet = CharSet.Unicode)]
        public static extern IntPtr AvSetMmThreadCharacteristics(string taskName, ref uint taskIndex);
    }

    [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore
    {
        [PreserveSig] int GetCount(out uint n);
        [PreserveSig] int GetAt(uint i, IntPtr key);
        [PreserveSig] int GetValue(ref PropKey key, IntPtr value);
    }
    [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PropKey { public Guid Id; public int Pid; }

    // Что видит человек. Русский — в русской Windows, во всех остальных английский
    static class Lang
    {
        public static bool Ru = Array.IndexOf(new[] { "ru", "be" }, System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName) >= 0;
        public static string T(string en, string ru) { return Ru ? ru : en; }
    }

    static class Audio
    {
        [DllImport("ole32.dll")] static extern int PropVariantClear(IntPtr p);

        // Имя, как в списке звуковых устройств Windows
        public static string NameOf(IMMDevice dev)
        {
            IntPtr sp = IntPtr.Zero, v = Marshal.AllocHGlobal(24);
            try
            {
                for (int i = 0; i < 24; i += 4) Marshal.WriteInt32(v, i, 0);
                if (dev.OpenPropertyStore(0, out sp) < 0) return "";
                var store = (IPropertyStore)Marshal.GetObjectForIUnknown(sp);
                var key = new PropKey { Id = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), Pid = 14 };
                if (store.GetValue(ref key, v) < 0 || Marshal.ReadInt16(v) != 31) return "";
                string s = Marshal.PtrToStringUni(Marshal.ReadIntPtr(v, 8)) ?? "";
                PropVariantClear(v);
                return s;
            }
            catch { return ""; }
            finally { if (sp != IntPtr.Zero) Marshal.Release(sp); Marshal.FreeHGlobal(v); }
        }

        public static readonly Guid IID_IAudioClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
        public static readonly Guid IID_IAudioCaptureClient = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
        public static readonly Guid IID_IAudioRenderClient = new Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2");
        public static readonly Guid IID_IAudioSessionManager2 = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");

        public const uint STREAMFLAGS_LOOPBACK = 0x00020000;
        public const uint STREAMFLAGS_EVENTCALLBACK = 0x00040000;
        public const uint STREAMFLAGS_AUTOCONVERTPCM = 0x80000000;
        public const uint STREAMFLAGS_SRC_DEFAULT_QUALITY = 0x08000000;
        public const uint BUFFERFLAGS_SILENT = 0x2;

        public static void Check(int hr, string what)
        {
            if (hr < 0) throw new Exception(what + ": 0x" + hr.ToString("X8"), Marshal.GetExceptionForHR(hr));
        }

        public static IMMDevice DefaultRender()
        {
            var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();
            IMMDevice dev;
            Check(en.GetDefaultAudioEndpoint(0 /*eRender*/, 0 /*eConsole*/, out dev), Lang.T("output device", "устройство вывода"));
            return dev;
        }

        public static string DefaultId()
        {
            string id = null;
            try { DefaultRender().GetId(out id); } catch { }
            return id;
        }

        public static List<IMMDevice> ActiveRenderDevices()
        {
            var list = new List<IMMDevice>();
            var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();
            IMMDeviceCollection col;
            if (en.EnumAudioEndpoints(0 /*eRender*/, 1 /*DEVICE_STATE_ACTIVE*/, out col) < 0) return list;
            uint n; col.GetCount(out n);
            for (uint i = 0; i < n; i++) { IMMDevice d; if (col.Item(i, out d) >= 0) list.Add(d); }
            return list;
        }

        // WAVEFORMATEX: 32-bit float, стерео
        public static IntPtr FloatFormat(int rate)
        {
            IntPtr p = Marshal.AllocHGlobal(18);
            Marshal.WriteInt16(p, 0, 3);              // WAVE_FORMAT_IEEE_FLOAT
            Marshal.WriteInt16(p, 2, 2);              // каналы
            Marshal.WriteInt32(p, 4, rate);
            Marshal.WriteInt32(p, 8, rate * 8);       // байт в секунду
            Marshal.WriteInt16(p, 12, 8);             // байт на кадр
            Marshal.WriteInt16(p, 14, 32);
            Marshal.WriteInt16(p, 16, 0);
            return p;
        }

        public static int MixRate(IMMDevice dev)
        {
            object o; Guid iid = IID_IAudioClient;
            Check(dev.Activate(ref iid, 23, IntPtr.Zero, out o), "IAudioClient");
            var c = (IAudioClient)o;
            IntPtr f; Check(c.GetMixFormat(out f), Lang.T("device format", "формат устройства"));
            int rate = Marshal.ReadInt32(f, 4);
            Marshal.FreeCoTaskMem(f);
            Marshal.ReleaseComObject(c);
            return rate;
        }

        // Звук только процесса Spotify (и его дочерних процессов)
        public static IAudioClient ProcessLoopback(uint pid)
        {
            IntPtr prm = Marshal.AllocHGlobal(12);
            Marshal.WriteInt32(prm, 0, 1);            // AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK
            Marshal.WriteInt32(prm, 4, (int)pid);
            Marshal.WriteInt32(prm, 8, 0);            // PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE
            IntPtr pv = Marshal.AllocHGlobal(24);
            for (int i = 0; i < 24; i += 4) Marshal.WriteInt32(pv, i, 0);
            Marshal.WriteInt16(pv, 0, 65);            // VT_BLOB
            Marshal.WriteInt32(pv, 8, 12);
            Marshal.WriteIntPtr(pv, 16, prm);
            try
            {
                var h = new ActivationHandler();
                IActivateAudioInterfaceAsyncOperation op;
                Native.ActivateAudioInterfaceAsync("VAD\\Process_Loopback", IID_IAudioClient, pv, h, out op);
                if (!h.Done.WaitOne(5000)) throw new Exception(Lang.T("Spotify sound capture did not respond", "захват звука Spotify не ответил"));
                Check(h.Hr, Lang.T("Spotify sound capture", "захват звука Spotify"));
                return (IAudioClient)h.Result;
            }
            finally { Marshal.FreeHGlobal(pv); Marshal.FreeHGlobal(prm); }
        }
    }

    // ---------- Spotify: процесс и его сессии в микшере ----------

    static class Spotify
    {
        static readonly string StateFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "rafferty-spotify", "audio-muted.flag");
        static readonly object Sync = new object();

        // Компакт-режим: отдать Windows неиспользуемую память Spotify, как система делает со
        // свёрнутыми окнами. Нужные страницы вернутся сами при обращении; аудио не прерывается.
        public static long Trim()
        {
            long before = 0, after = 0;
            foreach (var p in Process.GetProcessesByName("Spotify"))
            {
                try
                {
                    p.Refresh(); before += p.WorkingSet64;
                    Native.EmptyWorkingSet(p.Handle);
                    p.Refresh(); after += p.WorkingSet64;
                }
                catch { }
            }
            return (before - after) / (1024 * 1024);
        }

        // Сколько памяти Spotify держит сейчас, МБ. 0 — он закрыт
        public static long MemoryMB()
        {
            long n = 0;
            foreach (var p in Process.GetProcessesByName("Spotify")) { try { n += p.WorkingSet64; } catch { } p.Dispose(); }
            return n / (1024 * 1024);
        }

        // Свёрнут в панель задач или спрятан к часам (тогда окна нет вовсе)
        public static bool Minimized()
        {
            foreach (var p in Process.GetProcessesByName("Spotify"))
            {
                IntPtr w = IntPtr.Zero;
                try { w = p.MainWindowHandle; } catch { }
                p.Dispose();
                if (w != IntPtr.Zero) return Native.IsIconic(w);
            }
            return true;
        }

        // Главный процесс Spotify. Список всех процессов — дорогой запрос, поэтому найденный помним, пока он жив
        static Process known; static int lookedAt = Environment.TickCount - 9999; static readonly object RootLock = new object();
        public static Process Root()
        {
            lock (RootLock)
            {
                if (known != null) { try { if (!known.HasExited) return known; } catch { } known = null; lookedAt = Environment.TickCount - 9999; }
                if (Environment.TickCount - lookedAt < 500) return null;
                lookedAt = Environment.TickCount;
                Process best = null; DateTime bestT = DateTime.MaxValue;
                foreach (var p in Process.GetProcessesByName("Spotify"))
                {
                    try { if (p.StartTime < bestT) { if (best != null) best.Dispose(); bestT = p.StartTime; best = p; continue; } } catch { }
                    p.Dispose();
                }
                return known = best;
            }
        }

        // Играет ли Spotify прямо сейчас (состояние его аудиосессии в Windows)
        public static bool Audible()
        {
            bool yes = false;
            ForEachSession(v => { int st; if (((IAudioSessionControl2)v).GetState(out st) >= 0 && st == 1) yes = true; });
            return yes;
        }

        public static bool IsForeground()
        {
            uint pid;
            Native.GetWindowThreadProcessId(Native.GetForegroundWindow(), out pid);
            var root = Root(); return root != null && (uint)root.Id == pid;
        }

        static void ForEachSession(Action<ISimpleAudioVolume> f)
        {
            var pids = new HashSet<uint>();
            foreach (var p in Process.GetProcessesByName("Spotify")) pids.Add((uint)p.Id);
            if (pids.Count == 0) return;
            foreach (var dev in Audio.ActiveRenderDevices())
            {
                object o; Guid iid = Audio.IID_IAudioSessionManager2;
                if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) < 0) continue;
                var mgr = (IAudioSessionManager2)o;
                IAudioSessionEnumerator en;
                if (mgr.GetSessionEnumerator(out en) < 0) continue;
                int n; en.GetCount(out n);
                for (int i = 0; i < n; i++)
                {
                    object s;
                    if (en.GetSession(i, out s) < 0) continue;
                    uint pid;
                    if (((IAudioSessionControl2)s).GetProcessId(out pid) < 0 || !pids.Contains(pid)) continue;
                    f((ISimpleAudioVolume)s);
                }
            }
        }

        // Захват идёт ПОСЛЕ громкости микшера (проверено: при выключенном звуке приходит тишина).
        // Поэтому Spotify не глушится, а убавляется до DuckLevel (−60 дБ, на слух не слышно),
        // а модуль умножает захваченный звук обратно. Float-тракт, потерь нет.
        public const float DuckLevel = 0.001f;

        // Возвращает исходную громкость Spotify в микшере (0..1)
        public static float Duck()
        {
            lock (Sync)
            {
                float orig = 0;
                ForEachSession(v => { float x; if (v.GetMasterVolume(out x) >= 0 && x > orig) orig = x; });
                if (orig < 0.02f) orig = 1f;   // остаток прошлого сбоя или сессии ещё нет
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(StateFile));
                    File.WriteAllText(StateFile, orig.ToString(System.Globalization.CultureInfo.InvariantCulture));
                }
                catch { }
                ForEachSession(v => v.SetMasterVolume(DuckLevel, IntPtr.Zero));
                return orig;
            }
        }

        // Spotify снова звучит сам (новый поток, другие колонки, ползунок в микшере): убавляем ещё раз
        public static void DuckAgain()
        {
            lock (Sync) { if (File.Exists(StateFile)) ForEachSession(v => v.SetMasterVolume(DuckLevel, IntPtr.Zero)); }
        }

        // Возвращает громкость Spotify, если её убавили мы (в том числе до сбоя модуля)
        public static void Restore()
        {
            lock (Sync)
            {
                if (!File.Exists(StateFile)) return;
                try
                {
                    float orig;
                    if (!float.TryParse(File.ReadAllText(StateFile).Trim(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out orig) || orig < 0.02f) orig = 1f;
                    ForEachSession(v => v.SetMasterVolume(orig, IntPtr.Zero));
                    File.Delete(StateFile);
                }
                catch (Exception e) { Program.Log("не удалось вернуть громкость Spotify: " + e.Message); }
            }
        }

        public static float[] GetVolumes()
        {
            var l = new List<float>();
            ForEachSession(v => { float x; int m; v.GetMasterVolume(out x); v.GetMute(out m); l.Add(m != 0 ? -x : x); });
            return l.ToArray();
        }

        public static void SetMuteRaw(bool mute) { ForEachSession(v => v.SetMute(mute ? 1 : 0, IntPtr.Zero)); }
        public static void SetVolumeRaw(float level) { ForEachSession(v => v.SetMasterVolume(level, IntPtr.Zero)); }
    }

    // ---------- Обработка: усиление + ограничитель с упреждением ----------

    class Dsp
    {
        const float Ceiling = 0.966f;   // −0,3 дБ
        readonly int L;
        readonly float[] dl, dr, need;
        int pos, hot;   // hot — сколько кадров в окне требуют ограничения
        float gain = 1f, env = 1f;
        readonly float attack, release, glide;

        public float InPeak, OutPeak;   // для журнала

        public Dsp(int rate, float initialGain)
        {
            gain = initialGain;
            L = Math.Max(8, rate * 2 / 1000);          // 2 мс упреждения
            dl = new float[L]; dr = new float[L]; need = new float[L];
            for (int i = 0; i < L; i++) need[i] = 1f;
            attack = 1f - (float)Math.Exp(-1.0 / (0.0004 * rate));
            release = 1f - (float)Math.Exp(-1.0 / (0.15 * rate));
            glide = 1f - (float)Math.Exp(-1.0 / (0.03 * rate));
        }

        // comp: возврат громкости, убавленной в микшере; target: усиление пользователя
        public void Process(float[] b, int frames, float comp, float target)
        {
            for (int i = 0; i < frames; i++)
            {
                gain += (target - gain) * glide;
                float l = b[2 * i] * comp, r = b[2 * i + 1] * comp;
                float a = Math.Max(Math.Abs(l), Math.Abs(r));
                if (a > InPeak) InPeak = a;
                float peak = a * gain;
                // Самый старый кадр уходит на выход: сначала учитываем всё окно, потом записываем новый
                float ol = dl[pos], or = dr[pos];
                float nd = peak > Ceiling ? Ceiling / peak : 1f;
                if (need[pos] < 1f) hot--;
                if (nd < 1f) hot++;
                need[pos] = nd;
                dl[pos] = l; dr[pos] = r;
                pos = pos + 1 == L ? 0 : pos + 1;

                float m = 1f;
                if (hot > 0) for (int k = 0; k < L; k++) if (need[k] < m) m = need[k];
                env += (m - env) * (m < env ? attack : release);

                float k2 = gain * env;
                ol *= k2; or *= k2;
                if (ol > 1f) ol = 1f; else if (ol < -1f) ol = -1f;
                if (or > 1f) or = 1f; else if (or < -1f) or = -1f;
                float op = Math.Max(Math.Abs(ol), Math.Abs(or));
                if (op > OutPeak) OutPeak = op;
                b[2 * i] = ol; b[2 * i + 1] = or;
            }
        }
    }


    // ---------- Эквалайзер и эффекты ----------
    // Настройки приходят из Rafferty (/eq) и подменяются целиком (неизменяемый объект),
    // звуковой поток замечает новую версию и пересчитывает коэффициенты.
    sealed class EqSettings
    {
        public static readonly int[] Freq = { 31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000 };
        public readonly float[] Bands = new float[10];   // дБ, −12…+12
        public float Bass;     // дБ, 0…+12, полка 90 Гц
        public float Reverb;   // 0…1
        public bool Eight;     // 8D
        public float EightSpeed = 0.08f;   // Гц
        public bool On;

        public bool Active
        {
            get
            {
                if (!On) return false;
                if (Bass > 0.05f || Reverb > 0.01f || Eight) return true;
                foreach (float b in Bands) if (Math.Abs(b) > 0.05f) return true;
                return false;
            }
        }

        // «NaN» и «Infinity» — тоже числа для TryParse, а в звуке они оставили бы тишину до перезапуска
        static bool Num(string t, out float f)
        {
            return float.TryParse(t, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out f)
                && !float.IsNaN(f) && !float.IsInfinity(f);
        }

        public static EqSettings Parse(string query)
        {
            var e = new EqSettings();
            foreach (var kv in query.Split('&'))
            {
                int i = kv.IndexOf('=');
                if (i <= 0) continue;
                string k = kv.Substring(0, i), v = Uri.UnescapeDataString(kv.Substring(i + 1));
                float f;
                if (k == "b")
                {
                    string[] parts = v.Split(',');
                    for (int j = 0; j < 10 && j < parts.Length; j++)
                        if (Num(parts[j], out f)) e.Bands[j] = Math.Max(-12f, Math.Min(12f, f));
                }
                else if (k == "bass" && Num(v, out f)) e.Bass = Math.Max(0f, Math.Min(12f, f));
                else if (k == "rev" && Num(v, out f)) e.Reverb = Math.Max(0f, Math.Min(1f, f));
                else if (k == "d8") e.Eight = v == "1";
                else if (k == "d8s" && Num(v, out f)) e.EightSpeed = Math.Max(0.02f, Math.Min(0.5f, f));
                else if (k == "on") e.On = v == "1";
            }
            return e;
        }

        public string ToQuery()
        {
            var ic = System.Globalization.CultureInfo.InvariantCulture;
            var sb = new StringBuilder("b=");
            for (int i = 0; i < 10; i++) { if (i > 0) sb.Append(','); sb.Append(Bands[i].ToString("0.#", ic)); }
            sb.Append("&bass=").Append(Bass.ToString("0.#", ic)).Append("&rev=").Append(Reverb.ToString("0.##", ic))
              .Append("&d8=").Append(Eight ? "1" : "0").Append("&d8s=").Append(EightSpeed.ToString("0.###", ic)).Append("&on=").Append(On ? "1" : "0");
            return sb.ToString();
        }
    }

    // Биквадратный фильтр (RBJ Audio EQ Cookbook), отдельное состояние на каждый канал
    sealed class Biquad
    {
        double b0, b1, b2, a1, a2;
        double l1, l2, r1, r2;   // transposed direct form II
        public bool Bypass = true;

        public void Peak(double rate, double f, double q, double db)
        {
            Bypass = Math.Abs(db) < 0.05;
            if (Bypass) return;
            double A = Math.Pow(10, db / 40), w = 2 * Math.PI * f / rate, al = Math.Sin(w) / (2 * q), c = Math.Cos(w);
            Set(1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A);
        }

        public void LowShelf(double rate, double f, double db)
        {
            Bypass = db < 0.05;
            if (Bypass) return;
            double A = Math.Pow(10, db / 40), w = 2 * Math.PI * f / rate, c = Math.Cos(w), s = Math.Sin(w);
            double al = s / 2 * Math.Sqrt(2), sa = 2 * Math.Sqrt(A) * al;
            Set(A * ((A + 1) - (A - 1) * c + sa), 2 * A * ((A - 1) - (A + 1) * c), A * ((A + 1) - (A - 1) * c - sa),
                (A + 1) + (A - 1) * c + sa, -2 * ((A - 1) + (A + 1) * c), (A + 1) + (A - 1) * c - sa);
        }

        public void Shelf(double rate, double f, double q, double db, bool high)
        {
            Bypass = Math.Abs(db) < 0.05;
            if (Bypass) return;
            double A = Math.Pow(10, db / 40), w = 2 * Math.PI * f / rate, c = Math.Cos(w), sa = 2 * Math.Sqrt(A) * Math.Sin(w) / (2 * q), k = high ? -1 : 1;
            Set(A * ((A + 1) - k * (A - 1) * c + sa), k * 2 * A * ((A - 1) - k * (A + 1) * c), A * ((A + 1) - k * (A - 1) * c - sa),
                (A + 1) + k * (A - 1) * c + sa, k * -2 * ((A - 1) + k * (A + 1) * c), (A + 1) + k * (A - 1) * c - sa);
        }

        void Set(double nb0, double nb1, double nb2, double na0, double na1, double na2)
        {
            b0 = nb0 / na0; b1 = nb1 / na0; b2 = nb2 / na0; a1 = na1 / na0; a2 = na2 / na0;
        }

        public void Run(ref float l, ref float r)
        {
            if (Bypass) return;
            double x = l, y = b0 * x + l1; l1 = b1 * x - a1 * y + l2; l2 = b2 * x - a2 * y; l = (float)y;
            x = r; y = b0 * x + r1; r1 = b1 * x - a1 * y + r2; r2 = b2 * x - a2 * y; r = (float)y;
        }
    }

    // Лёгкая реверберация (Freeverb: 4 гребенчатых + 2 всепропускающих фильтра на канал)
    sealed class Reverb
    {
        readonly float[][] comb, ap;
        readonly int[] ci, ai;
        readonly float[] store;
        const float Feedback = 0.82f, Damp = 0.25f, ApFeedback = 0.5f;

        public Reverb(int rate)
        {
            int[] cl = { 1116, 1188, 1277, 1356 }, al = { 556, 441 };
            double k = rate / 44100.0;
            comb = new float[8][]; ci = new int[8]; store = new float[8];
            for (int i = 0; i < 8; i++) comb[i] = new float[(int)((cl[i % 4] + (i >= 4 ? 23 : 0)) * k)];
            ap = new float[4][]; ai = new int[4];
            for (int i = 0; i < 4; i++) ap[i] = new float[(int)((al[i % 2] + (i >= 2 ? 23 : 0)) * k)];
        }

        public void Run(ref float l, ref float r, float mix)
        {
            float input = (l + r) * 0.015f + 1e-18f;
            float ol = 0, or = 0;
            for (int i = 0; i < 8; i++)
            {
                float[] buf = comb[i];
                float y = buf[ci[i]];
                store[i] = y * (1 - Damp) + store[i] * Damp;
                buf[ci[i]] = input + store[i] * Feedback;
                if (++ci[i] >= buf.Length) ci[i] = 0;
                if (i < 4) ol += y; else or += y;
            }
            for (int i = 0; i < 4; i++)
            {
                float[] buf = ap[i];
                float b = buf[ai[i]];
                float x = i < 2 ? ol : or;
                float y = -x + b;
                buf[ai[i]] = x + b * ApFeedback;
                if (++ai[i] >= buf.Length) ai[i] = 0;
                if (i < 2) ol = y; else or = y;
            }
            l = l * (1 - mix * 0.35f) + ol * mix * 3f;
            r = r * (1 - mix * 0.35f) + or * mix * 3f;
        }
    }

    sealed class EqChain
    {
        readonly int rate;
        readonly Biquad[] bands = new Biquad[10];
        readonly Biquad bass = new Biquad();
        readonly Reverb reverb;
        EqSettings cur;
        double phase;

        public EqChain(int rate)
        {
            this.rate = rate;
            for (int i = 0; i < 10; i++) bands[i] = new Biquad();
            reverb = new Reverb(rate);
        }

        void Apply(EqSettings s)
        {
            cur = s;
            for (int i = 0; i < 10; i++) bands[i].Peak(rate, Math.Min(EqSettings.Freq[i], rate * 0.45), 1.1, s.On ? s.Bands[i] : 0);
            bass.LowShelf(rate, 90, s.On ? s.Bass : 0);
        }

        public void Process(float[] b, int frames, EqSettings s)
        {
            if (!ReferenceEquals(s, cur)) Apply(s);
            if (!s.On) return;
            bool rev = s.Reverb > 0.01f || s.Eight;
            float mix = Math.Max(s.Reverb, s.Eight ? 0.18f : 0f);
            double step = 2 * Math.PI * s.EightSpeed / rate;
            for (int i = 0; i < frames; i++)
            {
                // Крошечная добавка: затухающие до нуля хвосты фильтров иначе в десятки раз замедляют процессор
                float l = b[2 * i] + 1e-18f, r = b[2 * i + 1] + 1e-18f;
                bass.Run(ref l, ref r);
                for (int k = 0; k < 10; k++) bands[k].Run(ref l, ref r);
                if (s.Eight)
                {
                    // Звук медленно ходит по кругу: равномощное панорамирование
                    phase += step; if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
                    double pan = (Math.Sin(phase) + 1) * Math.PI / 4;
                    float m = (l + r) * 0.5f, sd = (l - r) * 0.5f;
                    float gl = (float)(Math.Cos(pan) * 1.41421356), gr = (float)(Math.Sin(pan) * 1.41421356);
                    l = m * gl + sd * 0.35f; r = m * gr - sd * 0.35f;
                }
                if (rev) reverb.Run(ref l, ref r, mix);
                b[2 * i] = l; b[2 * i + 1] = r;
            }
        }
    }

    // ---------- Коррекция под наушники ----------
    // Фильтры из открытой базы AutoEq (MIT): тип, частота, подъём, добротность. Для каждого
    // устройства вывода хранится своя коррекция: наушники поменяли — она поменялась сама.
    sealed class HpProfile
    {
        public string Name = ""; public float Preamp;
        public readonly List<double[]> Filters = new List<double[]>();   // { тип 0 PK / 1 LSC / 2 HSC, Гц, дБ, Q }
        string raw = "";

        public static HpProfile Parse(string name, string preamp, string filters)
        {
            var ic = System.Globalization.CultureInfo.InvariantCulture; var fl = System.Globalization.NumberStyles.Float;
            var h = new HpProfile { Name = name.Replace('|', ' ').Replace('\n', ' ').Replace('\r', ' ') }; double v;
            if (double.TryParse(preamp, fl, ic, out v) && !double.IsNaN(v)) h.Preamp = (float)Math.Max(-30, Math.Min(0, v));
            foreach (string one in filters.Split(';'))
            {
                string[] p = one.Split(','); double f, g, q;
                if (p.Length != 4 || h.Filters.Count >= 20) continue;
                int type = p[0] == "PK" ? 0 : p[0] == "LSC" ? 1 : p[0] == "HSC" ? 2 : -1;
                if (type < 0 || !double.TryParse(p[1], fl, ic, out f) || !double.TryParse(p[2], fl, ic, out g) || !double.TryParse(p[3], fl, ic, out q)) continue;
                if (!(f >= 10 && f <= 22000) || !(Math.Abs(g) <= 24) || !(q >= 0.1 && q <= 20)) continue;
                h.Filters.Add(new[] { type, f, g, q });
                h.raw += (h.raw.Length > 0 ? ";" : "") + string.Format(ic, "{0},{1:0.#},{2:0.##},{3:0.###}", p[0], f, g, q);
            }
            return h.Filters.Count > 0 ? h : null;
        }
        public string Save(string dev) { return dev + "|" + Name + "|" + Preamp.ToString("0.##", System.Globalization.CultureInfo.InvariantCulture) + "|" + raw; }
    }

    static class Phones
    {
        static readonly string FileName = Path.Combine(Program.Home, "audio-hp.txt");
        static readonly object Sync = new object();
        static readonly Dictionary<string, HpProfile> all = new Dictionary<string, HpProfile>();
        public static volatile HpProfile Current;          // для устройства, на котором сейчас звук
        public static volatile string DevId = "", DevName = "";

        public static void Load()
        {
            foreach (string line in Program.ReadText(FileName).Split('\n'))
            {
                string[] p = line.Trim().Split('|');
                if (p.Length == 4) { var h = HpProfile.Parse(p[1], p[2], p[3]); if (h != null) all[p[0]] = h; }
            }
            Refresh();
        }
        public static void Set(string dev, HpProfile h)
        {
            lock (Sync)
            {
                if (h == null) all.Remove(dev); else all[dev] = h;
                var sb = new StringBuilder(); foreach (var kv in all) sb.Append(kv.Value.Save(kv.Key)).Append('\n');
                try { File.WriteAllText(FileName, sb.ToString()); } catch { }
            }
            Pick();
        }
        static void Pick() { HpProfile h; lock (Sync) Current = all.TryGetValue(DevId, out h) ? h : null; }

        // true — звук ушёл на другое устройство
        public static bool Refresh()
        {
            try
            {
                var d = Audio.DefaultRender(); string id; d.GetId(out id);
                if (id == null || id == DevId) return false;
                DevName = Audio.NameOf(d); DevId = id; Pick();
                return true;
            }
            catch { return false; }
        }
        public static bool Any { get { lock (Sync) return all.Count > 0; } }
    }

    sealed class HpChain
    {
        readonly int rate; readonly Biquad[] f = new Biquad[20]; HpProfile cur; int n; float pre = 1f;
        public HpChain(int rate) { this.rate = rate; for (int i = 0; i < 20; i++) f[i] = new Biquad(); }

        public void Process(float[] b, int frames, HpProfile h)
        {
            if (!ReferenceEquals(h, cur))
            {
                cur = h; n = h == null ? 0 : h.Filters.Count;
                for (int i = 0; i < n; i++)
                {
                    double[] x = h.Filters[i]; double hz = Math.Min(x[1], rate * 0.45);
                    f[i] = new Biquad();
                    if (x[0] == 0) f[i].Peak(rate, hz, x[3], x[2]); else f[i].Shelf(rate, hz, x[3], x[2], x[0] == 2);
                }
                pre = h == null ? 1f : (float)Math.Pow(10, h.Preamp / 20);
            }
            if (cur == null) return;
            for (int i = 0; i < frames; i++)
            {
                float l = b[2 * i] * pre + 1e-18f, r = b[2 * i + 1] * pre + 1e-18f;
                for (int k = 0; k < n; k++) f[k].Run(ref l, ref r);
                b[2 * i] = l; b[2 * i + 1] = r;
            }
        }
    }

    // ---------- Ровная громкость ----------
    // Gain — поправка для песни целиком, её считает страница по громкости записи из Spotify.
    // Ночной режим сжимает разницу между тихим и громким внутри песни. Порог у него не в децибелах,
    // а относительно среднего уровня самой песни, поэтому ползунок громкости его не сбивает.
    sealed class LevelSettings { public bool On; public float Gain; public int Night; }

    sealed class LevelChain
    {
        readonly int rate; float gain = 1f, comp = 1f, target = 1f; double slow = -1, fast; int learn, tick;
        readonly double aSlow, aLearn, aUp, aDown; readonly float glide, cUp, cDown;
        public static int Relearn;   // страница двигала громкость: средний уровень измеряем заново

        public LevelChain(int rate)
        {
            this.rate = rate; learn = rate;
            aSlow = 1 - Math.Exp(-1.0 / (9.0 * rate)); aLearn = 1 - Math.Exp(-1.0 / (0.25 * rate));
            aUp = 1 - Math.Exp(-1.0 / (0.008 * rate)); aDown = 1 - Math.Exp(-1.0 / (0.12 * rate));
            glide = 1f - (float)Math.Exp(-1.0 / (0.25 * rate)); cDown = 1f - (float)Math.Exp(-1.0 / (0.012 * rate)); cUp = 1f - (float)Math.Exp(-1.0 / (0.35 * rate));
        }

        public void Process(float[] b, int frames, LevelSettings s)
        {
            bool night = s.On && s.Night > 0;
            float want = s.On ? (float)Math.Pow(10, s.Gain / 20) : 1f;
            if (!night && comp == 1f && Math.Abs(gain - want) < 1e-4f && Math.Abs(want - 1f) < 1e-4f) { gain = want; return; }
            if (Interlocked.Exchange(ref Relearn, 0) == 1) learn = rate;
            double ratio = s.Night >= 2 ? 0.78 : 0.55, lift = s.Night >= 2 ? 0.5 : 0.3, liftMax = s.Night >= 2 ? 9 : 5;
            for (int i = 0; i < frames; i++)
            {
                float l = b[2 * i], r = b[2 * i + 1];
                if (night)
                {
                    double e = (l * l + r * r) * 0.5;
                    if (slow < 0) slow = fast = e;
                    fast += (e - fast) * (e > fast ? aUp : aDown);
                    if (fast > 1e-7) { slow += (e - slow) * (learn > 0 ? aLearn : aSlow); if (learn > 0) learn--; }   // тишина между песнями средний уровень не портит
                    if ((++tick & 31) == 0)
                    {
                        if (fast <= 1e-7 || slow <= 1e-9) target = 1f;
                        else
                        {
                            double over = 10 * Math.Log10(fast / slow);
                            double db = over > 1 ? -(over - 1) * ratio : over < -3 ? Math.Min(liftMax, (-over - 3) * lift) : 0;
                            target = (float)Math.Pow(10, db / 20);
                        }
                    }
                }
                else target = 1f;
                comp += (target - comp) * (target < comp ? cDown : cUp);
                if (!night && Math.Abs(comp - 1f) < 1e-4f) comp = 1f;
                gain += (want - gain) * glide;
                float k = gain * comp;
                b[2 * i] = l * k; b[2 * i + 1] = r * k;
            }
        }
    }

    // ---------- Автообновление ----------
    // 1) Spotify обновился → xpui.spa заменён чистым → rafferty.ps1 repair (без опроса: FileSystemWatcher).
    // 2) Через 90 с после запуска и раз в 6 часов → rafferty.ps1 update (новая версия из GitHub).
    // Сама логика — в rafferty.ps1, модуль только вовремя её запускает.

    static class Updater
    {
        static Timer poll, periodic;
        static Process running;
        static readonly object Sync = new object();

        static readonly string SpotifyDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Spotify");
        static readonly string Spa = Path.Combine(SpotifyDir, "Apps", "xpui.spa");

        public static void Start()
        {
            // Обновление Spotify заменяет xpui.spa чистым. Раз в 2 секунды смотрим дату и размер
            // файла (это почти бесплатно) и возвращаем патч сразу, как файл дописан.
            // Опрос вместо FileSystemWatcher: не умирает, если папку Spotify пересоздали.
            poll = new Timer(_ => { try { Poll(); } catch (Exception e) { Program.Log("проверка патча: " + e.Message); } finally { poll.Change(2000, Timeout.Infinite); } }, null, 1000, Timeout.Infinite);
            periodic = new Timer(_ => { if (Enabled) Run("update"); }, null, 90000, 6 * 3600 * 1000);
        }

        static string seen, handled;          // отпечаток файла: последний увиденный и уже проверенный
        static int seenAt, retryAt = Environment.TickCount, fails;
        static DateTime loadedClean = DateTime.MinValue;   // Spotify, запущенный раньше этого момента, загрузился без патча
        static int silentSince;

        static void Poll()
        {
            RestartIfNeeded();
            var f = new FileInfo(Spa);
            if (!f.Exists) { seen = null; return; }
            string st = f.Length + "|" + f.LastWriteTimeUtc.Ticks;
            int now = Environment.TickCount;
            if (st != seen) { seen = st; seenAt = now; return; }
            if (st == handled || now - seenAt < 1500 || now - retryAt < 0 || Busy) return;
            bool ok;
            try { ok = IsPatched(); } catch { return; }   // ещё пишется
            if (ok)
            {
                // Патч вернули мы: всё, что запущено раньше этой записи файла, загрузилось без него
                if (fails > 0) { loadedClean = f.LastWriteTime; silentSince = now; }
                handled = st; fails = 0;
                return;
            }
            fails++;
            retryAt = now + Math.Min(600000, 15000 * fails);
            Run("repair");
        }

        static bool IsPatched()
        {
            using (var fs = new FileStream(Spa, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var zip = new System.IO.Compression.ZipArchive(fs, System.IO.Compression.ZipArchiveMode.Read))
            {
                var e = zip.GetEntry("index.html");
                if (e == null) return true;   // незнакомый формат: не трогаем
                using (var r = new StreamReader(e.Open(), Encoding.UTF8)) return r.ReadToEnd().Contains("<!--rafferty-->");
            }
        }

        // Патч вернули, но Spotify уже успел открыться без него. Сразу после обновления его
        // перезапускает сам rafferty.ps1. Здесь остальные случаи: ждём, пока музыка молчит
        // и окно Spotify не на переднем плане, чтобы не мешать.
        static void RestartIfNeeded()
        {
            if (loadedClean == DateTime.MinValue || Busy) return;
            Process root = Spotify.Root();
            if (root == null || root.StartTime > loadedClean) { loadedClean = DateTime.MinValue; return; }
            if (handled != seen || seen == null) return;   // файл снова меняется
            int now = Environment.TickCount;
            if (Spotify.Audible() || Spotify.IsForeground()) { silentSince = now; return; }
            if (now - silentSince < 5000) return;
            Program.Log("Spotify открыт без патча и не используется: перезапускаю");
            loadedClean = DateTime.MinValue;
            foreach (var p in Process.GetProcessesByName("Spotify")) { try { p.Kill(); } catch { } }
            Thread.Sleep(800);
            try { Process.Start(new ProcessStartInfo(Path.Combine(SpotifyDir, "Spotify.exe")) { UseShellExecute = true }); }
            catch (Exception e) { Program.Log("запуск Spotify: " + e.Message); }
        }

        // Автообновление выключают в настройках Rafferty: флаг-файл рядом с модулем.
        // Починка патча после обновления Spotify работает всегда.
        static string OffFlag { get { return Path.Combine(Program.Home, "autoupdate-off.flag"); } }
        public static bool Enabled { get { return !File.Exists(OffFlag); } }
        public static void SetEnabled(bool on)
        {
            try { if (on) File.Delete(OffFlag); else File.WriteAllText(OffFlag, "off"); } catch { }
        }
        public static bool Busy { get { lock (Sync) return running != null && !running.HasExited; } }

        public static bool RunNow() { return Run("update"); }

        static bool Run(string action)
        {
            lock (Sync)
            {
                if (running != null && !running.HasExited) return false;
                string script = Path.Combine(Program.Home, "rafferty.ps1");
                if (!File.Exists(script)) return false;
                try
                {
                    // UseShellExecute: иначе скрипт унаследует слушающий сокет модуля, порт останется занят,
                    // и после автообновления новый модуль не сможет запуститься
                    var psi = new ProcessStartInfo("powershell.exe",
                        "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + script + "\" " + action)
                    { UseShellExecute = true, WindowStyle = ProcessWindowStyle.Hidden };
                    running = Process.Start(psi);
                    Program.Log("автообновление: " + action);
                    return true;
                }
                catch (Exception e) { Program.Log("автообновление: " + e.Message); return false; }
            }
        }
    }

    // ---------- Модуль ----------

    // Файлы переводчика для страницы: движок лежит внутри модуля, модели качаем у Mozilla один раз и храним
    // на диске. Адрес страница не выбирает: только путь к модели в хранилище Firefox Translations.
    static class Translate
    {
        const string Base = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/";
        static readonly System.Text.RegularExpressions.Regex Model = new System.Text.RegularExpressions.Regex(@"^models/[a-z_]{2,8}-[a-z_]{2,8}/[A-Za-z0-9_-]{4,80}/exported/[A-Za-z0-9._-]{4,80}\.gz$");
        static readonly Dictionary<string, object> Locks = new Dictionary<string, object>();

        public static void Serve(TcpClient c, Stream s, string f, string origin)
        {
            c.SendTimeout = 30000;
            if (f == "engine.js.gz" || f == "engine.wasm.gz")
            {
                using (var r = System.Reflection.Assembly.GetExecutingAssembly().GetManifestResourceStream(f))
                {
                    if (r == null) { Program.Reply(s, "404 Not Found", "{\"ok\":false}", origin); return; }
                    Program.ReplyHead(s, origin, r.Length); r.CopyTo(s); return;
                }
            }
            bool list = f == "db/models.json";
            if (!list && (!Model.IsMatch(f) || f.Contains(".."))) { Program.Reply(s, "400 Bad Request", "{\"ok\":false}", origin); return; }
            string file = Path.Combine(Program.Home, "translate", f.Replace('/', Path.DirectorySeparatorChar));
            object gate; lock (Locks) { if (!Locks.TryGetValue(f, out gate)) Locks[f] = gate = new object(); }
            lock (gate)
            {
                var have = new FileInfo(file);
                if (have.Exists && (!list || DateTime.UtcNow - have.LastWriteTimeUtc < TimeSpan.FromDays(30))) { Send(s, file, origin); return; }
                bool started = false;
                try { Download(s, f, file, origin, ref started); }
                catch (Exception e)
                {
                    Program.Log("переводчик: " + f + ": " + e.Message);
                    if (started) return;   // страница увидит, что файл пришёл не целиком
                    if (have.Exists) Send(s, file, origin); else Program.Reply(s, "502 Bad Gateway", "{\"ok\":false}", origin);
                }
            }
        }

        static void Send(Stream s, string file, string origin)
        {
            using (var r = File.OpenRead(file)) { Program.ReplyHead(s, origin, r.Length); r.CopyTo(s); }
        }

        // Отдаём странице по мере скачивания: она показывает, сколько уже пришло
        static void Download(Stream s, string f, string file, string origin, ref bool started)
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            if (ServicePointManager.DefaultConnectionLimit < 8) ServicePointManager.DefaultConnectionLimit = 8;
            var q = (HttpWebRequest)WebRequest.Create(Base + f);
            q.UserAgent = "rafferty"; q.Timeout = 15000; q.ReadWriteTimeout = 30000; q.AllowAutoRedirect = false;
            string tmp = file + ".tmp";
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            using (var r = (HttpWebResponse)q.GetResponse())
            {
                long want = r.ContentLength, got = 0;
                if (r.StatusCode != HttpStatusCode.OK || want <= 0 || want > 120L * 1024 * 1024) throw new Exception("ответ " + (int)r.StatusCode + ", размер " + want);
                started = true;
                bool page = true;
                Program.ReplyHead(s, origin, want);
                using (var from = r.GetResponseStream())
                using (var to = File.Create(tmp))
                {
                    var b = new byte[81920]; int n;
                    while ((n = from.Read(b, 0, b.Length)) > 0)
                    {
                        to.Write(b, 0, n); got += n;
                        // Страницу могли закрыть: докачиваем всё равно, пригодится в следующий раз
                        if (page) try { s.Write(b, 0, n); } catch { page = false; }
                    }
                }
                if (got != want) { File.Delete(tmp); throw new Exception("пришло " + got + " из " + want); }
                if (File.Exists(file)) File.Delete(file);
                File.Move(tmp, file);
            }
        }
    }

    // Пока Spotify свёрнут, память ему почти не нужна: возвращаем её Windows. Первый раз через три минуты
    // (вдруг свернули на секунду), потом не чаще раза в десять минут и только если он снова набрал лишнего.
    static class AutoTrim
    {
        const int Wait = 180, Again = 600, GrowMB = 150;
        public static volatile bool On;
        static long since = -1, last, lastMB;
        static volatile int freed;
        public static int Freed { get { return freed; } }

        // Пора ли чистить. now — секунды
        public static bool Due(bool minimized, long mb, long now)
        {
            if (!On || !minimized || mb == 0) { since = -1; return false; }
            if (since < 0) { since = now; last = 0; }
            if (now - since < Wait) return false;
            return last == 0 || (now - last >= Again && mb > lastMB + GrowMB);
        }
        public static void Done(long mb, long now) { last = Math.Max(1, now); lastMB = mb; }

        public static void Check()
        {
            if (!On && since < 0) return;
            long mb = Spotify.MemoryMB(), now = Stopwatch.GetTimestamp() / Stopwatch.Frequency;
            if (!Due(mb > 0 && Spotify.Minimized(), mb, now)) return;
            int got = (int)Spotify.Trim();
            freed += Math.Max(0, got);
            Done(Spotify.MemoryMB(), now);
            Program.Log("Spotify свёрнут: освобождено " + got + " МБ");
        }
    }

    static class Program
    {
        const int Port = 47801;
        const string AllowedOrigin = "https://xpui.app.spotify.com";
        public const string Version = "20";

        static volatile int targetPct = 100;
        static volatile EqSettings eq = new EqSettings();
        static readonly string EqFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "rafferty-spotify", "audio-eq.txt");
        static volatile LevelSettings level = new LevelSettings();
        static readonly string LevelFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "rafferty-spotify", "audio-level.txt");
        // Звук идёт через модуль, только когда он что-то меняет
        static bool Need() { return targetPct > 100 || eq.Active || level.On || Phones.Current != null; }

        // Сменились наушники или колонки: у каждого устройства своя коррекция. Следим, только если есть для кого.
        static void WatchDevice()
        {
            int n = 0;
            while (true)
            {
                Thread.Sleep(1500);
                if (n == 12) { GC.Collect(); try { Native.EmptyWorkingSet(Process.GetCurrentProcess().Handle); } catch { } }   // после запуска
                if (++n % 10 == 0) { try { AutoTrim.Check(); } catch (Exception e) { Log("память: " + e.Message); } }
                if (!Phones.Any && !Signals.Listening) continue;
                if (Phones.Refresh()) { Wake.Set(); Signals.Push("device"); }
            }
        }
        static volatile bool active;
        static volatile string lastError = "";
        static readonly AutoResetEvent Wake = new AutoResetEvent(false);
        static readonly string LogFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "rafferty-spotify", "audio.log");

        public static readonly string Home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "rafferty-spotify");
        static readonly string BoostFile = Path.Combine(Home, "audio-boost.txt");

        public static string ReadText(string path)
        {
            try { return File.Exists(path) ? File.ReadAllText(path).Trim() : ""; } catch { return ""; }
        }

        public static void Log(string s)
        {
            try
            {
                var f = new FileInfo(LogFile);
                if (f.Exists && f.Length > 256 * 1024) f.Delete();   // журнал не растёт без конца
            }
            catch { }
            try { File.AppendAllText(LogFile, DateTime.Now.ToString("HH:mm:ss ") + s + Environment.NewLine); } catch { }
        }

        [MTAThread]
        static int Main(string[] args)
        {
            if (args.Length >= 2 && args[0] == "--probe") return Probe(args[1]);
            if (args.Length >= 1 && args[0] == "--restore") { Spotify.Restore(); return 0; }   // для установщика после остановки модуля
            if (args.Length >= 2 && args[0] == "--guard") return Guard(args[1]);
            int old;   // перезапуск после сбоя: ждём, пока упавший модуль закроется
            if (args.Length >= 2 && args[0] == "--after" && int.TryParse(args[1], out old)) try { Process.GetProcessById(old).WaitForExit(10000); } catch { }
            System.Runtime.GCSettings.LatencyMode = System.Runtime.GCLatencyMode.Batch;
            ThreadPool.SetMinThreads(4, 2);

            bool created;
            var mutex = new Mutex(true, "Local\\RaffertyAudio", out created);
            if (!created) return 0;
            try { Directory.CreateDirectory(Path.GetDirectoryName(LogFile)); File.WriteAllText(LogFile, ""); } catch { }
            Log("запуск, версия " + Version);

            AppDomain.CurrentDomain.ProcessExit += delegate { Spotify.Restore(); };
            AppDomain.CurrentDomain.UnhandledException += delegate (object s, UnhandledExceptionEventArgs e) { Log("сбой: " + e.ExceptionObject); Spotify.Restore(); Revive(); };
            Spotify.Restore();   // если прошлый запуск завершился аварийно
            try { File.Delete(StopFile); } catch { }
            new Thread(WatchGuard, 256 * 1024) { IsBackground = true, Name = "guard" }.Start();

            // Усиление переживает перезапуск модуля (например, при его обновлении)
            int saved;
            if (Spotify.Root() != null && int.TryParse(ReadText(BoostFile), out saved) && saved > 100 && saved <= 400) targetPct = saved;
            try { if (File.Exists(EqFile)) eq = EqSettings.Parse(File.ReadAllText(EqFile)); } catch { }
            level = ParseLevel(Args(ReadText(LevelFile)), new LevelSettings());
            Phones.Load();
            new Thread(WatchDevice, 256 * 1024) { IsBackground = true, Name = "device" }.Start();

            var t = new Thread(AudioLoop, 512 * 1024) { IsBackground = true, Name = "audio" };
            t.Start();
            Updater.Start();
            Serve();
            GC.KeepAlive(mutex);
            return 0;
        }

        // ----- сторож -----
        // Пока идёт усиление, Spotify в микшере убавлен почти до нуля, а Windows это запоминает.
        // Если модуль закроют (диспетчер задач, сбой), Spotify остался бы без звука.
        // Сторож — вторая копия программы: дожидается закрытия модуля, возвращает громкость
        // и запускает модуль снова. Модуль в свою очередь перезапускает сторожа.
        // Пока звук через модуль не идёт, возвращать нечего, и второго процесса нет.
        // Файл audio.stop кладут установщик и rafferty.ps1, когда останавливают модуль сами.
        static readonly string StopFile = Path.Combine(Home, "audio.stop");
        static Process guard;

        static readonly object GuardLock = new object();
        static void KeepGuard()
        {
            lock (GuardLock)
            {
                bool alive = guard != null && !guard.HasExited;
                if (Need()) { if (!alive && !File.Exists(StopFile)) StartGuard(); }
                else if (alive && !active) { guard.Kill(); guard.Dispose(); guard = null; }
            }
        }

        static readonly int bornAt = Environment.TickCount;
        static void Revive()
        {
            try
            {
                if (Environment.TickCount - bornAt < 60000 || File.Exists(StopFile) || (guard != null && !guard.HasExited)) return;
                Process.Start(new ProcessStartInfo(System.Reflection.Assembly.GetExecutingAssembly().Location, "--after " + Process.GetCurrentProcess().Id) { UseShellExecute = false });
            }
            catch { }
        }

        static void StartGuard()
        {
            try
            {
                var si = new ProcessStartInfo(System.Reflection.Assembly.GetExecutingAssembly().Location, "--guard " + Process.GetCurrentProcess().Id);
                si.UseShellExecute = false; si.CreateNoWindow = true;
                guard = Process.Start(si);
            }
            catch (Exception e) { Log("сторож не запустился: " + e.Message); }
        }

        static void WatchGuard()
        {
            while (true)
            {
                Thread.Sleep(5000);
                try { KeepGuard(); } catch { }
            }
        }

        static int Guard(string pidText)
        {
            int pid;
            if (!int.TryParse(pidText, out pid)) return 1;
            bool created;
            var gm = new Mutex(true, "Local\\RaffertyAudioGuard", out created);
            if (!created) return 0;
            try { Process.GetProcessById(pid).WaitForExit(); } catch { }
            Spotify.Restore();
            Thread.Sleep(1500);
            gm.ReleaseMutex(); gm.Dispose();
            if (File.Exists(StopFile)) return 0;
            try
            {
                var si = new ProcessStartInfo(System.Reflection.Assembly.GetExecutingAssembly().Location);
                si.UseShellExecute = false;
                Process.Start(si);
            }
            catch { }
            return 0;
        }

        // ----- звук -----

        static string loggedError = "";
        static bool again;   // сменились колонки: включаемся на новых сразу

        public static bool Boosting { get { return active; } }

        static void AudioLoop()
        {
            uint idx = 0;
            try { Native.AvSetMmThreadCharacteristics("Pro Audio", ref idx); } catch { }
            while (true)
            {
                if (!Need()) { Wake.WaitOne(); continue; }
                // Spotify закрыт — обычное дело, а не ошибка: спокойно ждём
                if (Spotify.Root() == null) { lastError = Lang.T("Spotify is not running", "Spotify не запущен"); Wake.WaitOne(3000); continue; }
                again = false;
                try { lastError = ""; KeepGuard(); RunBoost(); }
                catch (Exception e)
                {
                    if (e.Message != loggedError) Log("ошибка: " + e);
                    lastError = loggedError = e.Message;
                }
                finally { active = false; Spotify.Restore(); }
                if (Need()) Wake.WaitOne(again ? 200 : 2000);
            }
        }

        static void RunBoost()
        {
            Process root = Spotify.Root();
            if (root == null) throw new Exception(Lang.T("Spotify is not running", "Spotify не запущен"));

            var dev = Audio.DefaultRender();
            string devId; dev.GetId(out devId);
            int rate = Audio.MixRate(dev);
            IntPtr fmt = Audio.FloatFormat(rate);
            IAudioClient render = null, cap = null;
            var ev = new AutoResetEvent(false);
            try
            {
                object o; Guid iid = Audio.IID_IAudioClient;
                Audio.Check(dev.Activate(ref iid, 23, IntPtr.Zero, out o), Lang.T("output", "вывод"));
                render = (IAudioClient)o;
                Audio.Check(render.Initialize(0, Audio.STREAMFLAGS_AUTOCONVERTPCM | Audio.STREAMFLAGS_SRC_DEFAULT_QUALITY, 1000000, 0, fmt, IntPtr.Zero), Lang.T("output: format", "вывод: формат"));
                uint renderSize; render.GetBufferSize(out renderSize);
                Guid g = Audio.IID_IAudioRenderClient;
                Audio.Check(render.GetService(ref g, out o), Lang.T("output: buffer", "вывод: буфер"));
                var rc = (IAudioRenderClient)o;

                cap = Audio.ProcessLoopback((uint)root.Id);
                Audio.Check(cap.Initialize(0, Audio.STREAMFLAGS_LOOPBACK | Audio.STREAMFLAGS_EVENTCALLBACK | Audio.STREAMFLAGS_AUTOCONVERTPCM | Audio.STREAMFLAGS_SRC_DEFAULT_QUALITY, 1000000, 0, fmt, IntPtr.Zero), Lang.T("capture: format", "захват: формат"));
                Audio.Check(cap.SetEventHandle(ev.SafeWaitHandle.DangerousGetHandle()), Lang.T("capture: event", "захват: событие"));
                g = Audio.IID_IAudioCaptureClient;
                Audio.Check(cap.GetService(ref g, out o), Lang.T("capture: buffer", "захват: буфер"));
                var cc = (IAudioCaptureClient)o;

                var dsp = new Dsp(rate, targetPct / 100f);
                var chain = new EqChain(rate);
                var hp = new HpChain(rate);
                var lvl = new LevelChain(rate);
                uint cushion = (uint)(rate * 15 / 1000);    // запас 15 мс от щелчков
                uint maxPad = (uint)(rate * 80 / 1000);     // больше 80 мс задержки не копим
                float[] buf = new float[rate];

                // Сначала убавляем Spotify, потом слушаем: иначе первые пакеты пришли бы
                // неубавленными и после компенсации ударили бы по ушам
                float comp = Spotify.Duck() / Spotify.DuckLevel;
                Thread.Sleep(60);
                WriteSilence(rc, cushion);
                Audio.Check(render.Start(), Lang.T("output: start", "вывод: старт"));
                Audio.Check(cap.Start(), Lang.T("capture: start", "захват: старт"));
                active = true;
                Log("усиление включено, " + rate + " Гц, Spotify pid " + root.Id + ", компенсация x" + comp.ToString("0"));
                long logAt = Environment.TickCount + 3000;
                int startTick = Environment.TickCount, devAt = startTick, duckAt = startTick;
                var rampLog = Environment.GetEnvironmentVariable("RAFFERTY_AUDIO_DEBUG") == "1" ? new StringBuilder() : null;

                while (Need())
                {
                    ev.WaitOne(200);
                    if (root.HasExited) { Log("Spotify закрыт"); break; }
                    if (Environment.TickCount - devAt > 1000)
                    {
                        devAt = Environment.TickCount;
                        string nowId = Audio.DefaultId();
                        if (nowId != null && nowId != devId) { Log("сменилось устройство вывода"); again = true; break; }
                    }
                    if (logAt != 0 && Environment.TickCount > logAt)
                    {
                        Log("пики за 3 с: вход " + dsp.InPeak.ToString("0.000") + ", выход " + dsp.OutPeak.ToString("0.000") + " при " + targetPct + "%");
                        logAt = 0;
                    }
                    uint next;
                    while (cc.GetNextPacketSize(out next) >= 0 && next > 0)
                    {
                        IntPtr data; uint frames, flags; ulong dp, qp;
                        Audio.Check(cc.GetBuffer(out data, out frames, out flags, out dp, out qp), Lang.T("capture: read", "захват: чтение"));
                        int n = (int)frames;
                        if (buf.Length < n * 2) buf = new float[n * 2];
                        if ((flags & Audio.BUFFERFLAGS_SILENT) != 0) Array.Clear(buf, 0, n * 2);
                        else Marshal.Copy(data, buf, 0, n * 2);
                        cc.ReleaseBuffer(frames);

                        if (rampLog != null)
                        {
                            float pk = 0; for (int i = 0; i < n * 2; i++) { float a = Math.Abs(buf[i]); if (a > pk) pk = a; }
                            rampLog.Append((Environment.TickCount - startTick) + ":" + pk.ToString("0.00000") + " ");
                            if (Environment.TickCount - startTick > 700) { Log("сырой вход: " + rampLog); rampLog = null; }
                        }

                        // Неубавленный звук после компенсации стал бы в тысячу раз громче: такой пакет
                        // не играем, а Spotify убавляем заново
                        if (comp > 4f)
                        {
                            float raw = 0;
                            for (int i = 0; i < n * 2; i++) { float a = buf[i] < 0 ? -buf[i] : buf[i]; if (a > raw) raw = a; }
                            if (raw * comp > 2.5f)
                            {
                                Array.Clear(buf, 0, n * 2);
                                if (Environment.TickCount - duckAt > 150) { duckAt = Environment.TickCount; Spotify.DuckAgain(); }
                            }
                        }

                        // Возвращаем громкость (comp), правим наушники, эквалайзер, ровняем громкость, усиливаем с ограничителем
                        if (comp != 1f) for (int i = 0; i < n * 2; i++) buf[i] *= comp;
                        hp.Process(buf, n, Phones.Current);
                        chain.Process(buf, n, eq);
                        lvl.Process(buf, n, level);
                        dsp.Process(buf, n, 1f, targetPct / 100f);

                        uint pad; Audio.Check(render.GetCurrentPadding(out pad), Lang.T("output: queue", "вывод: очередь"));
                        if (pad > maxPad) continue;                       // догоняем, если накопилась задержка
                        if (pad == 0) { WriteSilence(rc, cushion); pad = cushion; }   // после паузы: снова запас
                        uint space = renderSize - pad;
                        uint w = Math.Min(frames, space);
                        if (w == 0) continue;
                        IntPtr rb;
                        Audio.Check(rc.GetBuffer(w, out rb), Lang.T("output: write", "вывод: запись"));
                        Marshal.Copy(buf, 0, rb, (int)w * 2);
                        rc.ReleaseBuffer(w, 0);
                    }
                }
            }
            finally
            {
                active = false;
                // Сначала замолкает наш вывод, потом возвращается громкость Spotify:
                // наоборот компенсация на миг усилила бы уже полный звук
                if (render != null) { render.Stop(); render.Reset(); }
                if (cap != null) cap.Stop();
                Spotify.Restore();
                if (cap != null) Marshal.ReleaseComObject(cap);
                if (render != null) Marshal.ReleaseComObject(render);
                Marshal.FreeHGlobal(fmt);
                ev.Dispose();
                Log("усиление выключено");
            }
        }

        static void WriteSilence(IAudioRenderClient rc, uint frames)
        {
            IntPtr rb;
            if (rc.GetBuffer(frames, out rb) >= 0) rc.ReleaseBuffer(frames, Audio.BUFFERFLAGS_SILENT);
        }

        // ----- управление со страницы Spotify -----

        static void Serve()
        {
            // Порт может ещё держать прошлый модуль или запущенный им установщик: ждём до 5 минут
            TcpListener listener = null;
            for (int i = 0; ; i++)
            {
                listener = new TcpListener(IPAddress.Loopback, Port);
                try { listener.Start(); break; }
                catch (Exception e)
                {
                    if (i == 0) Log("порт " + Port + " занят, жду: " + e.Message);
                    if (i >= 150) { Log("порт так и не освободился"); return; }
                    Thread.Sleep(2000);
                }
            }
            Native.SetHandleInformation(listener.Server.Handle, 1, 0);
            while (true)
            {
                TcpClient c;
                try { c = listener.AcceptTcpClient(); } catch { Thread.Sleep(200); continue; }
                ThreadPool.QueueUserWorkItem(Handle, c);
            }
        }

        static void Handle(object state)
        {
            using (var c = (TcpClient)state)
            {
                try
                {
                    c.ReceiveTimeout = 2000; c.SendTimeout = 2000;
                    var s = c.GetStream();
                    var raw = new MemoryStream();
                    var b = new byte[8192];
                    int headEnd = -1;
                    while (raw.Length < 32768 && headEnd < 0)
                    {
                        int n = s.Read(b, 0, b.Length);
                        if (n <= 0) break;
                        raw.Write(b, 0, n);
                        byte[] got = raw.GetBuffer();
                        for (int i = Math.Max(0, (int)raw.Length - n - 3); i + 3 < raw.Length; i++)
                            if (got[i] == 13 && got[i + 1] == 10 && got[i + 2] == 13 && got[i + 3] == 10) { headEnd = i; break; }
                    }
                    if (headEnd < 0) return;
                    string text = Encoding.ASCII.GetString(raw.GetBuffer(), 0, headEnd);
                    string[] lines = text.Split(new[] { "\r\n" }, StringSplitOptions.None);
                    string[] first = lines[0].Split(' ');
                    if (first.Length < 2) return;
                    string method = first[0], target = first[1], origin = null;
                    foreach (var line in lines)
                        if (line.StartsWith("Origin:", StringComparison.OrdinalIgnoreCase)) origin = line.Substring(7).Trim();

                    if (origin != AllowedOrigin) { Reply(s, "403 Forbidden", "{\"ok\":false}", null); return; }
                    if (method == "OPTIONS") { Reply(s, "204 No Content", null, origin); return; }

                    string body = "";
                    if (method == "POST")
                    {
                        int len = 0;
                        foreach (var line in lines) if (line.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase)) int.TryParse(line.Substring(15).Trim(), out len);
                        if (len < 0 || len > (target == "/backup" || target.StartsWith("/picture") ? 24 : 1) * 512 * 1024) { Reply(s, "413 Payload Too Large", "{\"ok\":false}", origin); return; }
                        while (raw.Length < headEnd + 4 + len) { int n = s.Read(b, 0, b.Length); if (n <= 0) return; raw.Write(b, 0, n); }
                        body = Encoding.UTF8.GetString(raw.GetBuffer(), headEnd + 4, len);
                    }

                    string path = target, query = "", extra = "";
                    int q = target.IndexOf('?');
                    if (q >= 0) { path = target.Substring(0, q); query = target.Substring(q + 1); }

                    if (path == "/boost")
                    {
                        int v;
                        foreach (var kv in query.Split('&'))
                            if (kv.StartsWith("v=") && int.TryParse(kv.Substring(2), out v))
                            {
                                v = Math.Max(100, Math.Min(400, v));
                                if (v != targetPct)
                                {
                                    targetPct = v; Wake.Set();
                                    try { File.WriteAllText(BoostFile, v.ToString()); } catch { }
                                }
                            }
                        if (Need() && !active) Thread.Sleep(250);   // дать включиться, чтобы ответ был честным
                    }
                    else if (path == "/eq")
                    {
                        var ne = EqSettings.Parse(query);
                        bool was = Need();
                        eq = ne;
                        try { File.WriteAllText(EqFile, ne.ToQuery()); } catch { }
                        if (Need() != was) Wake.Set();
                        if (Need() && !active) Thread.Sleep(250);
                    }
                    else if (path == "/level")
                    {
                        var a = Args(query); string v;
                        bool was = Need();
                        level = ParseLevel(a, level);
                        if (a.TryGetValue("relearn", out v)) Interlocked.Exchange(ref LevelChain.Relearn, 1);
                        var ic = System.Globalization.CultureInfo.InvariantCulture;
                        try { File.WriteAllText(LevelFile, "on=" + (level.On ? 1 : 0) + "&gain=" + level.Gain.ToString("0.##", ic) + "&night=" + level.Night); } catch { }
                        if (Need() != was) Wake.Set();
                    }
                    else if (path == "/hp")
                    {
                        // dev — устройство, name, p — предусиление, f — фильтры (пусто — убрать коррекцию)
                        var a = Args(query); string dev, name, pre, f;
                        a.TryGetValue("dev", out dev); a.TryGetValue("name", out name); a.TryGetValue("p", out pre); a.TryGetValue("f", out f);
                        if (!string.IsNullOrEmpty(dev) && dev.Length < 200 && dev.IndexOf('|') < 0 && dev.IndexOf('\n') < 0)
                        {
                            bool was = Need();
                            Phones.Refresh();
                            Phones.Set(dev, string.IsNullOrEmpty(f) ? null : HpProfile.Parse(name ?? "", pre ?? "0", f));
                            if (Need() != was) Wake.Set();
                        }
                    }
                    else if (path == "/events")
                    {
                        long after = -1; string v;
                        if (Args(query).TryGetValue("after", out v)) long.TryParse(v, out after);
                        Reply(s, "200 OK", Signals.Wait(after, 25000), origin);
                        return;
                    }
                    else if (path == "/backup")
                    {
                        // Копия плейлистов рядом с настройками: переживёт переустановку Spotify
                        string file = Path.Combine(Home, "playlists-backup.json");
                        if (method == "POST")
                        {
                            if (body.Length < 2 || body[0] != '{') { Reply(s, "400 Bad Request", "{\"ok\":false}", origin); return; }
                            string tmp = file + ".tmp";
                            File.WriteAllText(tmp, body, new UTF8Encoding(false));
                            if (File.Exists(file)) File.Replace(tmp, file, null); else File.Move(tmp, file);
                            Reply(s, "200 OK", "{\"ok\":true}", origin);
                        }
                        else { string saved = ReadText(file); Reply(s, "200 OK", saved.Length > 0 ? saved : "{}", origin); }
                        return;
                    }
                    else if (path == "/translate") { string v; Args(query).TryGetValue("f", out v); Translate.Serve(c, s, v ?? "", origin); return; }
                    else if (path == "/picture" && method == "POST")
                    {
                        // Картинка из Rafferty («Итоги года») в «Изображения\Rafferty». Только PNG и только туда.
                        string name; Args(query).TryGetValue("name", out name);
                        byte[] png = null;
                        try { png = Convert.FromBase64String(body); } catch { }
                        if (png == null || png.Length < 100 || png[0] != 0x89 || png[1] != 0x50 || png[2] != 0x4E || png[3] != 0x47) { Reply(s, "400 Bad Request", "{\"ok\":false}", origin); return; }
                        var safe = new StringBuilder(); foreach (char sym in name ?? "") if (safe.Length < 40 && (char.IsLetterOrDigit(sym) || sym == '-')) safe.Append(sym);
                        string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyPictures), "Rafferty");
                        Directory.CreateDirectory(dir);
                        string file = Path.Combine(dir, (safe.Length > 0 ? safe.ToString() : "rafferty") + ".png");
                        File.WriteAllBytes(file, png);
                        extra = ",\"path\":\"" + Json(file) + "\"";
                    }
                    else if (path == "/keys") { string v; Args(query).TryGetValue("set", out v); extra = ",\"busy\":\"" + Json(Stage.SetKeys(v ?? "")) + "\""; }
                    else if (path == "/autotrim") AutoTrim.On = query.Contains("on=1");
                    else if (path == "/flash") { string v; if (Args(query).TryGetValue("t", out v)) Stage.Flash(v); }
                    else if (path == "/overlay/set") Stage.SetStyle(Args(query));
                    else if (path == "/overlay/move") Stage.Move(query.Contains("on=1"));
                    else if (path == "/overlay/reset") Stage.ResetPos();
                    else if (path == "/overlay/song") { string v; Args(query).TryGetValue("title", out v); Stage.SetSong(v ?? "", body); }
                    else if (path == "/pill/set") Pill.Set(Args(query));
                    else if (path == "/deck/set") Deck.Set(Args(query));
                    else if (path == "/deck/now") Deck.Now(body);
                    else if (path == "/deck/rows" || path == "/deck/pics")
                    {
                        var a = Args(query); string v, name, empty, kind; int id = 0;
                        if (a.TryGetValue("id", out v)) int.TryParse(v, out id);
                        a.TryGetValue("head", out name); a.TryGetValue("empty", out empty); a.TryGetValue("view", out kind);
                        if (path == "/deck/rows") Deck.List(kind, id, name, empty, body); else Deck.Pics(kind ?? "", body);
                    }
                    else if (path == "/pill/song") Pill.Song(body);
                    else if (path == "/overlay/sync" || path == "/pill/sync" || path == "/deck/sync")
                    {
                        var a = Args(query); string v; int pos = 0, length = 0; double rate = 1;
                        if (a.TryGetValue("dur", out v)) int.TryParse(v, out length);
                        if (a.TryGetValue("pos", out v)) int.TryParse(v, out pos);
                        if (a.TryGetValue("rate", out v) && (!double.TryParse(v, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out rate) || !(rate >= 0.25 && rate <= 4))) rate = 1;
                        bool play = a.TryGetValue("play", out v) && v == "1";
                        if (play && a.TryGetValue("load", out v) && v == "1") rate = 0;   // включена, но ещё грузится: время стоит
                        if (path == "/deck/sync") Deck.Sync(pos, play, rate, length); else if (path == "/pill/sync") Pill.Sync(pos, play, rate); else Stage.Sync2(pos, play, rate);
                    }
                    else if (path == "/fetch")
                    {
                        // Перенос плейлистов: страница Spotify не может читать чужие сайты (CORS),
                        // поэтому публичный плейлист забирает модуль. Только API Яндекс Музыки, только GET.
                        c.SendTimeout = 20000;
                        string url = "";
                        foreach (var kv in query.Split('&')) if (kv.StartsWith("url=")) url = Uri.UnescapeDataString(kv.Substring(4));
                        Uri u;
                        if (!Uri.TryCreate(url, UriKind.Absolute, out u) || u.Scheme != "https" || u.Host != "api.music.yandex.net" || !u.IsDefaultPort)
                        { Reply(s, "400 Bad Request", "{\"ok\":false,\"error\":\"адрес не разрешён\"}", origin); return; }
                        Reply(s, "200 OK", Fetch(u), origin);
                        return;
                    }
                    else if (path == "/trim")
                    {
                        long mb = Spotify.Trim();
                        Reply(s, "200 OK", "{\"ok\":true,\"freedMB\":" + mb + "}", origin);
                        return;
                    }
                    else if (path == "/update") Updater.RunNow();
                    else if (path == "/autoupdate") Updater.SetEnabled(query.Contains("on=1"));
                    else if (path != "/status") { Reply(s, "404 Not Found", "{\"ok\":false}", origin); return; }

                    Phones.Refresh();
                    string installed = ReadText(Path.Combine(Home, "dist", "version.txt"));
                    string json = "{\"ok\":true,\"version\":\"" + Version + "\",\"installed\":\"" + Json(installed) + "\",\"pct\":" + targetPct + ",\"active\":" + (active ? "true" : "false") +
                                  ",\"error\":\"" + Json(lastError) + "\"" +
                                  ",\"eq\":\"" + eq.ToQuery() + "\",\"eqActive\":" + (eq.Active ? "true" : "false") +
                                  ",\"device\":{\"id\":\"" + Json(Phones.DevId) + "\",\"name\":\"" + Json(Phones.DevName) + "\"},\"hp\":\"" + Json(Phones.Current == null ? "" : Phones.Current.Name) + "\"" +
                                  ",\"level\":{\"on\":" + (level.On ? "true" : "false") + ",\"gain\":" + level.Gain.ToString("0.##", System.Globalization.CultureInfo.InvariantCulture) + ",\"night\":" + level.Night + "}" +
                                  ",\"deck\":" + (Deck.On ? "true" : "false") + ",\"deckBusy\":" + (Deck.Busy ? "true" : "false") + ",\"pill\":" + (Pill.On ? "true" : "false") + ",\"overlay\":" + (Stage.OverlayOn ? "true" : "false") + ",\"moving\":" + (Stage.Moving ? "true" : "false") + extra +
                                  ",\"autoTrim\":" + (AutoTrim.On ? "true" : "false") + ",\"trimmedMB\":" + AutoTrim.Freed +
                                  ",\"autoUpdate\":" + (Updater.Enabled ? "true" : "false") + ",\"updating\":" + (Updater.Busy ? "true" : "false") +
                                  ",\"updateLog\":\"" + Json(LastLine(Path.Combine(Home, "update.log"))) + "\"}";
                    Reply(s, "200 OK", json, origin);
                }
                catch (Exception e) { Log("запрос: " + e.Message); }
            }
        }

        static Dictionary<string, string> Args(string query)
        {
            var d = new Dictionary<string, string>();
            foreach (var kv in query.Split('&')) { int i = kv.IndexOf('='); if (i > 0) try { d[kv.Substring(0, i)] = Uri.UnescapeDataString(kv.Substring(i + 1)); } catch { } }
            return d;
        }

        static LevelSettings ParseLevel(Dictionary<string, string> a, LevelSettings old)
        {
            var l = new LevelSettings { On = old.On, Gain = old.Gain, Night = old.Night }; string v; float f; int n;
            if (a.TryGetValue("on", out v)) l.On = v == "1";
            if (a.TryGetValue("gain", out v) && float.TryParse(v, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out f) && !float.IsNaN(f)) l.Gain = Math.Max(-15f, Math.Min(12f, f));
            if (a.TryGetValue("night", out v) && int.TryParse(v, out n)) l.Night = Math.Max(0, Math.Min(2, n));
            return l;
        }

        static string Fetch(Uri u)
        {
            try
            {
                ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
                var r = (HttpWebRequest)WebRequest.Create(u);
                r.Method = "GET";
                r.AllowAutoRedirect = false;   // только сам API Яндекса, без переходов на другие адреса
                r.Timeout = 15000; r.ReadWriteTimeout = 15000;
                r.UserAgent = "Rafferty/" + Version;
                r.Accept = "application/json";
                r.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
                using (var resp = (HttpWebResponse)r.GetResponse())
                using (var rd = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    var sb = new StringBuilder();
                    var buf = new char[8192];
                    int n;
                    while ((n = rd.Read(buf, 0, buf.Length)) > 0) { sb.Append(buf, 0, n); if (sb.Length > 8 * 1024 * 1024) break; }
                    return sb.ToString();
                }
            }
            catch (WebException e)
            {
                var hr = e.Response as HttpWebResponse;
                return "{\"ok\":false,\"error\":\"" + Json(hr != null ? ((int)hr.StatusCode + " " + hr.StatusDescription) : e.Message) + "\"}";
            }
            catch (Exception e) { return "{\"ok\":false,\"error\":\"" + Json(e.Message) + "\"}"; }
        }

        public static string Json(string v)
        {
            var sb = new StringBuilder();
            foreach (char ch in v ?? "")
            {
                if (ch == '"' || ch == '\\') sb.Append('\\').Append(ch);
                else if (ch < ' ') sb.Append(' ');
                else sb.Append(ch);
            }
            return sb.ToString();
        }

        static string LastLine(string file)
        {
            try
            {
                string[] all = File.ReadAllLines(file, Encoding.UTF8);
                for (int i = all.Length - 1; i >= 0; i--) if (all[i].Trim().Length > 0) return all[i].Trim();
            }
            catch { }
            return "";
        }

        public static void ReplyHead(Stream s, string origin, long length)
        {
            byte[] h = Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: " + origin + "\r\nAccess-Control-Allow-Private-Network: true\r\nAccess-Control-Expose-Headers: Content-Length\r\nVary: Origin\r\n" +
                "Content-Type: application/octet-stream\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: " + length + "\r\n\r\n");
            s.Write(h, 0, h.Length);
        }

        public static void Reply(Stream s, string status, string body, string origin)
        {
            var sb = new StringBuilder();
            sb.Append("HTTP/1.1 ").Append(status).Append("\r\n");
            if (origin != null)
            {
                sb.Append("Access-Control-Allow-Origin: ").Append(origin).Append("\r\n");
                sb.Append("Access-Control-Allow-Methods: GET, POST\r\n");
                sb.Append("Access-Control-Allow-Private-Network: true\r\n");
                sb.Append("Vary: Origin\r\n");
            }
            byte[] data = Encoding.UTF8.GetBytes(body ?? "");
            sb.Append("Content-Type: application/json\r\nCache-Control: no-store\r\nConnection: close\r\n");
            sb.Append("Content-Length: ").Append(data.Length).Append("\r\n\r\n");
            byte[] head = Encoding.ASCII.GetBytes(sb.ToString());
            s.Write(head, 0, head.Length);
            s.Write(data, 0, data.Length);
        }

        // ----- проверка для разработки: доходит ли звук при заглушённом Spotify -----

        static int Probe(string outFile)
        {
            var sb = new StringBuilder();
            float[] vols0 = null;
            try
            {
                Process root = Spotify.Root();
                if (root == null) throw new Exception(Lang.T("Spotify is not running", "Spotify не запущен"));
                int rate = Audio.MixRate(Audio.DefaultRender());
                IntPtr fmt = Audio.FloatFormat(rate);
                var cap = Audio.ProcessLoopback((uint)root.Id);
                var ev = new AutoResetEvent(false);
                Audio.Check(cap.Initialize(0, Audio.STREAMFLAGS_LOOPBACK | Audio.STREAMFLAGS_EVENTCALLBACK | Audio.STREAMFLAGS_AUTOCONVERTPCM | Audio.STREAMFLAGS_SRC_DEFAULT_QUALITY, 1000000, 0, fmt, IntPtr.Zero), "init");
                Audio.Check(cap.SetEventHandle(ev.SafeWaitHandle.DangerousGetHandle()), "event");
                object o; Guid g = Audio.IID_IAudioCaptureClient;
                Audio.Check(cap.GetService(ref g, out o), "service");
                var cc = (IAudioCaptureClient)o;
                Audio.Check(cap.Start(), "start");
                vols0 = Spotify.GetVolumes();
                sb.Append("rate=" + rate + " pid=" + root.Id + " sessions=" + string.Join(",", Array.ConvertAll(vols0, x => x.ToString("0.###"))) + "\n");

                Func<string, string> measure = (label) =>
                {
                    double sum = 0; long cnt = 0; float pk = 0; int packets = 0;
                    var sw = Stopwatch.StartNew();
                    float[] buf = new float[rate * 2];
                    while (sw.ElapsedMilliseconds < 1500)
                    {
                        ev.WaitOne(100);
                        uint next;
                        while (cc.GetNextPacketSize(out next) >= 0 && next > 0)
                        {
                            IntPtr data; uint frames, flags; ulong dp, qp;
                            cc.GetBuffer(out data, out frames, out flags, out dp, out qp);
                            int n = (int)frames * 2;
                            if (buf.Length < n) buf = new float[n];
                            if ((flags & Audio.BUFFERFLAGS_SILENT) == 0)
                            {
                                Marshal.Copy(data, buf, 0, n);
                                for (int i = 0; i < n; i++) { sum += buf[i] * buf[i]; float a = Math.Abs(buf[i]); if (a > pk) pk = a; }
                            }
                            cnt += n; packets++;
                            cc.ReleaseBuffer(frames);
                        }
                    }
                    double rms = cnt > 0 ? Math.Sqrt(sum / cnt) : 0;
                    return label + ": rms=" + rms.ToString("0.00000") + " peak=" + pk.ToString("0.0000") + " packets=" + packets + "\n";
                };

                string first = measure("normal"); sb.Append(first); if (first.Contains("peak=0,0000") || first.Contains("peak=0.0000")) throw new Exception("silent");
                Spotify.SetVolumeRaw(0.001f);
                Thread.Sleep(150);
                sb.Append(measure("volume0.001"));
                Spotify.SetMuteRaw(false);
                Spotify.SetVolumeRaw(0.01f);
                Thread.Sleep(150);
                sb.Append(measure("volume0.01"));
                cap.Stop();
            }
            catch (Exception e) { sb.Append("error: " + e + "\n"); }
            finally
            {
                try
                {
                    Spotify.SetMuteRaw(false);
                    float restore = 1f;
                    if (vols0 != null && vols0.Length > 0) restore = Math.Abs(vols0[0]);
                    Spotify.SetVolumeRaw(restore);
                }
                catch { }
            }
            File.WriteAllText(outFile, sb.ToString());
            return 0;
        }
    }
}
