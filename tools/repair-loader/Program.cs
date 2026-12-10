// repair-loader <gameDir> <loaderFilesDir>: Patcher.Repair, refused while IGTAP runs. Exit 0 = installed.
using System.Diagnostics;
using Recharge.Patcher;

if (args.Length != 2) { Console.Error.WriteLine("usage: repair-loader <gameDir> <loaderFilesDir>"); return 2; }
string game = Path.GetFullPath(args[0]), files = Path.GetFullPath(args[1]);
bool Running(string dir) => Process.GetProcessesByName("IGTAPfullGame").Length > 0;
try
{
    var status = Patcher.Repair(game, files, Running);
    Console.WriteLine($"repair: {status.State} ({status.Detail})");
    var check = Patcher.Inspect(game, files);
    Console.WriteLine($"status: {check.State} ({check.Detail})");
    return check.State == LoaderState.Installed ? 0 : 1;
}
catch (PatcherException e) { Console.Error.WriteLine("repair refused: " + e.Message); return 1; }
