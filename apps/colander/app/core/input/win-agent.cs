// Colander's Windows input agent (compiled by PowerShell's Add-Type at start; no install, no admin rights).
// Finds the game's window from its process tree, tells whether Windows considers it "Not responding",
// brings it to the front, and sends mouse and keyboard input with SendInput (scan codes, so DirectInput/raw-input games see it).
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class ColAgent
{
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct HARDWAREINPUT { public uint uMsg; public ushort wParamL, wParamH; }
    [StructLayout(LayoutKind.Explicit)] struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; [FieldOffset(0)] public HARDWAREINPUT hi; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public InputUnion u; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct PROCESSENTRY32W { public uint dwSize, cntUsage, th32ProcessID; public IntPtr th32DefaultHeapID; public uint th32ModuleID, cntThreads, th32ParentProcessID; public int pcPriClassBase; public uint dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile; }
    delegate bool EnumProc(IntPtr hwnd, IntPtr lp);

    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr lp);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern IntPtr SetProcessDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder sb, int max);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snap, ref PROCESSENTRY32W e);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr snap, ref PROCESSENTRY32W e);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h, out long create, out long exit, out long kernel, out long user);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

    const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
    const uint MOUSE_LEFTDOWN = 0x0002, MOUSE_LEFTUP = 0x0004, MOUSE_RIGHTDOWN = 0x0008, MOUSE_RIGHTUP = 0x0010, MOUSE_WHEEL = 0x0800;
    const uint KEY_EXTENDED = 0x0001, KEY_UP = 0x0002, KEY_SCANCODE = 0x0008;

    // coordinates must match the screen's real pixels, also on 125 % / 150 % displays
    public static void Init()
    {
        try { if (SetProcessDpiAwarenessContext(new IntPtr(-4)) != IntPtr.Zero) return; } catch { }
        try { SetProcessDPIAware(); } catch { }
    }

    /// The game and every process it started (launchers, crash handlers, child engines)
    public static uint[] Tree(uint root)
    {
        var parent = new Dictionary<uint, List<uint>>();
        IntPtr snap = CreateToolhelp32Snapshot(0x2, 0);
        if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return new uint[] { root };
        try
        {
            var e = new PROCESSENTRY32W(); e.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
            if (Process32FirstW(snap, ref e)) do
            {
                List<uint> l; if (!parent.TryGetValue(e.th32ParentProcessID, out l)) { l = new List<uint>(); parent[e.th32ParentProcessID] = l; }
                if (e.th32ProcessID != e.th32ParentProcessID) l.Add(e.th32ProcessID);
            } while (Process32NextW(snap, ref e));
        }
        finally { CloseHandle(snap); }
        var res = new List<uint>(); var stack = new Stack<uint>(); var seen = new HashSet<uint>(); stack.Push(root);
        while (stack.Count > 0) { uint p = stack.Pop(); if (!seen.Add(p)) continue; res.Add(p); List<uint> k; if (parent.TryGetValue(p, out k)) foreach (var c in k) stack.Push(c); }
        return res.ToArray();
    }

    /// JSON of the biggest visible top-level window of these processes: client area in screen pixels, in front, not responding
    public static string Find(long[] pids)
    {
        var set = new HashSet<uint>(); foreach (var p in pids) set.Add((uint)p);
        IntPtr best = IntPtr.Zero; long bestArea = 0; RECT bestR = new RECT(); POINT bestP = new POINT();
        EnumWindows((h, lp) =>
        {
            uint pid; GetWindowThreadProcessId(h, out pid);
            if (!set.Contains(pid) || !IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true;   // GW_OWNER: skip owned pop-ups
            var cls = new StringBuilder(64); GetClassName(h, cls, 64);
            if (cls.ToString() == "ConsoleWindowClass") return true;                                         // a console window is not the game
            RECT r; if (!GetClientRect(h, out r)) return true;
            long area = (long)(r.Right - r.Left) * (r.Bottom - r.Top);
            if (IsIconic(h)) area = 1;
            if (area > bestArea) { POINT pt = new POINT(); ClientToScreen(h, ref pt); best = h; bestArea = area; bestR = r; bestP = pt; }
            return true;
        }, IntPtr.Zero);
        if (best == IntPtr.Zero) return "null";
        IntPtr fg = GetForegroundWindow(); bool front = fg == best || GetAncestor(fg, 3) == best;   // GA_ROOTOWNER
        return "{\"id\":" + best.ToInt64() + ",\"x\":" + bestP.X + ",\"y\":" + bestP.Y + ",\"w\":" + (bestR.Right - bestR.Left) + ",\"h\":" + (bestR.Bottom - bestR.Top)
            + ",\"fg\":" + (front ? "true" : "false") + ",\"hung\":" + (IsHungAppWindow(best) ? "true" : "false") + ",\"min\":" + (IsIconic(best) ? "true" : "false") + "}";
    }

    /// 1 = the game's own window is in front, 2 = one of its dialogs (Save, Open, a message box…), 0 = another program
    public static int Front(long id) { IntPtr h = new IntPtr(id), fg = GetForegroundWindow(); return fg == h ? 1 : GetAncestor(fg, 3) == h ? 2 : 0; }
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
    /// a dialog of the game is in front: close it as if Cancel / the X was pressed (never "Save" or "Open")
    public static bool CloseDialog(long id)
    {
        IntPtr h = new IntPtr(id), fg = GetForegroundWindow();
        if (fg == h || GetAncestor(fg, 3) != h) return false;
        return PostMessage(fg, 0x0010, IntPtr.Zero, IntPtr.Zero);   // WM_CLOSE
    }
    /// move the game's window to the middle of another screen (keeping its size; a maximised window is maximised there)
    public static bool Place(long id, int x, int y, int w, int hgt)
    {
        IntPtr h = new IntPtr(id); bool max = IsZoomed(h);
        if (max) ShowWindow(h, 9);
        RECT r; if (!GetWindowRect(h, out r)) return false;
        int ww = Math.Min(r.Right - r.Left, w), wh = Math.Min(r.Bottom - r.Top, hgt);
        bool ok = SetWindowPos(h, IntPtr.Zero, x + (w - ww) / 2, y + (hgt - wh) / 2, ww, wh, 0x0004 | 0x0010);   // NOZORDER | NOACTIVATE
        if (max) ShowWindow(h, 3);
        return ok;
    }
    /// the keyboard layout (input language) of the window in front, to notice and undo a layout switch
    public static long Layout() { uint pid; return GetKeyboardLayout(GetWindowThreadProcessId(GetForegroundWindow(), out pid)).ToInt64(); }
    public static bool SetLayout(long hkl) { return PostMessage(GetForegroundWindow(), 0x0050, IntPtr.Zero, new IntPtr(hkl)); }   // WM_INPUTLANGCHANGEREQUEST

    /// Windows only lets the program in front give the focus away; joining the input queues of both threads gets around it
    public static bool Focus(long id)
    {
        IntPtr h = new IntPtr(id);
        if (IsIconic(h)) ShowWindow(h, 9);   // SW_RESTORE
        uint dummy; uint fgThread = GetWindowThreadProcessId(GetForegroundWindow(), out dummy), me = GetCurrentThreadId();
        bool attached = fgThread != 0 && fgThread != me && AttachThreadInput(me, fgThread, true);
        try { BringWindowToTop(h); SetForegroundWindow(h); }
        finally { if (attached) AttachThreadInput(me, fgThread, false); }
        return GetForegroundWindow() == h;
    }

    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    // SendInput (not SetCursorPos) so Windows marks the move as program-made and the person-watch (ColUser) ignores it
    public static void Move(int x, int y)
    {
        int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = Math.Max(2, GetSystemMetrics(78)), vh = Math.Max(2, GetSystemMetrics(79));
        var i = new INPUT(); i.type = INPUT_MOUSE;
        i.u.mi.dx = (int)Math.Round((x - vx) * 65535.0 / (vw - 1)); i.u.mi.dy = (int)Math.Round((y - vy) * 65535.0 / (vh - 1));
        i.u.mi.dwFlags = 0x0001 | 0x8000 | 0x4000;   // MOVE | ABSOLUTE | VIRTUALDESK
        Send(i);
    }
    static void Send(INPUT i) { SendInput(1, new INPUT[] { i }, Marshal.SizeOf(typeof(INPUT))); }
    public static void Button(bool right, bool down)
    {
        var i = new INPUT(); i.type = INPUT_MOUSE;
        i.u.mi.dwFlags = right ? (down ? MOUSE_RIGHTDOWN : MOUSE_RIGHTUP) : (down ? MOUSE_LEFTDOWN : MOUSE_LEFTUP);
        Send(i);
    }
    public static void Wheel(int notches) { var i = new INPUT(); i.type = INPUT_MOUSE; i.u.mi.dwFlags = MOUSE_WHEEL; i.u.mi.mouseData = unchecked((uint)(notches * 120)); Send(i); }
    public static void Key(int vk, bool extended, bool down)
    {
        var i = new INPUT(); i.type = INPUT_KEYBOARD;
        i.u.ki.wVk = 0; i.u.ki.wScan = (ushort)MapVirtualKey((uint)vk, 0);
        i.u.ki.dwFlags = KEY_SCANCODE | (extended ? KEY_EXTENDED : 0) | (down ? 0 : KEY_UP);
        if (i.u.ki.wScan == 0) { i.u.ki.wVk = (ushort)vk; i.u.ki.dwFlags &= ~KEY_SCANCODE; }      // no scan code: fall back to the virtual key
        Send(i);
    }

    /// Memory in use (working set, bytes) by these processes together
    public static long Mem(long[] pids)
    {
        long total = 0;
        foreach (var p in pids) { try { using (var pr = System.Diagnostics.Process.GetProcessById((int)p)) total += pr.WorkingSet64; } catch { } }
        return total;
    }

    /// CPU time (ms) used so far by these processes together
    public static long Cpu(long[] pids)
    {
        long total = 0;
        foreach (var p in pids)
        {
            IntPtr h = OpenProcess(0x1000, false, (uint)p);   // PROCESS_QUERY_LIMITED_INFORMATION
            if (h == IntPtr.Zero) continue;
            long c, e, k, u; if (GetProcessTimes(h, out c, out e, out k, out u)) total += (k + u) / 10000;
            CloseHandle(h);
        }
        return total;
    }
}

// Virtual Xbox 360 gamepad through the ViGEmBus driver (github.com/nefarius/ViGEmBus), talking to it directly with the
// same IOCTLs as Nefarius' ViGEmClient library (MIT): open the bus, check its version, plug in an X360 pad, send reports, unplug.
// Nothing here works without the driver installed; Open() then says what is missing.
public static class ColPad
{
    [StructLayout(LayoutKind.Sequential)] struct SP_DEVICE_INTERFACE_DATA { public int cbSize; public Guid InterfaceClassGuid; public int Flags; public IntPtr Reserved; }
    [DllImport("setupapi.dll", SetLastError = true)] static extern IntPtr SetupDiGetClassDevs(ref Guid g, IntPtr enumerator, IntPtr parent, int flags);
    [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiEnumDeviceInterfaces(IntPtr set, IntPtr info, ref Guid g, int index, ref SP_DEVICE_INTERFACE_DATA data);
    [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr set, ref SP_DEVICE_INTERFACE_DATA data, IntPtr detail, int size, out int required, IntPtr info);
    [DllImport("setupapi.dll")] static extern bool SetupDiDestroyDeviceInfoList(IntPtr set);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateFile(string name, uint access, uint share, IntPtr sec, uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool DeviceIoControl(IntPtr dev, uint code, byte[] inBuf, int inSize, IntPtr outBuf, int outSize, out int returned, IntPtr overlapped);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

    static readonly Guid BUS = new Guid("96E42B22-F5E9-42F8-B043-ED0F932F014F");
    // CTL_CODE(FILE_DEVICE_BUS_EXTENDER 0x2A, 0x801 + n, METHOD_BUFFERED, FILE_WRITE_DATA)
    const uint PLUGIN = 0x2AA004, UNPLUG = 0x2AA008, CHECK_VERSION = 0x2AA00C, WAIT_READY = 0x2AA010, XUSB_SUBMIT = 0x2AA808;
    static IntPtr bus = IntPtr.Zero; static uint serial = 0;

    static byte[] U32s(params uint[] v) { var b = new byte[v.Length * 4]; for (int i = 0; i < v.Length; i++) BitConverter.GetBytes(v[i]).CopyTo(b, i * 4); return b; }
    static bool Io(uint code, byte[] buf) { int ret; return DeviceIoControl(bus, code, buf, buf.Length, IntPtr.Zero, 0, out ret, IntPtr.Zero); }

    /// "ok" or a sentence saying what is missing
    public static string Open()
    {
        if (serial != 0) return "ok";
        Guid g = BUS;
        IntPtr set = SetupDiGetClassDevs(ref g, IntPtr.Zero, IntPtr.Zero, 0x12);   // DIGCF_PRESENT | DIGCF_DEVICEINTERFACE
        if (set == new IntPtr(-1)) return "The ViGEmBus driver is not installed.";
        try
        {
            for (int index = 0; ; index++)
            {
                var d = new SP_DEVICE_INTERFACE_DATA(); d.cbSize = Marshal.SizeOf(typeof(SP_DEVICE_INTERFACE_DATA));
                if (!SetupDiEnumDeviceInterfaces(set, IntPtr.Zero, ref g, index, ref d)) break;
                int need; SetupDiGetDeviceInterfaceDetail(set, ref d, IntPtr.Zero, 0, out need, IntPtr.Zero);
                IntPtr detail = Marshal.AllocHGlobal(need);
                try
                {
                    Marshal.WriteInt32(detail, IntPtr.Size == 8 ? 8 : 6);   // SP_DEVICE_INTERFACE_DETAIL_DATA_W.cbSize
                    if (!SetupDiGetDeviceInterfaceDetail(set, ref d, detail, need, out need, IntPtr.Zero)) continue;
                    string devPath = Marshal.PtrToStringUni(new IntPtr(detail.ToInt64() + 4));
                    IntPtr h = CreateFile(devPath, 0xC0000000, 3, IntPtr.Zero, 3, 0x80, IntPtr.Zero);   // read/write, shared, OPEN_EXISTING, normal (synchronous)
                    if (h == new IntPtr(-1)) continue;
                    bus = h;
                    if (!Io(CHECK_VERSION, U32s(8, 1))) { CloseHandle(h); bus = IntPtr.Zero; continue; }   // VIGEM_CHECK_VERSION {Size, VIGEM_COMMON_VERSION 1}
                    // plug in an Xbox 360 pad (VID 045E / PID 028E) on the first free serial number
                    for (uint sn = 1; sn <= 16; sn++)
                    {
                        var plug = new byte[16]; BitConverter.GetBytes(16u).CopyTo(plug, 0); BitConverter.GetBytes(sn).CopyTo(plug, 4); BitConverter.GetBytes(0u).CopyTo(plug, 8);
                        BitConverter.GetBytes((ushort)0x045E).CopyTo(plug, 12); BitConverter.GetBytes((ushort)0x028E).CopyTo(plug, 14);
                        if (!Io(PLUGIN, plug)) continue;
                        Io(WAIT_READY, U32s(8, sn));   // only drivers 1.17+ know this request; older ones are ready already
                        serial = sn; return "ok";
                    }
                    CloseHandle(h); bus = IntPtr.Zero;
                    return "ViGEmBus has no free gamepad slot (16 virtual pads are already plugged in).";
                }
                finally { Marshal.FreeHGlobal(detail); }
            }
        }
        finally { SetupDiDestroyDeviceInfoList(set); }
        return "The ViGEmBus driver is not installed (or is a version Colander can't talk to).";
    }

    /// XUSB_SUBMIT_REPORT {Size 20, SerialNo, XUSB_REPORT {wButtons, bLeftTrigger, bRightTrigger, sThumbLX, sThumbLY, sThumbRX, sThumbRY}}
    public static bool Report(int buttons, int lt, int rt, int lx, int ly, int rx, int ry)
    {
        if (serial == 0) return false;
        var b = new byte[20];
        BitConverter.GetBytes(20u).CopyTo(b, 0); BitConverter.GetBytes(serial).CopyTo(b, 4);
        BitConverter.GetBytes((ushort)buttons).CopyTo(b, 8); b[10] = (byte)lt; b[11] = (byte)rt;
        BitConverter.GetBytes((short)lx).CopyTo(b, 12); BitConverter.GetBytes((short)ly).CopyTo(b, 14);
        BitConverter.GetBytes((short)rx).CopyTo(b, 16); BitConverter.GetBytes((short)ry).CopyTo(b, 18);
        return Io(XUSB_SUBMIT, b);
    }

    public static void Close()
    {
        if (serial != 0) { Report(0, 0, 0, 0, 0, 0, 0); Io(UNPLUG, U32s(8, serial)); serial = 0; }
        if (bus != IntPtr.Zero) { CloseHandle(bus); bus = IntPtr.Zero; }
    }
}

// Notices the person at the computer: low-level keyboard and mouse hooks see every input, and Windows marks the ones that
// programs send (SendInput) as "injected". Anything not injected is a real key or a real mouse move/click -> Colander stops (or pauses).
public static class ColUser
{
    delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr h; public uint msg; public IntPtr w, l; public uint time; public int x, y; }
    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint min, uint max);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    static HookProc kp, mp;                       // kept alive: the hooks call them
    static volatile int last = 0; static bool started = false; static int lx = int.MinValue, ly = 0;
    public static void Start()
    {
        if (started) return; started = true;
        var t = new System.Threading.Thread(() =>
        {
            kp = (c, w, l) => { if (c >= 0 && (Marshal.ReadInt32(l, 8) & 0x10) == 0) last = Environment.TickCount; return CallNextHookEx(IntPtr.Zero, c, w, l); };   // LLKHF_INJECTED
            mp = (c, w, l) =>
            {
                if (c >= 0 && (Marshal.ReadInt32(l, 12) & 0x01) == 0)        // LLMHF_INJECTED
                {
                    int x = Marshal.ReadInt32(l, 0), y = Marshal.ReadInt32(l, 4);
                    if (w.ToInt32() != 0x0200) last = Environment.TickCount;     // a click or the wheel
                    else { if (lx == int.MinValue) { lx = x; ly = y; } else if (Math.Abs(x - lx) + Math.Abs(y - ly) > 12) { last = Environment.TickCount; lx = x; ly = y; } }   // a real move, not a tremble
                }
                return CallNextHookEx(IntPtr.Zero, c, w, l);
            };
            IntPtr mod = GetModuleHandle(null);
            SetWindowsHookEx(13, kp, mod, 0); SetWindowsHookEx(14, mp, mod, 0);   // WH_KEYBOARD_LL, WH_MOUSE_LL
            MSG m; while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
        });
        t.IsBackground = true; t.Start();
    }
    /// milliseconds since the person last used the keyboard or mouse (-1: not since the watch started)
    public static int Idle() { return last == 0 ? -1 : unchecked(Environment.TickCount - last); }
}
