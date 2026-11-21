using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

static partial class MarkdownViewer {
    // A paint-only child anchored in the browser client area. The browser receives all pointer input,
    // including caption drags, double clicks, the system menu and snap layouts.
    sealed class ViewerCaption : Form {
        const int ExtendedFrameBounds = 9;
        const uint SwpNoActivate = 0x10;
        const int LocationChange = 0x800B;
        const int Layered = 0x80000, Transparent = 0x20, NoActivate = 0x08000000;
        [StructLayout(LayoutKind.Sequential)]
        struct Rect { public int Left, Top, Right, Bottom; }
        delegate void LocationHandler(IntPtr hook, uint kind, IntPtr window, int obj, int child, uint thread, uint time);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out Rect value, int size);
        [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
        [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
        [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
        [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr window, uint color, byte alpha, uint flags);
        [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint first, uint last, IntPtr module, LocationHandler handler, uint pid, uint thread, uint flags);
        [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);

        [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr window, ref Point point);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);

        static volatile ViewerCaption tracking;
        readonly IntPtr browser;
        readonly Icon appIcon;
        int dpi, hover = -1;
        bool maximized, active;
        Rectangle childBounds;
        bool measuredMaximized;
        int captionHeight, measuredAt, measuredDpi;

        ViewerCaption(IntPtr browser) {
            this.browser = browser;
            appIcon = new Icon(System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app-icon.ico"));
            TopLevel = false;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            AutoScaleMode = AutoScaleMode.None;
            ShowInTaskbar = false;
            DoubleBuffered = true;
            AccessibleRole = AccessibleRole.None;
        }

        protected override CreateParams CreateParams {
            get {
                var p = base.CreateParams;
                p.Parent = browser;
                p.ExStyle |= Layered | Transparent | NoActivate;
                return p;
            }
        }
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override void OnHandleCreated(EventArgs e) {
            base.OnHandleCreated(e);
            SetLayeredWindowAttributes(Handle, 0, 255, 2);
        }
        protected override void Dispose(bool disposing) {
            if (disposing && appIcon != null) appIcon.Dispose();
            base.Dispose(disposing);
        }

        int ScalePixels(int logical) { return (logical * dpi + 48) / 96; }

        int HitTest(int x, int y) {
            const int WmNcHitTest = 0x84, AbortIfHung = 2;
            var point = new IntPtr((y << 16) | (x & 0xffff));
            IntPtr hit;
            return SendMessageTimeout(browser, WmNcHitTest, IntPtr.Zero, point, AbortIfHung, 25, out hit) == IntPtr.Zero
                ? -1 : hit.ToInt32();
        }

        int MeasureCaption(Rectangle frame) {
            const int Client = 1, Caption = 2;
            int x = frame.Left + frame.Width / 2;
            int top = ScalePixels(14), bottom = ScalePixels(49);
            if (HitTest(x, frame.Top + top) != Caption || HitTest(x, frame.Top + bottom) != Client) return 0;
            while (bottom - top > 1) {
                int middle = (top + bottom) / 2;
                int hit = HitTest(x, frame.Top + middle);
                if (hit == Caption) top = middle;
                else if (hit == Client) bottom = middle;
                else return 0;
            }
            return bottom;
        }

        bool TryGetStrip(bool zoomed, out Rectangle strip) {
            strip = Rectangle.Empty;
            if (IsIconic(browser) || !IsWindowVisible(browser) || SystemInformation.HighContrast) return false;
            Rect bounds;
            if (DwmGetWindowAttribute(browser, ExtendedFrameBounds, out bounds, 16) != 0) return false;
            var frame = Rectangle.FromLTRB(bounds.Left, bounds.Top, bounds.Right, bounds.Bottom);
            // Ask the browser where its caption ends. This also detects fullscreen
            // when toggling it keeps the same maximized bounds.
            int now = Environment.TickCount;
            if (measuredMaximized != zoomed || measuredDpi != dpi || unchecked((uint)(now - measuredAt)) >= 1000) {
                captionHeight = MeasureCaption(frame);
                measuredMaximized = zoomed;
                measuredDpi = dpi;
                measuredAt = now;
            }
            if (captionHeight == 0) return false;
            strip = Rectangle.FromLTRB(frame.Left + 1, frame.Top + 1, frame.Right - 1, frame.Top + captionHeight);
            return strip.Width > ScalePixels(155);
        }

        void Synchronize() {
            if (IsDisposed) return;
            dpi = (int)GetDpiForWindow(browser);
            bool zoomed = IsZoomed(browser);
            Rectangle strip;
            if (dpi == 0 || !TryGetStrip(zoomed, out strip)) {
                if (Visible) Hide();
                return;
            }
            bool focused = GetForegroundWindow() == browser;
            var origin = strip.Location;
            if (!ScreenToClient(browser, ref origin)) return;
            var target = new Rectangle(origin, strip.Size);
            if (childBounds != target) {
                if (SetWindowPos(Handle, IntPtr.Zero, target.X, target.Y, target.Width, target.Height, SwpNoActivate))
                    childBounds = target;
            }
            Point cursor = Cursor.Position;
            int button = strip.Contains(cursor) ? (strip.Right - 1 - cursor.X) / ScalePixels(46) : -1;
            if (button > 2) button = -1;
            if (active != focused || hover != button || maximized != zoomed) {
                active = focused;
                hover = button;
                maximized = zoomed;
                Invalidate();
            }
            if (!Visible) Show();
        }

        public static void ThemeChanged() {
            var caption = tracking;
            if (caption == null) return;
            try {
                caption.BeginInvoke(new MethodInvoker(caption.Refresh));
            } catch (InvalidOperationException) {
                // The tracked window closed while the settings request completed.
            }
        }

        protected override void OnPaint(PaintEventArgs e) {
            var g = e.Graphics;
            bool dark = darkTheme;
            var background = dark ? Color.FromArgb(32, 32, 32) : Color.White;
            var foreground = active ? (dark ? Color.WhiteSmoke : Color.FromArgb(32, 32, 32)) : SystemColors.GrayText;
            g.Clear(background);
            int icon = ScalePixels(16), buttonWidth = ScalePixels(46);
            if (appIcon != null) g.DrawIcon(appIcon, new Rectangle(ScalePixels(6), (Height - icon) / 2, icon, icon));
            int left = ScalePixels(27);
            using (var font = SystemFonts.CaptionFont) {
                TextRenderer.DrawText(g, "MD/TXT EasyViewer", font,
                    new Rectangle(left, 0, Math.Max(0, Width - 3 * buttonWidth - left), Height), foreground,
                    TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
            }
            for (int i = 0; i < 3; i++) {
                var box = new Rectangle(Width - (i + 1) * buttonWidth, 0, buttonWidth, Height);
                bool highlighted = hover == i;
                if (highlighted) {
                    var fill = i == 0 ? Color.FromArgb(196, 43, 28) : dark ? Color.FromArgb(59, 59, 59) : Color.FromArgb(232, 232, 232);
                    using (var brush = new SolidBrush(fill)) g.FillRectangle(brush, box);
                }
                int size = ScalePixels(9), x = box.X + (box.Width - size) / 2, y = (Height - size) / 2;
                using (var pen = new Pen(highlighted && i == 0 ? Color.White : foreground, Math.Max(1, ScalePixels(1)))) {
                    if (i == 0) {
                        g.DrawLine(pen, x, y, x + size, y + size);
                        g.DrawLine(pen, x + size, y, x, y + size);
                    } else if (i == 1 && maximized) {
                        int offset = ScalePixels(2);
                        g.DrawLines(pen, new [] {new Point(x + offset, y + offset), new Point(x + offset, y), new Point(x + size, y), new Point(x + size, y + size - offset), new Point(x + size - offset, y + size - offset)});
                        g.DrawRectangle(pen, x, y + offset, size - offset, size - offset);
                    } else if (i == 1) g.DrawRectangle(pen, x, y, size, size);
                    else g.DrawLine(pen, x, y + size / 2, x + size, y + size / 2);
                }
            }
        }

        public static void Track(IntPtr browser, uint pid) {
            var previous = SetThreadDpiAwarenessContext(new IntPtr(-4));
            try {
                using (var caption = new ViewerCaption(browser))
                using (var timer = new System.Windows.Forms.Timer { Interval = 120 }) {
                    LocationHandler moved = (hook, kind, window, obj, child, thread, time) => {
                        if (window == browser && obj == 0 && child == 0) caption.Synchronize();
                    };
                    var hookHandle = SetWinEventHook(LocationChange, LocationChange, IntPtr.Zero, moved, pid, 0, 0);
                    try {
                        timer.Tick += (sender, args) => {
                            uint current;
                            if (WindowProcessId(browser, out current) == 0 || current != pid) {
                                Application.ExitThread();
                                return;
                            }
                            caption.Synchronize();
                            timer.Interval = caption.active && caption.Visible ? 120 : 500;
                        };
                        tracking = caption;
                        caption.Synchronize();
                        timer.Start();
                        Application.Run();
                    } finally {
                        tracking = null;
                        timer.Stop();
                        if (hookHandle != IntPtr.Zero) UnhookWinEvent(hookHandle);
                        GC.KeepAlive(moved);
                    }
                }
            } finally {
                if (previous != IntPtr.Zero) SetThreadDpiAwarenessContext(previous);
            }
        }
    }
}
