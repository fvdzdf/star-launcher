// Star RP - Multiplayer session tool (Phase 3: лобби, готовность, GO, аватары)
// Протокол (TCP, строки, завершающиеся \n):
//   клиент -> хост: HELLO <имя> | AVI <base64 rgba32x32> | READY | NOREADY | BYE
//   хост  -> клиент: WELCOME | PLAV <слот> <base64> | LIST <n> | PL <имя>;<готовь>;<пинг> | PING <мс> | GO | FULL
// готовость каждого игрока задаётся файлом ready.flag в mp-tool (пишет лаунчер);
// при полной готовности хост сам рассылает GO — игра запускается у всех одновременно.
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Diagnostics;

class MpSession
{
    const int MAX_ROOM = 5; // host + 4 guests
    static readonly List<Conn> Conns = new List<Conn>();
    static readonly object Sync = new object();
    // потокобезопасная блокировка лога: Tick/ServeGuest/rd пишут одновременно,
    // без неё строки теряются при параллельной записи (потерялся Log("GO..."))
    static readonly object LogSync = new object();
    static string _room = "Star Room";
    static int _maxRoom = MAX_ROOM; // лимит игроков (2..5), задаётся --max
    static int _hostPort = 27015;
    static bool _goSent = false;
    static bool _goSeen = false;
    static string _hostName = "Игрок";
    static string _hostAv = null;

    class Conn { public NetworkStream S; public string Name = "Guest"; public int Lat = 0; public bool Ready = false; public string Av = null; }
    class PInfo { public string Name; public int Lat; public bool Ready; public string Av; }

    // аватары, полученные клиентом от хоста: слот 0 = хост, 1..4 = гости
    static readonly string[] AvArr = new string[MAX_ROOM + 1];

    static string MpDir()
    {
        string a = Environment.GetEnvironmentVariable("APPDATA");
        if (string.IsNullOrEmpty(a)) a = Path.GetTempPath();
        string p = Path.Combine(a, "StarProject", "mp-tool");
        try { Directory.CreateDirectory(p); } catch {}
        return p;
    }

    static void Log(string s)
    {
        lock (LogSync) { File.AppendAllText(Path.Combine(MpDir(), "log.txt"), DateTime.Now.ToString("HH:mm:ss") + "  " + s + "\n"); }
    }

    static bool ReadyFlag(string role)
    {
        try { return File.Exists(Path.Combine(MpDir(), role + ".ready.flag")); } catch { return false; }
    }

    static string Esc(string s)
    {
        return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", "");
    }

    // имя игрока: только безопасные символы, без ';', максимум 24 символа
    static string CleanName(string s)
    {
        StringBuilder sb = new StringBuilder();
        foreach (char ch in s)
        {
            if (ch == ';' || ch == '\r' || ch == '\n') continue;
            if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == '_' || ch == '-' || ch == '.' || ch == ' ') sb.Append(ch);
        }
        s = sb.ToString().Trim();
        if (s.Length == 0) return "Игрок";
        return s.Length > 24 ? s.Substring(0, 24) : s;
    }

    static long NowMs() { return DateTimeOffset.Now.ToUnixTimeMilliseconds(); }
    static int SafeInt(string s, int def) { int v; return int.TryParse(s, out v) ? v : def; }

    static StreamWriter W(NetworkStream s) { return new StreamWriter(s) { AutoFlush = true }; }

    // reads a 4096-byte raw RGBA 32x32 avatar file and returns it base64-encoded (or null)
    static string ReadAv(string file)
    {
        try
        {
            byte[] b = File.ReadAllBytes(file);
            if (b.Length == 4096) return Convert.ToBase64String(b);
        }
        catch {}
        return null;
    }

    static void WriteState(string mode, string status, string room, int port, bool isHost, List<PInfo> players, int selfIdx, string err)
    {
        StringBuilder sb = new StringBuilder();
        sb.Append("{ \"mode\": \"").Append(Esc(mode)).Append("\", ");
        sb.Append("\"status\": \"").Append(Esc(status)).Append("\", ");
        sb.Append("\"room\": \"").Append(Esc(room)).Append("\", ");
        sb.Append("\"port\": ").Append(port).Append(", ");
        sb.Append("\"is_host\": ").Append(isHost ? "true" : "false").Append(", ");
        sb.Append("\"ready_self\": ").Append(ReadyFlag(isHost ? "host" : "client") ? "true" : "false").Append(", ");
        sb.Append("\"self\": ").Append(selfIdx).Append(", ");
        sb.Append("\"updated\": ").Append(NowMs()).Append(", ");
        sb.Append("\"max\": ").Append(_maxRoom).Append(", ");
        sb.Append("\"players\": [");
        for (int i = 0; i < players.Count; i++)
        {
            if (i > 0) sb.Append(", ");
            sb.Append("{ \"name\": \"").Append(Esc(players[i].Name)).Append("\", \"lat\": ").Append(players[i].Lat);
            sb.Append(", \"ready\": ").Append(players[i].Ready ? "true" : "false");
            if (!string.IsNullOrEmpty(players[i].Av)) sb.Append(", \"av\": \"").Append(Esc(players[i].Av)).Append("\"");
            sb.Append(" }");
        }
        sb.Append("]");
        if (err != null && err.Length > 0) sb.Append(", \"err\": \"").Append(Esc(err)).Append("\"");
        sb.Append("}");
        try { File.WriteAllText(Path.Combine(MpDir(), "state.json"), sb.ToString()); } catch {}
    }

    static int GetInt(string[] a, string name, int def)
    {
        for (int i = 1; i < a.Length; i++)
            if (a[i] == name && i + 1 < a.Length) return SafeInt(a[i + 1], def);
        return def;
    }

    static string GetStr(string[] a, string name, string def)
    {
        for (int i = 1; i < a.Length; i++)
            if (a[i] == name && i + 1 < a.Length) return a[i + 1];
        return def;
    }

    static void Main(string[] args)
    {
        try
        {
            try { Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.BelowNormal; } catch {}
            if (args.Length > 0 && args[0] == "host") RunHost(args);
            else if (args.Length > 0 && args[0] == "client") RunClient(args);
            else Console.Error.WriteLine("usage: mp-session.exe host|client [options]");
        }
        catch (Exception ex) { Log("FATAL " + ex.Message); Environment.Exit(1); }
    }

        static readonly System.Collections.Concurrent.ConcurrentDictionary<NetworkStream, StringBuilder> LineBufs = new System.Collections.Concurrent.ConcurrentDictionary<NetworkStream, StringBuilder>();
        static readonly byte[] readBuf = new byte[4096];

        static string ReadLine(NetworkStream s)
        {
            StringBuilder sb = LineBufs.GetOrAdd(s, _ => new StringBuilder());
            lock (sb)
            {
                while (true)
                {
                    int nl = -1;
                    for (int i = 0; i < sb.Length; i++) if (sb[i] == '\n') { nl = i; break; }
                    if (nl >= 0)
                    {
                        string line = sb.ToString(0, nl).Trim('\r', ' ', '\t');
                        sb.Remove(0, nl + 1);
                        return line.Length > 0 ? line : null;
                    }
                    int n;
                    try { n = s.Read(readBuf, 0, readBuf.Length); } catch { return null; }
                    if (n <= 0) return null;
                    for (int i = 0; i < n; i++) sb.Append((char)readBuf[i]);
                }
            }
        }

    static void Close(TcpClient tc) { try { tc.Close(); } catch {} }

    static void RunHost(string[] args)
    {
        int port = GetInt(args, "--port", 27015);
        _room = GetStr(args, "--room", "Star Room");
        _hostName = CleanName(GetStr(args, "--name", "Игрок"));
        _hostAv = ReadAv(GetStr(args, "--avatarfile", ""));
        _maxRoom = Math.Max(1, Math.Min(MAX_ROOM, GetInt(args, "--max", MAX_ROOM)));
        _hostPort = port;

        TcpListener l;
        try { l = new TcpListener(IPAddress.Any, port); l.Start(); }
        catch (Exception ex) { WriteState("host", "error", "", port, true, new List<PInfo>(), 0, "не удалось открыть порт " + port + ": " + ex.Message); Log("host listen failed: " + ex.Message); Environment.Exit(1); return; }
        // фоновый поток готовности/синхронизации: тик каждые 2 секунды, независимо от того,
        // подключаются ли новые игроки (иначе без новых коннектов LIST/PL/PING и GO не отправляются)
        Thread tickTh = new Thread(() => { while (true) { Tick(); Thread.Sleep(2000); } });
        tickTh.Priority = ThreadPriority.Lowest; tickTh.IsBackground = true; tickTh.Start();
        while (true)
        {
            try { Accept(l); } catch { break; }  // Accept только выдаёт потоки ServeGuest, всё остальное делает тик-поток
        }
    }

    static void Accept(TcpListener l)
    {
        if (_goSent || Conns.Count >= _maxRoom - 1) return; // комната полна или игра уже стартовала
        TcpClient tc;
        try { tc = l.AcceptTcpClient(); } catch { return; }
        Thread th = new Thread(() => ServeGuest(tc));
        th.Priority = ThreadPriority.Lowest;
        th.Start();
    }

    static void ServeGuest(TcpClient tc)
    {
        NetworkStream s = null;
        try
        {
            s = tc.GetStream();
            StreamWriter w = W(s);
            while (true)
            {
                string ln = ReadLine(s);
                if (ln == null || ln.Length == 0) break;
                ln = ln.Trim(' ', '\t', '\r', '\n');
                Log("guest line received: " + ln.Substring(0, Math.Min(ln.Length, 80)));
                string[] p = ln.Split(' ');
                if (p[0] == "HELLO")
                {
                    Conn c;
                    lock (Sync)
                    {
                        if (_goSent || Conns.Count >= _maxRoom - 1) { w.WriteLine("FULL"); w.Flush(); return; }
                        c = new Conn(); c.S = s; c.Name = CleanName(p.Length > 1 ? p[1] : "Игрок");
                        Conns.Add(c);
                    }
                    Log("guest connected: " + c.Name);
                    w.WriteLine("WELCOME");
                    if (_hostAv != null) w.WriteLine("PLAV 0 " + _hostAv);
                    // отдать новому клиенту аватары уже подключённых гостей (гость i занимает слот i+1)
                    lock (Sync)
                        for (int i = 1; i < Conns.Count; i++)
                            if (!ReferenceEquals(Conns[i], c) && !string.IsNullOrEmpty(Conns[i].Av))
                                w.WriteLine("PLAV " + i + " " + Conns[i].Av);
                    w.Flush();
                    Tick(); // сразу отдать полный список игроков (LIST/PL/PING уйдут всем), не дожидаясь следующего тика
                }
                else if (p[0] == "AVI" && p.Length > 1)
                {
                    Conn c = null; int slot = -1; bool okLen = p[1].Length <= 6000;
                    lock (Sync)
                    {
                        for (int i = 0; i < Conns.Count; i++)
                            if (Conns[i].S == s) { c = Conns[i]; slot = i + 1; break; }
                        if (c != null && okLen) c.Av = p[1];
                    }
                    if (c != null)
                    {
                        Log(okLen ? "guest avatar received: " + c.Name : "guest avatar rejected (>6KB): " + c.Name);
                        if (okLen) lock (Sync)
                            for (int i = 0; i < Conns.Count; i++)
                                if (!ReferenceEquals(Conns[i], c) && string.IsNullOrEmpty(Conns[i].Av))
                                    W(Conns[i].S).WriteLine("PLAV " + slot + " " + p[1]);
                    }
                }
                else if (p[0] == "READY") { lock (Sync) { foreach (Conn c in Conns) if (c.S == s) c.Ready = true; } Log("guest ready"); }
                else if (p[0] == "NOREADY") { lock (Sync) { foreach (Conn c in Conns) if (c.S == s) c.Ready = false; } Log("guest not ready"); }
                else if (p[0] == "BYE") break;
                else if (p[0] != "PING" && p[0] != "PONG") Log("guest unknown cmd: [" + p[0] + "] full=[" + ln.Substring(0, Math.Min(ln.Length, 40)) + "]");
            }
        }
        catch (Exception ex) { Log("ServeGuest exception: " + ex.Message); }
        finally { RemoveGuestByStream(s); Close(tc); }
    }

    static void RemoveGuestByStream(NetworkStream s)
    {
        if (s == null) return;
        lock (Sync)
            for (int i = Conns.Count - 1; i >= 0; i--)
                if (Conns[i].S == s) Conns.RemoveAt(i);
    }

    static void Tick()
    {
        bool hostReady = ReadyFlag("host");
        lock (Sync)
        {
            List<PInfo> list = new List<PInfo>();
            list.Add(new PInfo { Name = _hostName, Lat = 0, Ready = hostReady, Av = _hostAv }); // хост всегда первый
            foreach (Conn c in Conns) list.Add(new PInfo { Name = c.Name, Lat = c.Lat, Ready = c.Ready, Av = c.Av });

            foreach (Conn c in Conns)
            {
                try
                {
                    StreamWriter sw = W(c.S);
                    sw.WriteLine("LIST " + list.Count);
                    for (int i = 0; i < list.Count; i++)
                        sw.WriteLine("PL " + list[i].Name + ";" + (list[i].Ready ? "1" : "0") + ";" + list[i].Lat);
                    sw.WriteLine("PING " + NowMs());
                } catch {}
            }

            // GO: все готовы и хотя бы один гость подключён -> игра стартует у всех одновременно
            bool go = false;
            if (!_goSent && hostReady && (_maxRoom <= 1 || Conns.Count >= 1))
            {
                go = true; foreach (Conn c in Conns) if (!c.Ready) go = false;
            }
            WriteState("host", _goSent ? "go" : "listening", _room, _hostPort, true, list, 0, null);
            if (go)
            {
                _goSent = true;
                Log("GO: all ready, sending to " + Conns.Count + " guest(s)");
                foreach (Conn c in Conns) { try { W(c.S).WriteLine("GO"); } catch {} }
            }
        }
    }

    // обновляет локальный state.json клиента из списка игроков, полученного от хоста
    static void SyncClient(List<PInfo> pl, string myName, int port, bool goSeen)
    {
        for (int i = 0; i < pl.Count; i++)
            if (string.IsNullOrEmpty(pl[i].Av) && !string.IsNullOrEmpty(AvArr[i])) pl[i].Av = AvArr[i];
        int selfIdx = 0;
        for (int i = 0; i < pl.Count; i++) if (pl[i].Name == myName) { selfIdx = i; break; }
        WriteState("client", goSeen ? "go" : "connected", "", port, false, new List<PInfo>(pl), selfIdx, null);
    }

    static void RunClient(string[] args)
    {
        string host = GetStr(args, "--host", "");
        int port = GetInt(args, "--port", 27015);
        string myName = CleanName(GetStr(args, "--name", "Игрок"));
        string avFile = GetStr(args, "--avatarfile", "");

        if (string.IsNullOrEmpty(host))
        {
            WriteState("client", "error", "", port, false, new List<PInfo>(), -1, "не указан адрес хоста (--host)");
            Log("client: no --host");
            Environment.Exit(1);
            return;
        }

        List<PInfo> pl = new List<PInfo>();
        WriteState("client", "connecting", "", port, false, pl, -1, null);
        for (int attempt = 1; attempt <= 6; attempt++)
        {
            TcpClient tc = null;
            try
            {
                tc = new TcpClient();
                tc.SendTimeout = 10000; tc.ReceiveTimeout = 20000; // хост шлёт PING каждые 2с; запас на NAT/файрволы
                tc.Connect(host, port);
                NetworkStream s = tc.GetStream();
                StreamWriter w = W(s);

                w.WriteLine("HELLO " + myName);
                string avb = ReadAv(avFile);
                if (avb != null) w.WriteLine("AVI " + avb);
                string ln = ReadLine(s);
                if (ln == null || !ln.StartsWith("WELCOME")) { Log("client: no WELCOME"); Close(tc); continue; }
                SyncClient(pl, myName, port, _goSeen);

                // поток готовности: шлёт READY/NOREADY при смене флага (лаунчер пишет ready.flag)
                Thread rd = new Thread(() =>
                {
                    bool last = ReadyFlag("client");
                    Log("rd-thread start, flag=" + (last ? "true" : "false") + ", name=" + myName);
                    try { w.WriteLine(last ? "READY" : "NOREADY"); } catch {}
                    while (!_goSeen) // после GO игра уже стартовала — поток готовности не нужен
                    {
                        try
                        {
                            bool cur = ReadyFlag("client");
                            if (cur != last) { w.WriteLine(cur ? "READY" : "NOREADY"); last = cur; } Log("rd flag changed -> " + cur);
                            Thread.Sleep(1000);
                        }
                        catch { break; }
                    }
                });
                rd.IsBackground = true; rd.Priority = ThreadPriority.Lowest; rd.Start();

                // буфер списка игроков: хост шлёт строку LIST n и затем n строк PL
                List<PInfo> pend = new List<PInfo>(); int need = 0;

                while (true)
                {
                    ln = ReadLine(s);
                    if (ln == null || ln.Length == 0) break;
                    string[] p = ln.Split(' ');
                    if (p[0] == "PING") w.WriteLine("PONG " + NowMs());
                    else if (p[0] == "LIST" && p.Length > 1) { need = SafeInt(p[1], 0); pend.Clear(); }
                    else if (p[0] == "PL" && p.Length > 1)
                    {
                        string[] it = p[1].Split(';');
                        PInfo pi = new PInfo { Name = CleanName(it[0]), Ready = it.Length > 1 && it[1] == "1", Lat = SafeInt(it.Length > 2 ? it[2] : "0", 0) };
                        pend.Add(pi);
                        if (need == 0 || pend.Count >= need)
                        {
                            lock (Sync) { pl.Clear(); for (int i = 0; i < pend.Count; i++) pl.Add(pend[i]); }
                            pend.Clear(); need = 0;
                            SyncClient(pl, myName, port, _goSeen);
                        }
                    }
                    else if (p[0] == "PLAV" && p.Length > 2)
                    {
                        int slot = SafeInt(p[1], -1); string b64 = p[2];
                        if (slot >= 0 && slot < AvArr.Length && b64.Length <= 6000) { lock (Sync) { AvArr[slot] = b64; } }
                    }
                    else if (p[0] == "GO")
                    {
                        Log("client: GO"); _goSeen = true; SyncClient(pl, myName, port, true); break;
                    }
                    else if (p[0] == "FULL")
                    {
                        WriteState("client", "error", "", port, false, pl, -1, "комната заполнена"); Close(tc); break;
                    }
                    else
                    {
                        WriteState("client", "error", "", port, false, pl, -1, ln); Close(tc); break;
                    }
                }
                SyncClient(pl, myName, port, _goSeen);
                Close(tc);
                if (_goSeen) return; // игра стартовала — не переподключаться и не слать HELLO заново
            }
            catch (Exception ex)
            {
                Log("client connect attempt " + attempt + " failed: " + ex.Message);
                if (tc != null) Close(tc);
                if (attempt >= 6) WriteState("client", "disconnected", "", port, false, pl, -1, "не удалось подключиться к хосту");
            }
            Thread.Sleep(1500);
        }
    }
}
