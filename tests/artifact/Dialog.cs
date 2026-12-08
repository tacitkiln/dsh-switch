using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

class Dialog {
    delegate bool Visit(IntPtr window, IntPtr data);
    [DllImport("user32")] static extern bool EnumWindows(Visit visit, IntPtr data);
    [DllImport("user32")] static extern bool EnumChildWindows(IntPtr parent,Visit visit,IntPtr data);
    [DllImport("user32")] static extern int GetWindowThreadProcessId(IntPtr window,out int pid);
    [DllImport("user32", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr window,int msg,IntPtr w,StringBuilder text);
    [DllImport("user32")] static extern bool PostMessage(IntPtr window,int msg,IntPtr w,IntPtr l);
    [DllImport("user32")] static extern IntPtr GetDlgItem(IntPtr window,int id);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32")] static extern bool IsWindowEnabled(IntPtr window);
    static int Main(string[] args) {
        int pid = int.Parse(args[0]);
        var deadline=Stopwatch.StartNew();
        while(deadline.ElapsedMilliseconds<20000) {
            bool found=false;
            EnumWindows(delegate(IntPtr top,IntPtr unused) {
                int owner; GetWindowThreadProcessId(top,out owner);
                if(owner!=pid || !IsWindowVisible(top)) return true;
                EnumChildWindows(top,delegate(IntPtr item,IntPtr arg) {
                    var text=new StringBuilder(1024);
                    SendMessage(item,13,(IntPtr)1024,text);
                    if(args[1]=="inspect") { if(IsWindowVisible(item)) Console.WriteLine(text); return true; }
                    if(text.ToString().Replace("&","")!=args[2].Replace("&","") || !IsWindowVisible(item)) return true;
                    IntPtr next=GetDlgItem(top,1);
                    switch(args[1]) {
                      case "ready": found=IsWindowEnabled(next); break;
                      case "blocked": found=!IsWindowEnabled(next); break;
                      case "accept": found=IsWindowEnabled(next) && PostMessage(next,245,IntPtr.Zero,IntPtr.Zero); break;
                      case "cancel": found=PostMessage(GetDlgItem(top,2),245,IntPtr.Zero,IntPtr.Zero); break;
                      case "toggle": found=PostMessage(item,245,IntPtr.Zero,IntPtr.Zero); break;
                    }
                    return !found;
                },IntPtr.Zero);
                return !found;
            },IntPtr.Zero);
            if(args[1]=="inspect") return 0;
            if(found) return 0;
            try { if(Process.GetProcessById(pid).HasExited) break; } catch(ArgumentException) {break;}
            Thread.Sleep(50);
        }
        Console.Error.WriteLine("Dialog control not found: "+args[1]+" "+args[2]);
        return 1;
    }
}
