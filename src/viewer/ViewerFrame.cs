using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static partial class MarkdownViewer {
    static volatile string edgeStartupTitle;
    static volatile bool edgePageRequested;
    static long browserWindow;
    static long BrowserWindowId { get { return Interlocked.Read(ref browserWindow); } }

    // The shortcut process receives foreground permission from Explorer.
    // Let that process restore the existing viewer after it hands off a file.
    static void ActivateForwardedWindow(long handle) {
        if (handle == 0) return;
        var window = new IntPtr(handle);
        var title = new StringBuilder(256);
        GetWindowText(window, title, title.Capacity);
        if (!title.ToString().StartsWith("MD/TXT EasyViewer", StringComparison.Ordinal)) return;
        if (IsIconic(window)) ShowWindow(window, 9);
        SetForegroundWindow(window);
    }

    delegate bool EnumWindowCallback(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowCallback callback, IntPtr data);
    [DllImport("user32.dll", EntryPoint="GetWindowThreadProcessId")]
    static extern uint WindowProcessId(IntPtr hwnd, out uint pid);

    // Identify this viewer even when Edge opens several app windows in one browser process.
    // Only observe the HWND. Edge owns its parent, styles, focus and compositor throughout.
    static IntPtr FindLaunchedWindow(string title, out uint pid) {
        IntPtr match = IntPtr.Zero;
        uint owner = 0;
        var text = new StringBuilder(256);
        EnumWindows((window, unused) => {
            GetWindowText(window, text, text.Capacity);
            if (!text.ToString().StartsWith(title, StringComparison.Ordinal)) return true;
            WindowProcessId(window, out owner);
            match = window;
            return false;
        }, IntPtr.Zero);
        pid = owner;
        return match;
    }

    static void RunViewerWindow(string edge, string url, Thread listener) {
        string title = "MD/TXT EasyViewer [" + Guid.NewGuid().ToString("N") + "]";
        edgeStartupTitle = title;
        var options = new ProcessStartInfo(edge, "--no-first-run --user-data-dir=\"" +
            PrepareViewerProfile() + "\" --app=" + url) { UseShellExecute = false };
        var startup = Stopwatch.StartNew();
        Process launch = Process.Start(options);
        try {
            bool retried = false;
            while (listener.IsAlive) {
                uint pid;
                IntPtr window = FindLaunchedWindow(title, out pid);
                if (window != IntPtr.Zero && pid != 0) {
                    Interlocked.Exchange(ref browserWindow, window.ToInt64());
                    edgeStartupTitle = null;
                    ViewerCaption.Track(window, pid);
                    return;
                }
                if (!retried && !edgePageRequested && startup.ElapsedMilliseconds >= 250 &&
                    launch.HasExited && launch.ExitCode == 21) {
                    // Chromium's profile-in-use exit can occur during a rapid reopen.
                    retried = true;
                    launch.Dispose();
                    launch = Process.Start(options);
                }
                // A cold browser can take longer. Keep its launch title until the
                // matching window is found or the server's heartbeat expires.
                Thread.Sleep(startup.ElapsedMilliseconds < 8000 ? 100 : 500);
            }
        } finally {
            Interlocked.Exchange(ref browserWindow, 0);
            edgeStartupTitle = null;
            launch.Dispose();
        }
    }
}
