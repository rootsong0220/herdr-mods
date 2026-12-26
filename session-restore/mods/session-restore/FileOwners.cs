using System;
using System.Runtime.InteropServices;

public static class FileOwners {
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo {
        public int pid;
        public System.Runtime.InteropServices.ComTypes.FILETIME start;
    }
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct Application {
        public ProcessInfo process;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=256)] public string name;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=64)] public string service;
        public uint type, status, session;
        public int restartable;
    }
    [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)]
    static extern int RmStartSession(out uint handle, int flags, [Out] System.Text.StringBuilder key);
    [DllImport("rstrtmgr.dll")]
    static extern int RmEndSession(uint handle);
    [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)]
    static extern int RmRegisterResources(uint handle, uint count, string[] paths, int n, IntPtr apps, int m, IntPtr services);
    [DllImport("rstrtmgr.dll")]
    static extern int RmGetList(uint handle, out uint needed, ref uint count, [In, Out] Application[] apps, ref uint reasons);
    public static int[] Get(string path) {
        uint handle, needed, count = 16, reasons = 0;
        if (RmStartSession(out handle, 0, new System.Text.StringBuilder(33)) != 0) return new int[0];
        try {
            if (RmRegisterResources(handle, 1, new [] {path}, 0, IntPtr.Zero, 0, IntPtr.Zero) != 0) return new int[0];
            Application[] apps = new Application[count];
            if (RmGetList(handle, out needed, ref count, apps, ref reasons) != 0) return new int[0];
            int[] result = new int[count];
            for (int i=0; i<count; i++) result[i] = apps[i].process.pid;
            return result;
        } finally { RmEndSession(handle); }
    }
}
