using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

// Electron is a GUI executable. Its Windows bootstrap reconnects stdout and stderr but drops console stdin.
internal static class ConsoleHost
{
    [DllImport("kernel32.dll")]
    private static extern IntPtr GetStdHandle(int index);
    [DllImport("kernel32.dll")]
    private static extern bool GetConsoleMode(IntPtr handle, out uint mode);
    [DllImport("kernel32.dll")]
    private static extern bool SetConsoleMode(IntPtr handle, uint mode);

    // Keep the command tail exactly as Windows passed it, including empty and quoted arguments.
    private static string ArgumentsAfterExecutable()
    {
        string line = Environment.CommandLine.TrimStart();
        int end = line[0] == '"' ? line.IndexOf('"', 1) + 1 : line.IndexOfAny(new[] { ' ', '\t' });
        return end < 0 ? "" : line.Substring(end);
    }

    private static int Main(string[] args)
    {
        string directory = AppDomain.CurrentDomain.BaseDirectory;
#if VERA_TEST
        const string executable = "vera-test.exe";
#else
        const string executable = "vera.exe";
#endif
        IntPtr input = GetStdHandle(-10), output = GetStdHandle(-11);
        uint inputMode = 0, outputMode = 0;
        bool interactive = (args.Length == 0 || args[0] == "chat") &&
            GetConsoleMode(input, out inputMode) && GetConsoleMode(output, out outputMode);
        var command = new ProcessStartInfo(Path.Combine(directory, executable)) {
            UseShellExecute = false,
            Arguments = "\"" + Path.Combine(directory, @"resources\app.asar\cli\index.js") + "\"" + ArgumentsAfterExecutable()
        };
        command.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
        command.EnvironmentVariables["VERA_CLI_CONSOLE_INPUT"] = interactive ? "1" : "0";
        Console.CancelKeyPress += (sender, e) => { e.Cancel = true; };
        try
        {
            using (Process child = Process.Start(command))
            {
                child.WaitForExit();
                return child.ExitCode;
            }
        }
        catch (Win32Exception error)
        {
            Console.Error.WriteLine("VERA: " + error.Message);
            return 1;
        }
        finally
        {
            if (interactive)
            {
                SetConsoleMode(input, inputMode);
                SetConsoleMode(output, outputMode);
            }
        }
    }
}
