using System;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

class Registration {
    [DllImport("advapi32", CharSet=CharSet.Unicode)] static extern int RegLoadAppKey(string file,out SafeRegistryHandle key,int access,int options,int reserved);
    static int Main(string[] args) {
        Console.OutputEncoding = new System.Text.UTF8Encoding(false);
        SafeRegistryHandle handle;
        bool selectLanguage=args.Length==2;
        if (RegLoadAppKey(args[0],out handle,selectLanguage?0xf003f:0x20019,0,0)!=0) return 1;
        using (var root=RegistryKey.FromHandle(handle,RegistryView.Registry64))
        using (var apps=root.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall",selectLanguage)) {
            if (apps==null || apps.SubKeyCount!=1) return 2;
            using (var app=apps.OpenSubKey(apps.GetSubKeyNames()[0],selectLanguage)) {
                if(selectLanguage) app.SetValue("Language",int.Parse(args[1]),RegistryValueKind.DWord);
                Console.WriteLine(app.GetValue("DisplayName"));
                Console.WriteLine(app.GetValue("InstallLocation"));
                Console.WriteLine(app.GetValue("QuietUninstallString"));
            }
        }
        return 0;
    }
}
