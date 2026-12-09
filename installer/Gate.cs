// Embedded in the uninstaller. Win11 supplies the .NET Framework runtime.
// The NSIS process receives an open delete-on-close handle to the engine's real
// write lock. No installed executable is needed to release it after deletion.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Xml;
using System.Runtime.Serialization.Json;

internal static class Gate {
    const int Failed = 20, Busy = 21, TimedOut = 22;
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);
    static string Env(string name) { return Environment.GetEnvironmentVariable(name); }
    static string Install { get { return Env("DSHS_UNINSTALL_DIR"); } }
    static string StateRoot {
        get {
            string local = Env("LOCALAPPDATA");
            if (!Path.IsPathRooted(local)) throw new IOException();
            if (!local.StartsWith(@"\\", StringComparison.Ordinal)) return Path.Combine(local, "DSH Switch");
            byte[] hash = SHA256.Create().ComputeHash(Utf8.GetBytes(Env("USERNAME") ?? Env("USERPROFILE")));
            string programData = Env("ProgramData");
            if (!Path.IsPathRooted(programData) || programData.StartsWith(@"\\")) throw new IOException();
            return Path.Combine(programData, "DSH Switch", BitConverter.ToString(hash, 0, 6).Replace("-", "").ToLowerInvariant());
        }
    }
    static readonly string[] Languages = {"en","zh-CN","fr","ru","es"};
    static readonly string[] Classes = {"CLEAN_OFFICIAL","NEEDS_RESTORE","UNRECOVERABLE"};
    static bool Unrecoverable(string value) { return value.StartsWith("UNRECOVERABLE", StringComparison.Ordinal); }
    static string Quote(string value) {
        if (String.IsNullOrEmpty(value) || value.Contains("\"") || value.EndsWith("\\")) throw new ArgumentException();
        return "\"" + value + "\"";
    }
    static bool Missing() {
        return !File.Exists(Path.Combine(Install,"DSH Switch.exe")) ||
            !File.Exists(Path.Combine(Install,@"resources\engine\cli.cjs")) ||
            !File.Exists(Path.Combine(Install,@"resources\engine\win-helper.exe"));
    }
    static Dictionary<string,object> Result(string action, string extra) {
        string cli = Path.Combine(Install,@"resources\engine\cli.cjs");
        var start = new ProcessStartInfo(Path.Combine(Install,"DSH Switch.exe"),
            Quote(cli) + " " + action + " --json-events --state-root " + Quote(StateRoot) + " " + extra);
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        start.RedirectStandardOutput = true;
        start.RedirectStandardError = true;
        start.StandardOutputEncoding = Utf8;
        start.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
        using (var p = Process.Start(start)) {
            p.BeginErrorReadLine();
            var text = new StringBuilder();
            var buf = new char[8192];
            int n;
            while ((n = p.StandardOutput.Read(buf,0,buf.Length)) > 0) {
                if (text.Length + n > 1024 * 1024) throw new InvalidDataException();
                text.Append(buf,0,n);
            }
            p.WaitForExit();
            var lines = text.ToString().Split('\n');
            if (lines.Length < 2 || lines.Last() != "") throw new InvalidDataException();
            Dictionary<string,object> result = null;
            foreach (var raw in lines.Take(lines.Length-1)) {
                using (var reader = JsonReaderWriterFactory.CreateJsonReader(Utf8.GetBytes(raw), XmlDictionaryReaderQuotas.Max))
                    while (reader.Read()) {}
                var row = Json.Deserialize<Dictionary<string,object>>(raw);
                string type = (string)row["type"];
                if (result != null) throw new InvalidDataException();
                if (type == "result") result = row;
                else if (type == "progress" && row["stage"] is string) continue;
                else if (type == "warn" && row["code"] is string) continue;
                else throw new InvalidDataException();
            }
            if (result == null || !Object.Equals(result["requestedAction"], action) ||
                !(result["ok"] is bool) || !(result["launched"] is bool) || !(result["rolledBack"] is bool) ||
                !result.ContainsKey("finalState") || !result.ContainsKey("code") || !result.ContainsKey("data") ||
                !(result["params"] is Dictionary<string,object>) || p.ExitCode != ((bool)result["ok"] ? 0 : 1))
                throw new InvalidDataException();
            return result;
        }
    }
    static string Check() {
        if (Missing()) return "UNRECOVERABLE_BINARY_MISSING";
        try {
            var row = Result("uninstall-check", "--read-only");
            var data = (Dictionary<string,object>)row["data"];
            string status = (string)data["classification"], binding = (string)data["binding"];
            if ((bool)row["ok"] && Classes.Contains(status) && Regex.IsMatch(binding, @"\A[a-f0-9]{64}\z"))
                return status + ":" + binding;
        } catch (Exception) {}
        return "UNRECOVERABLE_CHECK_FAILED";
    }
    static void SafePath(string file) {
        for (string dir = Path.GetFullPath(file); dir != null; dir = Path.GetDirectoryName(dir)) {
            try {
                if ((File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0) throw new IOException("Linked recovery path");
            } catch (FileNotFoundException) {} catch (DirectoryNotFoundException) {}
        }
    }
    static void Save(string file, byte[] contents) {
        SafePath(file);
        string temp = file + "." + Guid.NewGuid().ToString("N");
        try {
            using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                stream.Write(contents,0,contents.Length);
                stream.Flush(true);
            }
            if (File.Exists(file)) File.Replace(temp,file,null);
            else File.Move(temp,file);
        } finally { File.Delete(temp); }
    }
    // An install-tree junction must never redirect extraction or removal into
    // a host installation. Inspect attributes before descending each directory.
    static void CheckInstallTree(string path) {
        SafePath(path);
        if (!Directory.Exists(path)) return;
        foreach (string item in Directory.EnumerateFileSystemEntries(path)) {
            FileAttributes attr = File.GetAttributes(item);
            if ((attr & FileAttributes.ReparsePoint) != 0) throw new IOException("Linked installation path");
            if ((attr & FileAttributes.Directory) != 0) CheckInstallTree(item);
        }
    }
    static string PlainPath(string file) {
        if (file.StartsWith(@"\\?\UNC\",StringComparison.OrdinalIgnoreCase)) file = @"\\" + file.Substring(8);
        else if (file.StartsWith(@"\\?\",StringComparison.Ordinal)) file = file.Substring(4);
        return Path.GetFullPath(file);
    }
    static int Preserve(string state, string classification, string current) {
        // Without a working engine, a matching process with an unreadable
        // executable path still blocks removal.
        string config = Path.Combine(StateRoot,"config.json"), exe = null;
        if (File.Exists(config)) {
            var obj = Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(config,Utf8));
            if (obj.ContainsKey("exe")) exe = (string)obj["exe"];
        }
        string target = exe == null ? "DeepSeek Harness" : Path.GetFileNameWithoutExtension(exe);
        if (String.IsNullOrWhiteSpace(target)) return Busy;
        foreach (var process in Process.GetProcessesByName(target)) using (process) {
            try {
                if (exe == null || String.Equals(PlainPath(exe),PlainPath(process.MainModule.FileName),
                    StringComparison.OrdinalIgnoreCase)) return Busy;
            } catch (InvalidOperationException) { if (!process.HasExited) return Busy; }
            catch (Win32Exception) { return Busy; }
            catch (Exception) { return Busy; }
        }
        // Record the live on-disk layout even when the installed CLI cannot
        // run. Presence is recovery evidence, never an Official commit.
        string host = exe ?? Path.Combine(Env("LOCALAPPDATA"),@"Programs\DeepSeek Harness\DeepSeek Harness.exe");
        if (!Path.IsPathRooted(host)) return Failed;
        string resources = Path.Combine(Path.GetDirectoryName(host),"resources");
        var layout = new {
            configured = exe != null, executablePresent = File.Exists(host),
            archivePresent = File.Exists(Path.Combine(resources,"app.asar")),
            parkedArchivePresent = File.Exists(Path.Combine(resources,"app.asar.dshswitch-off")),
            appDirectoryPresent = Directory.Exists(Path.Combine(resources,"app")),
            updatePaused = File.Exists(Path.Combine(resources,"app-update.yml.dshswitch-off"))
        };
        string lang = Env("DSHS_LANGUAGE");
        if (!Languages.Contains(lang)) throw new InvalidDataException();
        foreach (string language in Languages) {
            string name = "RECOVERY." + language + ".txt";
            Save(Path.Combine(state,name), File.ReadAllBytes(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,name)));
        }
        Save(Path.Combine(state,"uninstall-incomplete.json"),Utf8.GetBytes(Json.Serialize(new {
            classification = classification.Split(':')[0], recheck = current.Split(':')[0], layout = layout,
            language = lang, guide = "RECOVERY." + lang + ".txt",
            at = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture)
        })));
        return 0;
    }
    static int Commit() {
        int ownerPid = Int32.Parse(Env("DSHS_OWNER_PID"),CultureInfo.InvariantCulture);
        string state = Path.Combine(StateRoot,"state");
        SafePath(state);
        Directory.CreateDirectory(state);
        string file = Path.Combine(state,"lock");
        FileStream lease;
        try {
            lease = new FileStream(file,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.Read | FileShare.Delete,
                4096, FileOptions.DeleteOnClose);
        } catch (IOException) { return Busy; }
        using (lease) using (var owner = Process.GetProcessById(ownerPid)) {
            string token = Guid.NewGuid().ToString();
            byte[] record = Utf8.GetBytes(Json.Serialize(new {pid=ownerPid, ownerId=token,
                action="nsis-uninstall", startedAt=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}));
            lease.Write(record,0,record.Length);
            lease.Flush(true);
            Environment.SetEnvironmentVariable("DSH_SWITCH_TX_TOKEN",token);
            Environment.SetEnvironmentVariable("DSH_SWITCH_TX_PARENT_PID",ownerPid.ToString(CultureInfo.InvariantCulture));
            string initial = Env("DSHS_INITIAL"), current = Check();
            string[] first = initial.Split(':'), last = current.Split(':');
            if (first.Length == 2 && last.Length == 2 && first[1] != last[1]) return Failed;
            if (Unrecoverable(initial)) {
                if (Env("DSHS_ESCAPE") != "1") return Failed;
                int preserved = Preserve(state,initial,current);
                if (preserved != 0) return preserved;
            } else {
                if (Unrecoverable(current) || last.Length != 2) return Failed;
                var row = Result("uninstall","--internal --expected-install " + last[1] +
                    (Env("DSHS_CACHE") == "1" ? " --prune-cache" : ""));
                if (!(bool)row["ok"]) return Object.Equals(row["code"],"DSH_NOT_STOPPED") ? Busy : Failed;
                if (!Object.Equals(row["finalState"],"OFFICIAL")) return Failed;
            }
            IntPtr handle;
            if (!DuplicateHandle(GetCurrentProcess(), lease.SafeFileHandle.DangerousGetHandle(), owner.Handle,
                out handle,0,false,2)) throw new Win32Exception();
            Console.Write(handle.ToInt64().ToString(CultureInfo.InvariantCulture));
            return 0;
        }
    }
    // The worker waits for one byte before starting. Assign it to a kill-on-close
    // job first so even a stuck restore or its descendants cannot outlive timeout.
    static int Supervise(string mode) {
        var timer = Stopwatch.StartNew();
        IntPtr job = CreateJobObject(IntPtr.Zero,null);
        if (job == IntPtr.Zero) throw new Win32Exception();
        try {
            var limits = new ExtendedLimits();
            limits.basic.flags = 0x2000;
            if (!SetInformationJobObject(job,9,ref limits,Marshal.SizeOf(limits))) throw new Win32Exception();
            var start = new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName,"worker " + mode);
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            start.RedirectStandardInput = true;
            using (var worker = Process.Start(start)) {
                if (!AssignProcessToJobObject(job, worker.Handle)) {
                    worker.Kill(); if (!worker.WaitForExit(15000)) return TimedOut;
                    throw new Win32Exception();
                }
                worker.StandardInput.WriteLine("go"); worker.StandardInput.Close();
                using (var owner = Process.GetProcessById(Int32.Parse(Env("DSHS_OWNER_PID")))) {
                    while (!worker.WaitForExit((int)Math.Max(0,Math.Min(200,60000-timer.ElapsedMilliseconds)))) {
                        if (timer.ElapsedMilliseconds < 60000 && !owner.HasExited) continue;
                        if (!TerminateJobObject(job,TimedOut)) throw new Win32Exception();
                        WaitForEmptyJob(job,15000);
                        return TimedOut;
                    }
                }
                // Invalid or excessive output may have left a child running.
                if (!TerminateJobObject(job,Failed)) throw new Win32Exception();
                if (!WaitForEmptyJob(job,15000)) return TimedOut;
                return worker.ExitCode;
            }
        } finally { CloseHandle(job); }
    }
    static bool WaitForEmptyJob(IntPtr job, int timeout) {
        var timer = Stopwatch.StartNew();
        Accounting data;
        do {
            if (!QueryInformationJobObject(job,1,out data,Marshal.SizeOf(typeof(Accounting)),IntPtr.Zero)) throw new Win32Exception();
            if (data.active != 0) System.Threading.Thread.Sleep(10);
        } while (data.active != 0 && timer.ElapsedMilliseconds < timeout);
        return data.active == 0;
    }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool GetDiskFreeSpaceExW(string dir, out ulong available, out ulong total, out ulong free);
    static int Preflight(string dir, string archive) {
        long size = new FileInfo(archive).Length;
        ulong available, total, free;
        while (dir != null && !Directory.Exists(dir)) dir = Path.GetDirectoryName(dir);
        if (size <= 0 || dir == null || !GetDiskFreeSpaceExW(dir, out available, out total, out free)) return Failed;
        return available >= (ulong)Math.Max(512L * 1024 * 1024, checked(size * 2)) ? 0 : Failed;
    }
    static int Main(string[] args) {
        try {
            if (args.Length == 3 && args[0] == "preflight-install") return Preflight(args[1],args[2]);
            if (args.Length == 2 && args[0] == "install-tree") { CheckInstallTree(args[1]); return 0; }
            if (args.Length == 1) return Supervise(args[0]);
            if (args.Length != 2 || args[0] != "worker" || Console.ReadLine() != "go") return Failed;
            if (args[1] == "check") { Console.Write(Check()); return 0; }
            if (args[1] == "commit") return Commit();
        } catch (Exception error) { Debug.WriteLine(error); }
        return Failed;
    }
    [StructLayout(LayoutKind.Sequential)] struct BasicLimits {
        public long perProcess, perJob; public uint flags; public UIntPtr minSet,maxSet;
        public uint maxProcesses; public UIntPtr affinity; public uint priority,scheduling;
    }
    [StructLayout(LayoutKind.Sequential)] struct ExtendedLimits {
        public BasicLimits basic; public ulong io1,io2,io3,io4,io5,io6;
        public UIntPtr processMemory,jobMemory,peakProcess,peakJob;
    }
    [StructLayout(LayoutKind.Sequential)] struct Accounting {
        public long user,kernel,periodUser,periodKernel; public uint faults,total,active,terminated;
    }
    [DllImport("kernel32")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32", SetLastError=true)] static extern bool DuplicateHandle(IntPtr from, IntPtr source, IntPtr to, out IntPtr copy, uint access, bool inherit,uint flags);
    [DllImport("kernel32", SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attributes,string name);
    [DllImport("kernel32", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int type,ref ExtendedLimits limits,int size);
    [DllImport("kernel32", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
    [DllImport("kernel32", SetLastError=true)] static extern bool TerminateJobObject(IntPtr job,uint code);
    [DllImport("kernel32", SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int type,out Accounting data,int size,IntPtr written);
    [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
}
