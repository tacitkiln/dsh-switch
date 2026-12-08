using System;
using System.IO;
using System.Threading;
class MockHost {
    [STAThread] static void Main() {
        string file=Environment.GetEnvironmentVariable("DSHS_LAUNCH_RECORD");
        if(file!=null) File.WriteAllLines(file,new string[] {
            Environment.GetEnvironmentVariable("ELECTRON_RUN_AS_NODE") ?? "absent",
            Environment.GetEnvironmentVariable("DSH_SWITCH_TX_TOKEN") ?? "absent",
            Environment.GetEnvironmentVariable("DSH_HOME") ?? "absent"
        });
        if(Environment.GetEnvironmentVariable("DSHS_WAIT")=="1") Thread.Sleep(120000);
    }
}
