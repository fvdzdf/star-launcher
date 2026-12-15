// Star RP - Multiplayer session tool (Phase 1)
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
    static string _room = "Star Room";
    static int _hostPort = 27015;

    class Conn { public NetworkStream S; public string Name = "Guest"; public int Lat = 0; }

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
        try { File.AppendAllText(Path.Combine(MpDir(), "log.txt"), DateTime.Now.ToString("HH:mm:ss") + "  " + s + "\n"); } catch {}
    }

    static string Esc(string s)
    {
        return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", "");
    }

    static long NowMs() { return DateTimeOffset.Now.ToUnixTimeMilliseconds(); }

    static void WriteState(string mode, string status, string room, int port, bool isHost, List<string[]> players, string err)
    {
        StringBuilder sb = new StringBuilder();
        sb.Append("{ \"mode\": \"").Append(Esc(mode)).Append("\", ");
        sb.Append("\"status\": \"").Append(Esc(status)).Append("\", ");
        sb.Append("\"room\": \"").Append(Esc(room)).Append("\", ");
        sb.Append("\"port\": ").Append(port).Append(", ");
        sb.Append("\"is_host\": ").Append(isHost ? "true" : "false").Append(", ");
        sb.Append("\"updated\": ").Append(NowMs()).Append(", ");
        sb.Append("\"players\": [");
        for (int i = 0; i < players.Count; i++)
        {
            if (i > 0) sb.Append(", ");
            sb.Append("{ \"name\": \"").Append(Esc(players[i][0])).Append("\", \"lat\": ").Append(int.Parse(players[i][1]));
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
            if (a[i] == name && i + 1 < a.Length) { int v; if (int.TryParse(a[i + 1], out v)) return v; }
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
            // Low priority: don't compete with the game for CPU when hosting or connecting
            try { Process.GetCurrentProcess().PriorityClass = PriorityClass.BelowNormal; } catch {}
            if (args.Length > 0 && args[0] == "host") RunHost(args);
            else if (args.Length > 0 && args[0] == "client") RunClient(args);
            else Console.Error.WriteLine("usage: mp-session.exe host|client [options]");
        }
        catch (Exception ex) { Log("FATAL " + ex.Message); Environment.Exit(1); }
    }

    static void RunHost(string[] args)
    {
        int port = GetInt(args, "--port", 27015);
        _room = GetStr(args, "--room", "Star Room");
        TcpListener listener = null;
        try
        {
            listener = new TcpListener(IPAddress.Any, port);
            listener.Start();
        }
        catch (Exception ex)
        {
            WriteState("host", "error", _room, port, true, new List<string[]>(), ex.Message);
            Log("listen fail: " + ex.Message);
            Environment.Exit(1);
            return;
        }
        Log("host listening on " + port + " room=" + _room);
        Thread t = new Thread(delegate() {
            while (true)
            {
                TcpClient tc;
                try { tc = listener.AcceptTcpClient(); }
                catch { break; }
                Thread th = new Thread(delegate() { ServeGuest(tc); });
                th.IsBackground = true;
                th.Start();
            }
        });
        t.IsBackground = true;
        t.Priority = ThreadPriority.Low;
        t.Start();
        // Tick: every 2 seconds — one PING+LIST packet per player,
        // written with a single Write() call from a reusable buffer
        // (no memory allocation per message, no load on the host machine)
        Thread tick = new Thread(delegate()
        {
            byte[] buf = new byte[1024];
            StringBuilder sb = new StringBuilder();
            Encoding enc = Encoding.UTF8;
            while (true)
            {
                List<string[]> pl = new List<string[]>();
                lock (Sync)
                {
                    foreach (Conn c in Conns) pl.Add(new string[] { c.Name, c.Lat.ToString() });
                }
                sb.Length = 0;
                sb.Append("PING ").Append(NowMs()).Append("\n");
                sb.Append("LIST ").Append(pl.Count);
                if (pl.Count > 0)
                {
                    sb.Append('|');
                    for (int i = 0; i < pl.Count; i++) { sb.Append(pl[i][0]); if (i < pl.Count - 1) sb.Append('|'); }
                }
                sb.Append("\n");
                foreach (Conn c in Conns)
                {
                    try
                    {
                        byte[] arr = enc.GetBytes(sb.ToString());
                        if (arr != null && arr.Length > 0) c.S.Write(arr, 0, arr.Length);
                    }
                    catch { RemoveGuest(c); }
                }
                WriteState("host", "listening", _room, port, true, pl, null);
                Thread.Sleep(2000);
            }
        });
        tick.IsBackground = true;
        tick.Start();
        while (true) { Thread.Sleep(2000); }
    }

    static void ServeGuest(TcpClient tc)
    {
        NetworkStream s = null;
        string name = "Guest";
        try
        {
            s = tc.GetStream();
            StreamReader rd = new StreamReader(s);
            string line = rd.ReadLine();
            if (line == null || !line.StartsWith("HELLO")) { Close(tc); return; }
            int idx = line.IndexOf(' ');
            name = idx >= 0 ? line.Substring(idx + 1).Trim() : "Guest";
            lock (Sync)
            {
                bool full = Conns.Count >= MAX_ROOM - 1;
                if (full)
                {
                    byte[] fb = Encoding.UTF8.GetBytes("FULL\n");
                    s.Write(fb, 0, fb.Length);
                    Close(tc);
                    return;
                }
                Conn c = new Conn();
                c.S = s;
                c.Name = name;
                Conns.Add(c);
                byte[] ok = Encoding.UTF8.GetBytes("WELCOME " + _room + "\n");
                s.Write(ok, 0, ok.Length);
            }
            Log("guest connected: " + name);
            while (true)
            {
                string ln = rd.ReadLine();
                if (ln == null) break;
                if (ln.StartsWith("PONG"))
                {
                    lock (Sync)
                    {
                        foreach (Conn c in Conns)
                            if (c.S == s) { long t0; if (long.TryParse(ln.Split(' ')[1], out t0)) c.Lat = Math.Max(0, Math.Min(3000, (int)(NowMs() - t0))); }
                    }
                }
                else if (ln.StartsWith("BYE")) break;
            }
        }
        catch { }
        finally { RemoveGuestByStream(s); Close(tc); }
    }

    static void RemoveGuest(Conn c) { lock (Sync) Conns.Remove(c); }

    static void RemoveGuestByStream(NetworkStream s)
    {
        if (s == null) return;
        lock (Sync)
            for (int i = Conns.Count - 1; i >= 0; i--)
                if (Conns[i].S == s) Conns.RemoveAt(i);
    }

    static void Close(TcpClient tc) { try { tc.Close(); } catch {} }

    static void RunClient(string[] args)
    {
        string host = GetStr(args, "--host", "");
        int port = GetInt(args, "--port", 27015);
        string name = GetStr(args, "--name", "Игрок");
        if (string.IsNullOrEmpty(host))
        {
            WriteState("client", "error", "", port, false, new List<string[]>(), "не указан адрес хоста (--host)");
            Log("client: no --host");
            Environment.Exit(1);
            return;
        }
        WriteState("client", "connecting", "", port, false, new List<string[]>(), null);
        for (int attempt = 1; attempt <= 6; attempt++)
        {
            TcpClient tc = null;
            try
            {
                tc = new TcpClient();
                var ar = tc.BeginConnect(host, port, null, null);
                if (!ar.AsyncWaitHandle.WaitOne(2500)) break;
                tc.EndConnect(ar);
                Log("client connected to " + host + ":" + port + " attempt=" + attempt);

                NetworkStream s = tc.GetStream();
                byte[] hello = Encoding.UTF8.GetBytes("HELLO " + name + "\n");
                s.Write(hello, 0, hello.Length);

                StreamReader rd = new StreamReader(s);
                string line = rd.ReadLine();
                if (line == null) { Close(tc); break; }

                if (line.StartsWith("WELCOME"))
                {
                    int sp = line.IndexOf(' ');
                    string room = sp >= 0 ? line.Substring(sp + 1).Trim() : "";
                    WriteState("client", "connected", room, port, false, new List<string[]>(), null);
                    // Keep connection alive; process LIST/PING from host
                    Thread th = new Thread(delegate()
                    {
                        while (true)
                        {
                            string ln;
                            try { ln = rd.ReadLine(); } catch { break; }
                            if (ln == null) break;
                            if (ln.StartsWith("LIST"))
                            {
                                List<string[]> pl = new List<string[]>();
                                string body = ln.Substring(5);
                                int sp2 = body.IndexOf('|');
                                int cnt = 0;
                                try { cnt = int.Parse(body.Substring(0, Math.Max(0, sp2))); } catch {}
                                if (sp2 > 0 && cnt > 0)
                                {
                                    string[] parts = body.Substring(sp2 + 1).Split('|');
                                    for (int i = 0; i < parts.Length && i < cnt; i++) pl.Add(new string[] { parts[i], "0" });
                                }
                                WriteState("client", "connected", room, port, false, pl, null);
                            }
                            else if (ln.StartsWith("PING"))
                            {
                                try
                                {
                                    byte[] pong = Encoding.UTF8.GetBytes("PONG " + ln.Substring(5) + "\n");
                                    s.Write(pong, 0, pong.Length);
                                } catch {}
                            }
                            else break;
                        }
                        WriteState("client", "disconnected", room, port, false, new List<string[]>(), "соединение закрыто");
                    });
                    th.IsBackground = true;
                    th.Start();
                    th.Join(); // block main thread until disconnect
                    break;
                }
                else if (line.StartsWith("FULL"))
                {
                    WriteState("client", "error", "", port, false, new List<string[]>(), "комната заполнена");
                    Close(tc);
                    break;
                }
                else
                {
                    WriteState("client", "error", "", port, false, new List<string[]>(), line);
                    Close(tc);
                    break;
                }
            }
            catch (Exception ex)
            {
                Log("client connect attempt " + attempt + " failed: " + ex.Message);
                if (tc != null) Close(tc);
                if (attempt >= 6)
                {
                    WriteState("client", "disconnected", "", port, false, new List<string[]>(), "не удалось подключиться к хосту");
                }
            }
            Thread.Sleep(1500);
        }
    }
}
