using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

internal static class WinHelper {
    const string Kernel = "kernel32.dll";
    const int Limit = 32768;
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Entry {
        public uint size, usage, pid;
        public UIntPtr heap;
        public uint module, threads, parent;
        public int priority;
        public uint flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string name;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Info {
        public uint attributes;
        public System.Runtime.InteropServices.ComTypes.FILETIME creation, access, write;
        public uint serial, sizeHigh, sizeLow, links, indexHigh, indexLow;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Id { public ulong volume, low, high; }

    [DllImport(Kernel, CharSet = CharSet.Unicode, SetLastError = true)]
    static extern SafeFileHandle CreateFileW(string path, uint access, uint share, IntPtr security,
        uint disposition, uint flags, IntPtr template);
    [DllImport(Kernel, SetLastError = true)]
    static extern bool GetFileInformationByHandle(SafeFileHandle file, out Info info);
    [DllImport(Kernel, SetLastError = true)]
    static extern bool GetFileInformationByHandleEx(SafeFileHandle file, int kind, out Id id, int size);
    [DllImport(Kernel, CharSet = CharSet.Unicode, SetLastError = true)]
    static extern uint GetFinalPathNameByHandleW(SafeFileHandle file, StringBuilder buffer, int length, uint flags);
    [DllImport(Kernel, CharSet = CharSet.Unicode, SetLastError = true)]
    static extern uint GetShortPathNameW(string path, StringBuilder buffer, int length);
    [DllImport(Kernel, SetLastError = true)]
    static extern SafeFileHandle CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport(Kernel, CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool Process32FirstW(SafeFileHandle snapshot, ref Entry entry);
    [DllImport(Kernel, CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool Process32NextW(SafeFileHandle snapshot, ref Entry entry);
    [DllImport(Kernel, SetLastError = true)]
    static extern SafeFileHandle OpenProcess(uint access, bool inherit, uint pid);
    [DllImport(Kernel, CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool QueryFullProcessImageNameW(SafeFileHandle process, uint flags, StringBuilder value, ref int size);
    [DllImport(Kernel, CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool MoveFileExW(string source, string destination, uint flags);

    static readonly StringComparison IgnoreCase = StringComparison.OrdinalIgnoreCase;
    static string Strip(string path) {
        if (path.StartsWith(@"\\?\UNC\", IgnoreCase)) return @"\\" + path.Substring(8);
        return path.StartsWith(@"\\?\", IgnoreCase) ? path.Substring(4) : path;
    }
    static string Absolute(string path) {
        if (String.IsNullOrWhiteSpace(path)) throw new IOException();
        string plain = Strip(path.Replace('/', '\\'));
        if (plain.StartsWith(@"\\.\", IgnoreCase) || plain.StartsWith(@"\\?\", IgnoreCase) ||
            !Regex.IsMatch(plain, @"^(?:[A-Za-z]:\\|\\\\[^\\:]+\\[^\\:]+(?:\\|$))"))
            throw new IOException();
        return Path.GetFullPath(plain);
    }
    static SafeFileHandle Open(string path) {
        return CreateFileW(path, 0, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero);
    }
    static string Final(SafeFileHandle file, uint flags) {
        var buf = new StringBuilder(Limit);
        uint len = GetFinalPathNameByHandleW(file, buf, buf.Capacity, flags);
        return len > 0 && len < buf.Capacity ? buf.ToString() : null;
    }
    sealed class Identity {
        public string dos, volume;
        public Info info;
        public Id id;
        public bool extended;
        public Identity(SafeFileHandle file) {
            if (!GetFileInformationByHandle(file, out info) || (info.attributes & 16) != 0) throw new IOException();
            string path = Final(file, 0);
            if (path != null) dos = Strip(path);
            Match prefix = Regex.Match(Final(file, 1) ?? "", @"^\\\\\?\\Volume\{[0-9a-fA-F-]{36}\}\\", RegexOptions.IgnoreCase);
            volume = prefix.Success ? prefix.Value : null;
            try { extended = GetFileInformationByHandleEx(file, 18, out id, Marshal.SizeOf(typeof(Id))); }
            catch (EntryPointNotFoundException) { extended = false; }
        }
        public char Compare(Identity other) {
            if (volume == null || other.volume == null) return 'U';
            if (extended && other.extended) {
                if ((id.low | id.high) == 0 || (other.id.low | other.id.high) == 0) return 'U';
                return volume.Equals(other.volume, IgnoreCase) && id.low == other.id.low && id.high == other.id.high ? 'M' : 'O';
            }
            if ((info.indexHigh | info.indexLow) == 0 || (other.info.indexHigh | other.info.indexLow) == 0) return 'U';
            return volume.Equals(other.volume, IgnoreCase) && info.indexHigh == other.info.indexHigh &&
                info.indexLow == other.info.indexLow ? 'M' : 'O';
        }
    }
    static string ImagePath(uint pid) {
        using (var process = OpenProcess(0x1000, false, pid)) {
            if (process.IsInvalid) return null;
            for (int capacity = 512; capacity <= Limit; capacity *= 2) {
                int size = capacity;
                var buf = new StringBuilder(capacity);
                if (QueryFullProcessImageNameW(process, 0, buf, ref size))
                    return size > 0 && size < capacity ? Strip(buf.ToString()) : null;
                if (Marshal.GetLastWin32Error() != 122) break;
            }
            return null;
        }
    }
    static char Classify(uint pid, string target, Identity identity) {
        string proc = ImagePath(pid);
        if (String.IsNullOrEmpty(proc)) return 'U';
        if (identity != null) {
            using (var file = Open(proc)) {
                if (!file.IsInvalid) {
                    var candidate = new Identity(file);
                    return identity.Compare(candidate);
                }
            }
        }
        return String.Equals(proc, target, IgnoreCase) ? 'M' : 'U';
    }
    static int Query() {
        var clock = Stopwatch.StartNew();
        string target = Absolute(Environment.GetEnvironmentVariable("DSHS_QUERY_EXE"));
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { Path.GetFileName(target) };
        var output = new StringBuilder("V1\n");
        int count = 0;
        using (var file = Open(target)) {
            int error = Marshal.GetLastWin32Error();
            Identity identity = null;
            bool targetMissing = file.IsInvalid && (error == 2 || error == 3);
            if (!file.IsInvalid) {
                identity = new Identity(file);
                if (identity.dos == null) return 2;
                target = identity.dos;
                names.Add(Path.GetFileName(target));
                var buf = new StringBuilder(Limit);
                uint len = GetShortPathNameW(target, buf, buf.Capacity);
                if (len > 0 && len < buf.Capacity) names.Add(Path.GetFileName(Strip(buf.ToString())));
            }
            using (var snapshot = CreateToolhelp32Snapshot(2, 0)) {
                if (snapshot.IsInvalid) return 2;
                var entry = new Entry { size = (uint)Marshal.SizeOf(typeof(Entry)) };
                bool more = Process32FirstW(snapshot, ref entry);
                while (more) {
                    if (clock.ElapsedMilliseconds >= 8000 || entry.name == null) return 2;
                    char kind;
                    if (entry.name.Length >= 259) kind = 'U';
                    else if (names.Contains(entry.name)) kind = Classify(entry.pid, target, identity);
                    else kind = '\0';
                    if (kind != '\0') {
                        output.Append(kind).Append('\t').Append(entry.pid).Append('\n');
                        count++;
                    }
                    more = Process32NextW(snapshot, ref entry);
                }
                if (Marshal.GetLastWin32Error() != 18) return 2;
            }
            if (file.IsInvalid && !targetMissing && count == 0) return 2;
        }
        if (clock.ElapsedMilliseconds >= 8000) return 2;
        Console.Write(output.Append("END\t").Append(count).Append('\n').ToString());
        return 0;
    }
    static string DirectoryPath(string path) {
        using (var file = Open(path)) {
            Info info;
            if (file.IsInvalid || !GetFileInformationByHandle(file, out info) || (info.attributes & 16) == 0)
                throw new IOException();
            string resolved = Final(file, 0);
            if (resolved == null) throw new IOException();
            return resolved.TrimEnd('\\');
        }
    }
    static int Move() {
        string src = Absolute(Environment.GetEnvironmentVariable("DSHS_MOVE_SRC"));
        string dst = Absolute(Environment.GetEnvironmentVariable("DSHS_MOVE_DST"));
        string root = Environment.GetEnvironmentVariable("DSH_SWITCH_TEST_ROOT");
        if (!String.IsNullOrEmpty(root)) {
            try {
                string prefix = DirectoryPath(Absolute(root)) + "\\";
                if (!DirectoryPath(Path.GetDirectoryName(src)).StartsWith(prefix, IgnoreCase) ||
                    !DirectoryPath(Path.GetDirectoryName(dst)).StartsWith(prefix, IgnoreCase)) throw new IOException();
            } catch { Console.Write("ERR\t5\n"); return 4; }
        }
        if (MoveFileExW(src, dst, 0)) { Console.Write("OK\n"); return 0; }
        int error = Marshal.GetLastWin32Error();
        Console.Write("ERR\t" + error + "\n");
        return 1;
    }
    static void Discover(RegistryHive hive, RegistryView view, List<object> rows) {
        using (var registry = RegistryKey.OpenBaseKey(hive, view))
        using (var uninstall = registry.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall")) {
            if (uninstall == null) return;
            foreach (string name in uninstall.GetSubKeyNames()) {
                using (var key = uninstall.OpenSubKey(name)) {
                    if (key != null && (key.GetValue("DisplayName") as string) == "DeepSeek Harness")
                        rows.Add(new { InstallLocation = key.GetValue("InstallLocation") as string ?? "",
                            DisplayIcon = key.GetValue("DisplayIcon") as string ?? "" });
                }
            }
        }
    }
    static int Main(string[] args) {
        try {
            Console.OutputEncoding = new UTF8Encoding(false);
            if (args.Length != 1) return 2;
            switch (args[0]) {
                case "query-process":
                    // Interrupt a blocked filesystem or process API as well as a slow enumeration.
                    using (var budget = new System.Threading.Timer(delegate { Environment.Exit(2); }, null, 8000,
                        System.Threading.Timeout.Infinite)) return Query();
                case "move-exclusive": return Move();
                case "discover-dsh":
                    var rows = new List<object>();
                    Discover(RegistryHive.CurrentUser, RegistryView.Default, rows);
                    Discover(RegistryHive.LocalMachine, RegistryView.Registry64, rows);
                    Discover(RegistryHive.LocalMachine, RegistryView.Registry32, rows);
                    Console.Write(new JavaScriptSerializer().Serialize(rows) + "\n");
                    return 0;
                default: return 2;
            }
        } catch { return 2; }
    }
}
