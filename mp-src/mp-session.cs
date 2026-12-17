// Star RP - Multiplayer session tool
// Протокол (TCP, строки, завершающиеся \n):
//   клиент -> хост: HELLO <имя> | AVI <base64 rgba32x32> | READY | NOREADY | PONG <мс> | BYE
//   хост  -> клиент: WELCOME | SLOT <n> | PLAV <слот> <base64> | LIST <n> |
//                    PL <имя>;<готов>;<пинг> | PING <мс> | GO | FULL
// Готовность каждого игрока задаётся файлом <role>.ready.flag в mp-tool (пишет лаунчер).
// GO рассылается только когда готовы ВСЕ, и гостей в комнате хотя бы один:
// игра стартует у всех одновременно и никто не запускается в одиночку.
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
    const int MAX_ROOM = 5;   // хост + до 4 гостей
    const int MIN_ROOM = 2;   // меньше двух — это не мультиплеер

    static readonly List<Conn> Conns = new List<Conn>();
    static readonly object Sync = new object();
    // Tick/ServeGuest/rd пишут в лог одновременно; без блокировки строки теряются
    static readonly object LogSync = new object();

    static string _room = "Star Room";
    static int _maxRoom = MAX_ROOM;
    static int _hostPort = 27015;
    static bool _goSent = false;
    static bool _goSeen = false;
    static string _hostName = "Игрок";
    static string _hostAv = null;

    class Conn
    {
        public NetworkStream S;
        public string Name;
        public int Lat;
        public volatile bool Ready;
        public string Av;
        public long PingAt;
        public bool PingOut;
    }

    class PInfo { public string Name; public int Lat; public bool Ready; public string Av; }

    // аватары, полученные клиентом от хоста: слот 0 = хост, 1..4 = гости
    static readonly string[] AvArr = new string[MAX_ROOM + 1];
    static int _selfSlot = -1;

    static string MpDir()
    {
        string a = Environment.GetEnvironmentVariable("APPDATA");
        if (string.IsNullOrEmpty(a)) a = Path.GetTempPath();
        string p = Path.Combine(a, "StarProject", "mp-tool");
        try { Directory.CreateDirectory(p); } catch { }
        return p;
    }

    static void Log(string s)
    {
        lock (LogSync)
        {
            try { File.AppendAllText(Path.Combine(MpDir(), "log.txt"), DateTime.Now.ToString("HH:mm:ss") + "  " + s + "\n"); }
            catch { }
        }
    }

    static bool ReadyFlag(string role)
    {
        try { return File.Exists(Path.Combine(MpDir(), role + ".ready.flag")); } catch { return false; }
    }

    static string Esc(string s)
    {
        return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", "");
    }

    // имя игрока: без ';' (разделитель протокола) и переводов строк, максимум 24 символа
    static string CleanName(string s)
    {
        if (s == null) s = "";
        StringBuilder sb = new StringBuilder();
        foreach (char ch in s)
        {
            if (ch == ';' || ch == '\r' || ch == '\n' || ch == '\t') continue;
            if (ch < ' ') continue;
            sb.Append(ch);
        }
        s = sb.ToString().Trim();
        if (s.Length == 0) return "Игрок";
        return s.Length > 24 ? s.Substring(0, 24) : s;
    }

    static long NowMs() { return DateTimeOffset.Now.ToUnixTimeMilliseconds(); }
    static int SafeInt(string s, int def) { int v; return int.TryParse(s, out v) ? v : def; }

    static StreamWriter W(NetworkStream s) { return new StreamWriter(s) { AutoFlush = true }; }

    // читает 4096 байт сырых RGBA 32x32 и отдаёт base64 (или null)
    static string ReadAv(string file)
    {
        try
        {
            if (string.IsNullOrEmpty(file)) return null;
            byte[] b = File.ReadAllBytes(file);
            if (b.Length == 4096) return Convert.ToBase64String(b);
        }
        catch { }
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
        // пишем через временный файл: лаунчер читает state.json в этот же момент
        // и не должен увидеть недописанный JSON
        try
        {
            string dst = Path.Combine(MpDir(), "state.json");
            string tmp = dst + ".tmp";
            File.WriteAllText(tmp, sb.ToString());
            if (File.Exists(dst)) File.Delete(dst);
            File.Move(tmp, dst);
        }
        catch { }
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
            try { Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.BelowNormal; } catch { }
            if (args.Length > 0 && args[0] == "host") RunHost(args);
            else if (args.Length > 0 && args[0] == "client") RunClient(args);
            else Console.Error.WriteLine("usage: mp-session.exe host|client [options]");
        }
        catch (Exception ex) { Log("FATAL " + ex.Message); Environment.Exit(1); }
    }

    static readonly System.Collections.Concurrent.ConcurrentDictionary<NetworkStream, StringBuilder> LineBufs =
        new System.Collections.Concurrent.ConcurrentDictionary<NetworkStream, StringBuilder>();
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

    static void Close(TcpClient tc) { try { tc.Close(); } catch { } }

    // ==== ХОСТ ====

    static void RunHost(string[] args)
    {
        int port = GetInt(args, "--port", 27015);
        // имя комнаты: без переводов строк и лишних пробелов, максимум 40 символов
        _room = (GetStr(args, "--room", "Star Room") ?? "").Replace("\r", " ").Replace("\n", " ").Trim();
        if (_room.Length == 0) _room = "Star Room";
        if (_room.Length > 40) _room = _room.Substring(0, 40);
        _hostName = CleanName(GetStr(args, "--name", "Игрок"));
        _hostAv = ReadAv(GetStr(args, "--avatarfile", ""));
        _maxRoom = Math.Max(MIN_ROOM, Math.Min(MAX_ROOM, GetInt(args, "--max", MAX_ROOM)));
        _hostPort = port;

        TcpListener l;
        try
        {
            l = new TcpListener(IPAddress.Any, port);
            // без этого порт остаётся в TIME_WAIT и следующий запуск падает
            // с «разрешается только одно использование адреса сокета»
            l.Server.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
            l.Start();
        }
        catch (Exception ex)
        {
            WriteState("host", "error", "", port, true, new List<PInfo>(), 0,
                "Не удалось занять порт " + port + ". Он занят другой программой или старой сессией: " + ex.Message);
            Log("host listen failed: " + ex.Message);
            Environment.Exit(1);
            return;
        }
        Log("host listening on " + port + " room=" + _room + " max=" + _maxRoom);

        Thread tickTh = new Thread(() => { while (true) { try { Tick(); } catch { } Thread.Sleep(1500); } });
        tickTh.Priority = ThreadPriority.Lowest; tickTh.IsBackground = true; tickTh.Start();

        // одно блокирующее ожидание на итерацию: раньше при полной комнате Accept()
        // возвращался мгновенно и цикл крутился вхолостую, съедая ядро
        while (true)
        {
            TcpClient tc;
            try { tc = l.AcceptTcpClient(); } catch { break; }
            bool reject;
            lock (Sync) { reject = _goSent || Conns.Count >= _maxRoom - 1; }
            if (reject)
            {
                try { W(tc.GetStream()).WriteLine("FULL"); } catch { }
                Log("rejected: room full (max=" + _maxRoom + ") or already started");
                Close(tc);
                continue;
            }
            Thread th = new Thread(() => ServeGuest(tc));
            th.Priority = ThreadPriority.Lowest;
            th.Start();
        }
    }

    static bool NameTakenLocked(string name, NetworkStream self)
    {
        for (int i = 0; i < Conns.Count; i++)
            if (!ReferenceEquals(Conns[i].S, self) &&
                string.Equals(Conns[i].Name, name, StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }

    static void ServeGuest(TcpClient tc)
    {
        NetworkStream s = null;
        Conn self = null;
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

                if (ln.StartsWith("HELLO"))
                {
                    string nm = CleanName(ln.Length > 5 ? ln.Substring(5) : "Игрок");
                    Conn c;
                    lock (Sync)
                    {
                        if (_goSent || Conns.Count >= _maxRoom - 1) { w.WriteLine("FULL"); return; }
                        // одинаковые имена ломают поиск «своего» слота на клиенте
                        string uniq = nm; int n = 2;
                        while (NameTakenLocked(uniq, s)) { uniq = nm + " (" + n + ")"; n++; }
                        c = new Conn();
                        c.S = s; c.Name = uniq; c.Av = null; c.Lat = 0;
                        Conns.Add(c);
                        self = c;
                    }
                    Log("guest connected: " + c.Name);
                    w.WriteLine("WELCOME");
                    // имя комнаты и размер — чтобы гость видел их в лобби, а не пустоту
                    w.WriteLine("ROOM " + _maxRoom + " " + _room);
                    // свой слот: 0 — хост, гость i занимает слот i+1
                    int mySlot;
                    lock (Sync) { mySlot = Conns.IndexOf(c) + 1; }
                    w.WriteLine("SLOT " + mySlot);
                    if (_hostAv != null) w.WriteLine("PLAV 0 " + _hostAv);
                    // аватары уже подключённых гостей
                    lock (Sync)
                        for (int i = 0; i < Conns.Count; i++)
                            if (!ReferenceEquals(Conns[i], c) && !string.IsNullOrEmpty(Conns[i].Av))
                                w.WriteLine("PLAV " + (i + 1) + " " + Conns[i].Av);
                    Tick(); // сразу отдать полный список, не дожидаясь следующего тика
                }
                else if (ln.StartsWith("AVI") && ln.Length > 4)
                {
                    string b64 = ln.Substring(4).Trim();
                    if (self == null) continue;
                    if (b64.Length > 6000) { Log("guest avatar rejected (>6KB): " + self.Name); continue; }
                    int slot;
                    lock (Sync) { self.Av = b64; slot = Conns.IndexOf(self) + 1; }
                    Log("guest avatar received: " + self.Name);
                    lock (Sync)
                        for (int i = 0; i < Conns.Count; i++)
                            if (Conns[i].S != null)
                                try { W(Conns[i].S).WriteLine("PLAV " + slot + " " + b64); } catch { }
                }
                else if (ln == "READY") { if (self != null) { self.Ready = true; Log("guest ready: " + self.Name); } }
                else if (ln == "NOREADY") { if (self != null) { self.Ready = false; Log("guest not ready: " + self.Name); } }
                else if (ln.StartsWith("PONG"))
                {
                    if (self != null)
                    {
                        long sent = self.PingAt;
                        if (sent > 0) self.Lat = (int)Math.Max(0, NowMs() - sent);
                        self.PingOut = false;
                    }
                }
                else if (ln == "BYE") break;
                else if (ln != "PING") Log("guest unknown cmd: [" + ln.Substring(0, Math.Min(ln.Length, 40)) + "]");
            }
        }
        catch (Exception ex) { Log("ServeGuest exception: " + ex.Message); }
        finally
        {
            if (self != null)
            {
                lock (Sync) Conns.Remove(self);
                Log("guest left: " + self.Name);
            }
            Close(tc);
        }
    }

    static void Tick()
    {
        bool hostReady = ReadyFlag("host");
        lock (Sync)
        {
            List<PInfo> list = new List<PInfo>();
            list.Add(new PInfo { Name = _hostName, Lat = 0, Ready = hostReady, Av = _hostAv });
            foreach (Conn c in Conns) list.Add(new PInfo { Name = c.Name, Lat = c.Lat, Ready = c.Ready, Av = c.Av });

            long now = NowMs();
            foreach (Conn c in Conns)
            {
                try
                {
                    StreamWriter sw = W(c.S);
                    sw.WriteLine("LIST " + list.Count);
                    for (int i = 0; i < list.Count; i++)
                        sw.WriteLine("PL " + list[i].Name + ";" + (list[i].Ready ? "1" : "0") + ";" + list[i].Lat);
                    c.PingAt = now; c.PingOut = true;
                    sw.WriteLine("PING " + now);
                }
                catch
                {
                    // сокет мёртв — следующие тики его не увидят, поток уберёт сам
                    try { c.S.Close(); } catch { }
                }
            }

            // GO: хост готов, все готовы и в комнате есть хотя бы один гость.
            // Раньше при max=1 условие «гость не нужен» пропускало старт в одиночку.
            bool go = false;
            if (!_goSent && hostReady && Conns.Count >= 1)
            {
                go = true;
                foreach (Conn c in Conns) if (!c.Ready) { go = false; break; }
            }
            WriteState("host", (go || _goSent) ? "go" : "listening", _room, _hostPort, true, list, 0, null);
            if (go)
            {
                _goSent = true;
                Log("GO: all ready, players=" + list.Count + ", guests=" + Conns.Count);
                foreach (Conn c in Conns) { try { W(c.S).WriteLine("GO"); } catch { } }
            }
        }
    }

    // ==== КЛИЕНТ ====

    static void SyncClient(List<PInfo> pl, int port, bool goSeen, string err)
    {
        SyncClient(pl, port, goSeen, err, null, 0);
    }

    static void SyncClient(List<PInfo> pl, int port, bool goSeen, string err, string room, int maxN)
    {
        for (int i = 0; i < pl.Count; i++)
            if (string.IsNullOrEmpty(pl[i].Av) && i < AvArr.Length && !string.IsNullOrEmpty(AvArr[i])) pl[i].Av = AvArr[i];
        int idx = 0;
        if (_selfSlot >= 0 && _selfSlot < pl.Count) idx = _selfSlot;
        if (maxN > 0) _maxRoom = Math.Max(MIN_ROOM, Math.Min(MAX_ROOM, maxN));
        if (!string.IsNullOrEmpty(room)) _room = room;
        WriteState("client", goSeen ? "go" : (_selfSlot >= 0 || pl.Count > 0 ? "connected" : "connecting"), _room, port, false, new List<PInfo>(pl), idx, err);
    }

    static void RunClient(string[] args)
    {
        string host = GetStr(args, "--host", "");
        int port = GetInt(args, "--port", 27015);
        string myName = CleanName(GetStr(args, "--name", "Игрок"));
        string avFile = GetStr(args, "--avatarfile", "");
        _selfSlot = -1;

        if (string.IsNullOrEmpty(host))
        {
            WriteState("client", "error", "", port, false, new List<PInfo>(), -1, "Не указан адрес хоста: впиши IP хоста в поле «IP или адрес хоста»");
            Log("client: no --host");
            Environment.Exit(1);
            return;
        }

        List<PInfo> pl = new List<PInfo>();
        string lastErr = null;
        WriteState("client", "connecting", "", port, false, pl, -1, null);

        for (int attempt = 1; attempt <= 6; attempt++)
        {
            TcpClient tc = null;
            try
            {
                tc = new TcpClient();
                tc.SendTimeout = 10000;
                // хост шлёт PING каждые 1.5 с; 20 с — запас на NAT и медленную сеть
                tc.ReceiveTimeout = 20000;
                tc.Connect(host, port);
                NetworkStream s = tc.GetStream();
                StreamWriter w = W(s);

                w.WriteLine("HELLO " + myName);
                string avb = ReadAv(avFile);
                if (avb != null) w.WriteLine("AVI " + avb);

                string ln = ReadLine(s);
                if (ln == null) { Log("client: no reply from host"); lastErr = "Хост не ответил. Проверь IP, порт и что комната создана."; Close(tc); Thread.Sleep(1200); continue; }
                if (ln.StartsWith("FULL"))
                {
                    WriteState("client", "error", "", port, false, pl, -1, "Комната заполнена: в ней уже максимум игроков или игра уже началась");
                    Log("client: room full");
                    Close(tc);
                    return;
                }
                if (!ln.StartsWith("WELCOME")) { Log("client: unexpected greeting [" + ln + "]"); lastErr = "Неожиданный ответ хоста: " + ln; Close(tc); Thread.Sleep(1200); continue; }

                lastErr = null;
                SyncClient(pl, port, _goSeen, null);

                // поток готовности: шлёт READY/NOREADY при смене флага (лаунчер пишет ready.flag)
                Thread rd = new Thread(() =>
                {
                    bool last = ReadyFlag("client");
                    try { w.WriteLine(last ? "READY" : "NOREADY"); } catch { }
                    while (!_goSeen)
                    {
                        try
                        {
                            bool cur = ReadyFlag("client");
                            if (cur != last) { w.WriteLine(cur ? "READY" : "NOREADY"); last = cur; Log("ready flag -> " + cur); }
                            Thread.Sleep(700);
                        }
                        catch { break; }
                    }
                });
                rd.IsBackground = true; rd.Priority = ThreadPriority.Lowest; rd.Start();

                List<PInfo> pend = new List<PInfo>(); int need = 0;
                while (true)
                {
                    ln = ReadLine(s);
                    if (ln == null || ln.Length == 0) break;
                    if (ln.StartsWith("PING"))
                    {
                        try { w.WriteLine("PONG " + NowMs()); } catch { }
                        // пока игра запущена, state.json должен оставаться свежим,
                        // иначе лаунчер решит, что сессия закрыта
                        if (_goSeen) SyncClient(pl, port, true, null);
                    }
                    else if (ln.StartsWith("LIST"))
                    {
                        need = SafeInt(ln.Length > 5 ? ln.Substring(5).Trim() : "0", 0);
                        pend.Clear();
                    }
                    else if (ln.StartsWith("PL "))
                    {
                        string body = ln.Substring(3);
                        string[] it = body.Split(';');
                        PInfo pi = new PInfo();
                        pi.Name = CleanName(it.Length > 0 ? it[0] : "Игрок");
                        pi.Ready = it.Length > 1 && it[1] == "1";
                        pi.Lat = SafeInt(it.Length > 2 ? it[2] : "0", 0);
                        pend.Add(pi);
                        if (need == 0 || pend.Count >= need)
                        {
                            lock (Sync) { pl.Clear(); for (int i = 0; i < pend.Count; i++) pl.Add(pend[i]); }
                            pend.Clear(); need = 0;
                            SyncClient(pl, port, _goSeen, null);
                        }
                    }
                    else if (ln.StartsWith("SLOT")) { _selfSlot = SafeInt(ln.Length > 5 ? ln.Substring(5).Trim() : "-1", -1); SyncClient(pl, port, _goSeen, null); }
                    else if (ln.StartsWith("ROOM "))
                    {
                        string rb = ln.Substring(5);
                        int sp = rb.IndexOf(' ');
                        int mm = sp > 0 ? SafeInt(rb.Substring(0, sp), MAX_ROOM) : MAX_ROOM;
                        string rn = sp > 0 ? rb.Substring(sp + 1) : "";
                        if (!string.IsNullOrEmpty(rn)) _room = rn.Length > 40 ? rn.Substring(0, 40) : rn;
                        _maxRoom = Math.Max(MIN_ROOM, Math.Min(MAX_ROOM, mm));
                        SyncClient(pl, port, _goSeen, null);
                    }
                    else if (ln.StartsWith("PLAV"))
                    {
                        string[] pv = ln.Split(' ');
                        int slot = pv.Length > 1 ? SafeInt(pv[1], -1) : -1;
                        if (pv.Length > 2 && slot >= 0 && slot < AvArr.Length && pv[2].Length <= 6000) AvArr[slot] = pv[2];
                    }
                    else if (ln.StartsWith("GO"))
                    {
                        Log("client: GO");
                        _goSeen = true;
                        SyncClient(pl, port, true, null);
                        break;
                    }
                    else Log("client: unknown line [" + ln.Substring(0, Math.Min(ln.Length, 40)) + "]");
                }

                // после GO процесс не выходит: state.json продолжает обновляться, пока
                // жива игра — иначе лаунчер покажет «сессия закрыта» сразу после старта
                if (_goSeen)
                {
                    Log("client: game started, keeping session state alive");
                    while (true) { SyncClient(pl, port, true, null); Thread.Sleep(2000); }
                }

                SyncClient(pl, port, false, lastErr);
                Close(tc);
            }
            catch (Exception ex)
            {
                lastErr = "Не удалось подключиться к " + host + ":" + port + " (" + ex.Message + ")";
                Log("client connect attempt " + attempt + " failed: " + ex.Message);
                if (tc != null) Close(tc);
                if (attempt >= 6)
                    WriteState("client", "disconnected", "", port, false, pl, -1,
                        "Не удалось подключиться к " + host + ":" + port + ". Проверь, что хост создал комнату, порт совпадает и сеть пропускает соединение.");
            }
            Thread.Sleep(1500);
        }
    }
}
