// CapyU native shell: tray icon, popup window, taskbar strip, notifications — all on the Windows 11 built-in
// WebView2 runtime + .NET Framework 4.8 (both ship with Windows). Business logic lives in the Node core
// (src/native-main.js) that this process starts and talks to over JSON lines. C# 5 (csc from .NET Framework).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace CapyU
{
    static class Native
    {
        [DllImport("user32.dll")] public static extern bool ReleaseCapture();
        [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
        [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int val, int size);
        public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        public const int WM_NCLBUTTONDOWN = 0xA1, HTCAPTION = 2, WM_EXITSIZEMOVE = 0x232;
        public const uint SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOACTIVATE = 0x10;
        public static void Round(IntPtr h) { int v = 2; DwmSetWindowAttribute(h, 33, ref v, 4); } // DWMWA_WINDOW_CORNER_PREFERENCE = ROUND
    }

    // One WebView2 window (popup or taskbar strip).
    class WebForm : Form
    {
        public readonly string Name2;
        public readonly bool IsBar, IsPet;
        public static readonly Color PetKey = Color.FromArgb(1, 1, 1);   // colour-key for the see-through pet window
        public WebView2 View;
        public Action<string, string> OnMessage;   // (window, json)
        public Action OnMoved;
        // The popup follows Windows' app mode (light/dark); the taskbar strip always stays dark (it sits on the taskbar, and its CSS is dark-only).
        static bool AppsUseLight()
        {
            try { object v = Microsoft.Win32.Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 0); return v is int && (int)v == 1; }
            catch { return false; }
        }
        readonly Color bg;

        public WebForm(string name, bool isBar, bool isPet = false)
        {
            Name2 = name; IsBar = isBar; IsPet = isPet;
            bg = (!isBar && !isPet && AppsUseLight()) ? Color.FromArgb(243, 243, 243) : Color.FromArgb(32, 32, 32);
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            TopMost = true;
            StartPosition = FormStartPosition.Manual;
            AutoScaleMode = AutoScaleMode.None;
            BackColor = bg;
            View = new WebView2();
            View.Dock = DockStyle.Fill;
            View.DefaultBackgroundColor = bg;
            if (isPet) { BackColor = PetKey; TransparencyKey = PetKey; View.DefaultBackgroundColor = Color.Transparent; }
            Controls.Add(View);
        }
        public float UiScale { get { return DeviceDpi / 96f; } }

        protected override bool ShowWithoutActivation { get { return IsBar || IsPet; } }
        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= 0x80;                       // WS_EX_TOOLWINDOW: no Alt-Tab entry
                if (IsBar || IsPet) cp.ExStyle |= 0x08000000;      // WS_EX_NOACTIVATE: clicking the strip never steals focus
                return cp;
            }
        }
        protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); if (!IsPet) Native.Round(Handle); }
        protected override void WndProc(ref Message m)
        {
            base.WndProc(ref m);
            if (m.Msg == Native.WM_EXITSIZEMOVE && OnMoved != null) OnMoved();
        }

        public async void InitView(CoreWebView2Environment env, string rendererDir, string bridge, string page)
        {
            try
            {
                await View.EnsureCoreWebView2Async(env);
                CoreWebView2 c = View.CoreWebView2;
                CoreWebView2Settings s = c.Settings;
                s.AreDefaultContextMenusEnabled = false;
                s.AreDevToolsEnabled = Environment.GetEnvironmentVariable("CAPY_DEVTOOLS") == "1";
                s.IsStatusBarEnabled = false;
                s.IsZoomControlEnabled = false;
                s.IsPinchZoomEnabled = false;
                s.AreBrowserAcceleratorKeysEnabled = false;
                s.IsGeneralAutofillEnabled = false;
                s.IsPasswordAutosaveEnabled = false;
                c.SetVirtualHostNameToFolderMapping("capyu.local", rendererDir, CoreWebView2HostResourceAccessKind.Allow);
                await c.AddScriptToExecuteOnDocumentCreatedAsync(bridge);
                c.WebMessageReceived += delegate(object o, CoreWebView2WebMessageReceivedEventArgs a)
                {
                    if (OnMessage != null) OnMessage(Name2, a.WebMessageAsJson);
                };
                c.NavigationStarting += delegate(object o, CoreWebView2NavigationStartingEventArgs a)
                {
                    if (!a.Uri.StartsWith("https://capyu.local/")) a.Cancel = true; // the UI never navigates away
                };
                c.NewWindowRequested += delegate(object o, CoreWebView2NewWindowRequestedEventArgs a) { a.Handled = true; };
                c.Navigate("https://capyu.local/" + page);
            }
            catch (Exception ex) { App.HostLog("webview init failed (" + Name2 + "): " + ex.Message); }
        }
        public void Post(string json)
        {
            if (View != null && View.CoreWebView2 != null) View.CoreWebView2.PostWebMessageAsJson(json);
        }
    }

    // A colour-keyed WebView can pass mouse input through to the desktop.
    // Keep a nonzero-alpha owned window only over the pet, never over its bubble.
    sealed class PetInput : Form
    {
        public Action<int,int> MoveBy;
        public Action DropPet, ShowMenu;
        public Action<string> Signal;
        Point last;
        bool pressed, moving;
        string direction;
        public PetInput()
        {
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            TopMost = true;
            AutoScaleMode = AutoScaleMode.None;
            Opacity = 0.01;
            Cursor = Cursors.Hand;
        }
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams
        {
            get { var cp = base.CreateParams; cp.ExStyle |= 0x08000080; return cp; }
        }
        protected override void OnMouseEnter(EventArgs e)
        {
            base.OnMouseEnter(e);
            if (!pressed) Signal("wave");
        }
        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left) return;
            last = PointToScreen(e.Location);
            pressed = true; moving = false; direction = null;
            Capture = true;
        }
        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            if (!pressed) return;
            Point p = PointToScreen(e.Location);
            int dx = p.X - last.X, dy = p.Y - last.Y;
            if (!moving && Math.Abs(dx) < 4 && Math.Abs(dy) < 4) return;
            if (dx == 0 && dy == 0) return;
            moving = true;
            last = p;
            string next = dx < 0 ? "left" : dx > 0 ? "right" : direction ?? "right";
            if (next != direction) { direction = next; Signal(next); }
            MoveBy(dx, dy);
        }
        void Finish(bool click)
        {
            if (!pressed) return;
            pressed = false;
            Capture = false;
            if (moving) { moving = false; DropPet(); Signal("jump"); }
            else if (click) Signal("click");
        }
        protected override void OnMouseCaptureChanged(EventArgs e)
        {
            base.OnMouseCaptureChanged(e);
            if (!Capture) Finish(false);
        }
        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (e.Button == MouseButtons.Right) ShowMenu();
            if (e.Button == MouseButtons.Left) Finish(true);
        }
    }

    static class App
    {
        static string appDir, dataDir, nodeExe;
        static Process core;
        static StreamWriter coreIn;
        static readonly object writeLock = new object();
        static WebForm popup, bar, pet;
        static PetInput petInput;
        static int petSize = 112;
        static NotifyIcon tray;
        static ContextMenuStrip trayMenu, barMenu, petMenu;
        static ToolStripMenuItem miShowBar, miAutoStart, miShowPet, miBarPet;
        static bool showPet = true;
        static double petXDip = double.NaN, petYDip = double.NaN;
        static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        static readonly Dictionary<string, Icon> trayIcons = new Dictionary<string, Icon>();
        static bool pinned, showBar = true, popupPlaced;
        static double barLeftDip = -1;
        static int barWidthPx = 160;
        static DateTime lastHide = DateTime.MinValue;
        static CoreWebView2Environment env;
        // Small-footprint flags: no GPU process (software compositing is plenty for this UI), both windows share one renderer.
        const string WebViewArgs = "--disable-gpu --in-process-gpu --renderer-process-limit=1 --disable-background-networking --disable-sync --no-pings --disable-component-update --disable-features=msSmartScreenProtection,Translate,OptimizationHints,MediaRouter,AutofillServerCommunication";
        static string lang = "en";
        static bool quitting;
        static int coreRestarts;

        public static void HostLog(string s)
        {
            try { File.AppendAllText(Path.Combine(dataDir, "capy-host-log.txt"), DateTime.Now.ToString("s") + " " + s + "\r\n"); } catch { }
        }

        [STAThread]
        static void Main()
        {
            bool created;
            Mutex mutex = new Mutex(true, "Local\\CapyU.Native.Single", out created);
            EventWaitHandle showEvt = new EventWaitHandle(false, EventResetMode.AutoReset, "Local\\CapyU.Native.Show");
            if (!created) { showEvt.Set(); return; }   // already running: ask it to open the popup

            appDir = AppDomain.CurrentDomain.BaseDirectory;
            dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "CapyU");
            Directory.CreateDirectory(dataDir);
            nodeExe = File.Exists(Path.Combine(appDir, "runtime", "node.exe")) ? Path.Combine(appDir, "runtime", "node.exe") : "node.exe";

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.ThreadException += delegate(object s, ThreadExceptionEventArgs e) { HostLog("ui exception: " + e.Exception); };

            popup = new WebForm("popup", false);
            bar = new WebForm("bar", true);
            pet = new WebForm("pet", false, true);
            petInput = new PetInput();
            petInput.MoveBy = MovePet;
            petInput.DropPet = DropPet;
            petInput.ShowMenu = delegate { petMenu.Show(Cursor.Position); };
            petInput.Signal = delegate(string action) { pet.Post(json.Serialize(new { ch = "petInput", data = action })); };
            pet.LocationChanged += delegate { AlignPetInput(); };
            pet.SizeChanged += delegate { AlignPetInput(); };
            popup.OnMessage = OnWebMessage; bar.OnMessage = OnWebMessage; pet.OnMessage = OnWebMessage;
            popup.Deactivate += delegate { if (!pinned && popup.Visible) popup.Hide(); };
            popup.VisibleChanged += delegate { if (!popup.Visible) lastHide = DateTime.Now; };
            popup.FormClosing += delegate(object s, FormClosingEventArgs e) { if (!quitting) { e.Cancel = true; popup.Hide(); } };
            bar.FormClosing += delegate(object s, FormClosingEventArgs e) { if (!quitting) { e.Cancel = true; bar.Hide(); } };
            pet.FormClosing += delegate(object s, FormClosingEventArgs e) { if (!quitting) { e.Cancel = true; pet.Hide(); } };
            bar.OnMoved = OnBarMoved;
            popup.Size = new Size((int)(340 * popup.UiScale), (int)(580 * popup.UiScale));
            bar.Size = new Size(barWidthPx, (int)(38 * bar.UiScale));
            pet.Size = new Size((int)(240 * pet.UiScale), (int)(250 * pet.UiScale));
            IntPtr h1 = popup.Handle, h2 = bar.Handle, h3 = pet.Handle;   // force handles so BeginInvoke works before first Show

            BuildTray();
            Microsoft.Win32.SystemEvents.DisplaySettingsChanged += delegate { PlaceBar(); if (showPet) PlacePet(); };
            System.Windows.Forms.Timer topTimer = new System.Windows.Forms.Timer { Interval = 2000 };
            topTimer.Tick += delegate { if (pet.Visible) Native.SetWindowPos(pet.Handle, Native.HWND_TOPMOST, 0, 0, 0, 0, Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE); if (bar.Visible) Native.SetWindowPos(bar.Handle, Native.HWND_TOPMOST, 0, 0, 0, 0, Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE); };
            topTimer.Start();

            Thread t = new Thread(delegate() { while (true) { showEvt.WaitOne(); popup.BeginInvoke((Action)delegate { TogglePopup(true, null); }); } });
            t.IsBackground = true; t.Start();

            StartCore();
            StartWebViews();
            Application.Run();
            mutex.ReleaseMutex();
        }

        // ---------- WebView2 ----------
        static async void StartWebViews()
        {
            try
            {
                string udf = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CapyU", "WebView2");
                env = await CoreWebView2Environment.CreateAsync(null, udf, new CoreWebView2EnvironmentOptions(Environment.GetEnvironmentVariable("CAPY_WV_ARGS") ?? WebViewArgs));
                string rendererDir = Path.Combine(appDir, "src", "renderer");
                string bridge = File.ReadAllText(Path.Combine(appDir, "bridge.js"), Encoding.UTF8);
                popup.InitView(env, rendererDir, bridge, "index.html");
                bar.InitView(env, rendererDir, bridge, "bar.html");
                pet.InitView(env, rendererDir, bridge, "pet.html");
            }
            catch (Exception ex)
            {
                HostLog("WebView2 unavailable: " + ex.Message);
                MessageBox.Show("ต้องมี Microsoft Edge WebView2 Runtime (มากับ Windows 11 อยู่แล้ว)\r\n" + ex.Message, "CapyU");
                Quit();
            }
        }

        // ---------- renderer → host / core ----------
        static void OnWebMessage(string win, string raw)
        {
            try
            {
                Dictionary<string, object> m = json.DeserializeObject(raw) as Dictionary<string, object>;
                string k = m != null && m.ContainsKey("k") ? m["k"] as string : null;
                if (k == "drag") { WebForm f = win == "bar" ? bar : popup; Native.ReleaseCapture(); Native.SendMessage(f.Handle, Native.WM_NCLBUTTONDOWN, (IntPtr)Native.HTCAPTION, IntPtr.Zero); return; }
                if (k == "send")
                {
                    string ch = m["ch"] as string;
                    object[] args = m.ContainsKey("args") ? m["args"] as object[] : null;
                    if (args == null) { System.Collections.ArrayList al = m["args"] as System.Collections.ArrayList; if (al != null) args = al.ToArray(); }
                    switch (ch)
                    {
                        case "bar-size": if (args != null && args.Length > 0) { barWidthPx = (int)Math.Ceiling(Convert.ToDouble(args[0]) * bar.UiScale); PlaceBar(); } return;
                        case "bar-click": TogglePopup(null, bar.Bounds); return;
                        case "bar-menu": barMenu.Show(Cursor.Position); return;
                        case "pet-click": TogglePopup(null, pet.Bounds); return;
                        case "pet-menu": petMenu.Show(Cursor.Position); return;
                        case "pet-move":
                            if (args != null && args.Length > 1)
                            {
                                float sc = pet.UiScale;
                                MovePet((int)Math.Round(Convert.ToDouble(args[0]) * sc), (int)Math.Round(Convert.ToDouble(args[1]) * sc));
                            }
                            return;
                        case "pet-drop": DropPet(); return;
                        case "hide": popup.Hide(); return;
                        case "quit": Quit(); return;
                    }
                }
                ToCore("{\"t\":\"rpc\",\"w\":\"" + win + "\",\"m\":" + raw + "}");
            }
            catch (Exception ex) { HostLog("onWebMessage: " + ex.Message); }
        }

        // ---------- node core ----------
        static void StartCore()
        {
            try
            {
                string script = Path.Combine(appDir, "src", "native-main.js");
                ProcessStartInfo psi = new ProcessStartInfo(nodeExe, "--use-system-ca --max-old-space-size=96 \"" + script + "\"");
                psi.UseShellExecute = false; psi.CreateNoWindow = true;
                psi.RedirectStandardInput = true; psi.RedirectStandardOutput = true; psi.RedirectStandardError = true;
                psi.StandardOutputEncoding = new UTF8Encoding(false);
                psi.WorkingDirectory = appDir;
                core = Process.Start(psi);
                coreIn = new StreamWriter(core.StandardInput.BaseStream, new UTF8Encoding(false)); coreIn.AutoFlush = true;
                core.ErrorDataReceived += delegate { };
                core.BeginErrorReadLine();
                Process me = core;
                Thread rd = new Thread(delegate()
                {
                    try
                    {
                        string line;
                        while ((line = me.StandardOutput.ReadLine()) != null)
                        {
                            string l = line;
                            popup.BeginInvoke((Action)delegate { try { FromCore(l); } catch (Exception ex) { HostLog("fromCore: " + ex.Message); } });
                        }
                    }
                    catch { }
                    if (!quitting && me == core)
                    {
                        popup.BeginInvoke((Action)delegate
                        {
                            HostLog("core exited");
                            if (++coreRestarts <= 3) StartCore(); else Quit();
                        });
                    }
                });
                rd.IsBackground = true; rd.Start();
                Dictionary<string, object> hello = new Dictionary<string, object>();
                hello["t"] = "hello"; hello["dataDir"] = dataDir; hello["autoStart"] = GetAutoStart();
                hello["sysLang"] = SysLang(); hello["secretKey"] = GetSecretKey(); hello["legacyKey"] = GetLegacyKey();
                ToCore(json.Serialize(hello));
            }
            catch (Exception ex) { HostLog("start core failed: " + ex.Message); MessageBox.Show("เริ่มตัวประมวลผลไม่ได้: " + ex.Message, "CapyU"); Quit(); }
        }
        static void ToCore(string line)
        {
            lock (writeLock) { try { if (coreIn != null) coreIn.WriteLine(line); } catch { } }
        }

        static void FromCore(string line)
        {
            Dictionary<string, object> m = json.DeserializeObject(line) as Dictionary<string, object>;
            if (m == null) return;
            string t = m["t"] as string;
            if (t == "ui")
            {
                string w = m["w"] as string, msg = m["msg"] as string;
                if (w == "popup" || w == "all") popup.Post(msg);
                if (w == "bar" || w == "all") bar.Post(msg);
                if (w == "pet" || w == "all") pet.Post(msg);
            }
            else if (t == "op") DoOp(m);
            else if (t == "req") DoReq(m);
        }

        static string SysLang()
        {
            string l = System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
            return l == "th" || l == "zh" ? l : "en";
        }
        // tray / strip menu texts: th, en, zh
        static readonly Dictionary<string, string[]> MenuText = new Dictionary<string, string[]> {
            { "open",   new[] { "เปิด CapyU", "Open CapyU", "打开 CapyU" } },
            { "refresh", new[] { "รีเฟรชตอนนี้", "Refresh now", "立即刷新" } },
            { "showbar", new[] { "แสดงแถบบน Taskbar", "Show strip on taskbar", "在任务栏显示状态条" } },
            { "hidebar", new[] { "ซ่อนแถบบน Taskbar", "Hide strip on taskbar", "隐藏任务栏状态条" } },
            { "log",    new[] { "เปิดไฟล์ log", "Open log file", "打开日志文件" } },
            { "auto",   new[] { "เปิดพร้อม Windows", "Start with Windows", "开机自启" } },
            { "reset",  new[] { "รีเซ็ตตำแหน่งแถบ", "Reset strip position", "重置状态条位置" } },
            { "ask", new[] { "ถาม Capy", "Ask Capy", "问问 Capy" } },
            { "showpet", new[] { "แสดงตัว Capy บนหน้าจอ", "Show Capy pet", "显示 Capy 宠物" } },
            { "hidepet", new[] { "ซ่อนตัว Capy", "Hide Capy", "隐藏 Capy" } },
            { "quit",   new[] { "ออก", "Quit", "退出" } },
        };
        static string Tx(string key) { int i = lang == "th" ? 0 : lang == "zh" ? 2 : 1; return MenuText[key][i]; }
        static void ApplyLang()
        {
            foreach (ToolStripItem it in trayMenu.Items) if (it.Tag is string) it.Text = Tx((string)it.Tag);
            foreach (ToolStripItem it in barMenu.Items) if (it.Tag is string) it.Text = Tx((string)it.Tag);
            foreach (ToolStripItem it in petMenu.Items) if (it.Tag is string) it.Text = Tx((string)it.Tag);
        }

        static string S(Dictionary<string, object> m, string k) { return m.ContainsKey(k) && m[k] != null ? Convert.ToString(m[k]) : ""; }
        static bool B(Dictionary<string, object> m, string k) { return m.ContainsKey(k) && m[k] is bool && (bool)m[k]; }

        static void DoOp(Dictionary<string, object> m)
        {
            switch (S(m, "op"))
            {
                case "tray": SetTray(S(m, "mood"), S(m, "tip")); break;
                case "notify":
                    {
                        string title = S(m, "title"), body = S(m, "body");
                        if (title.Length > 60) title = title.Substring(0, 60);
                        if (body.Length > 250) body = body.Substring(0, 250);
                        tray.ShowBalloonTip(8000, title, body, B(m, "urgent") ? ToolTipIcon.Warning : ToolTipIcon.None);
                        break;
                    }
                case "cfg":
                    if (S(m, "lang") != "" && S(m, "lang") != lang) { lang = S(m, "lang"); ApplyLang(); }
                    pinned = B(m, "pinned");
                    showBar = !m.ContainsKey("showBar") || B(m, "showBar");
                    barLeftDip = m.ContainsKey("barLeft") && m["barLeft"] != null ? Convert.ToDouble(m["barLeft"]) : -1;
                    if (miShowBar != null) miShowBar.Checked = showBar;
                    ApplyBar();
                    int size = m.ContainsKey("petSize") ? Convert.ToInt32(m["petSize"]) : 112;
                    petSize = size == 80 || size == 144 ? size : 112;
                    foreach (ToolStripItem item in petMenu.Items)
                        if (item.Tag is int) ((ToolStripMenuItem)item).Checked = (int)item.Tag == petSize;
                    showPet = !m.ContainsKey("showPet") || B(m, "showPet");
                    petXDip = m.ContainsKey("petX") && m["petX"] != null ? Convert.ToDouble(m["petX"]) : double.NaN;
                    petYDip = m.ContainsKey("petY") && m["petY"] != null ? Convert.ToDouble(m["petY"]) : double.NaN;
                    if (miShowPet != null) miShowPet.Checked = miBarPet.Checked = showPet;
                    ApplyPet();
                    break;
                case "bar": if (B(m, "reset")) { barLeftDip = -1; PlaceBar(); } break;
                case "popup": if (B(m, "show")) TogglePopup(true, Rectangle.Empty); break;
                case "autostart": SetAutoStart(B(m, "on")); if (miAutoStart != null) miAutoStart.Checked = B(m, "on"); break;
                case "open": OpenTarget(S(m, "target")); break;
            }
        }
        static void DoReq(Dictionary<string, object> m)
        {
            object id = m["id"]; object value = null;
            if (S(m, "op") == "pick-file")
            {
                using (OpenFileDialog d = new OpenFileDialog())
                {
                    d.Title = S(m, "title"); d.Filter = S(m, "filter");
                    popup.TopMost = false;
                    if (d.ShowDialog(popup) == DialogResult.OK) value = d.FileName;
                    popup.TopMost = true;
                }
            }
            Dictionary<string, object> r = new Dictionary<string, object>();
            r["t"] = "res"; r["id"] = id; r["value"] = value;
            ToCore(json.Serialize(r));
        }
        static void OpenTarget(string target)
        {
            try
            {
                // only https links and our own log file are ever opened (never an arbitrary local path/executable)
                if (target.StartsWith("https://") || string.Equals(target, Path.Combine(dataDir, "capy-log.txt"), StringComparison.OrdinalIgnoreCase) && File.Exists(target)) Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
            }
            catch (Exception ex) { HostLog("open: " + ex.Message); }
        }

        // ---------- tray / menus ----------
        static Icon TrayIcon(string mood)
        {
            if (mood != "worried" && mood != "panic") mood = "chill";
            Icon ic;
            if (!trayIcons.TryGetValue(mood, out ic))
            {
                using (Bitmap bmp = new Bitmap(Path.Combine(appDir, "assets", "tray-" + mood + ".png"))) { ic = Icon.FromHandle(bmp.GetHicon()); }
                trayIcons[mood] = ic;
            }
            return ic;
        }
        static void SetTray(string mood, string tip)
        {
            tray.Icon = TrayIcon(mood);
            tray.Text = tip.Length > 63 ? tip.Substring(0, 63) : tip;   // NotifyIcon.Text: the framework throws at >= 64 chars unless it is set through reflection
        }
        static ToolStripMenuItem Item(string key, EventHandler click)
        {
            ToolStripMenuItem it = new ToolStripMenuItem(Tx(key)); it.Tag = key; it.Click += click; return it;
        }
        static void Menu(string id, object value)
        {
            Dictionary<string, object> m = new Dictionary<string, object>();
            m["t"] = "menu"; m["id"] = id; m["value"] = value;
            ToCore(json.Serialize(m));
        }
        static void SetPetVisible(bool visible)
        {
            showPet = miShowPet.Checked = miBarPet.Checked = visible;
            ApplyPet();
            Menu("showpet", visible);
        }
        static void BuildTray()
        {
            tray = new NotifyIcon();
            tray.Icon = TrayIcon("chill"); tray.Text = "CapyU"; tray.Visible = true;
            tray.MouseUp += delegate(object s, MouseEventArgs e) { if (e.Button == MouseButtons.Left) TogglePopup(null, new Rectangle(Cursor.Position, new Size(1, 1))); };
            tray.BalloonTipClicked += delegate { TogglePopup(true, Rectangle.Empty); };

            trayMenu = new ContextMenuStrip();
            miShowBar = Item("showbar", delegate { showBar = miShowBar.Checked; ApplyBar(); Menu("showbar", showBar); });
            miShowBar.CheckOnClick = true; miShowBar.Checked = true;
            miAutoStart = Item("auto", delegate { SetAutoStart(miAutoStart.Checked); Menu("autostart", miAutoStart.Checked); });
            miAutoStart.CheckOnClick = true; miAutoStart.Checked = GetAutoStart();
            trayMenu.Items.Add(Item("open", delegate { TogglePopup(true, Rectangle.Empty); }));
            trayMenu.Items.Add(Item("refresh", delegate { Menu("refresh", null); }));
            trayMenu.Items.Add(miShowBar);
            miShowPet = Item("showpet", delegate { SetPetVisible(!showPet); });
            miShowPet.Checked = true;
            trayMenu.Items.Add(miShowPet);
            trayMenu.Items.Add(Item("log", delegate { OpenTarget(Path.Combine(dataDir, "capy-log.txt")); }));
            trayMenu.Items.Add(new ToolStripSeparator());
            trayMenu.Items.Add(miAutoStart);
            trayMenu.Items.Add(new ToolStripSeparator());
            trayMenu.Items.Add(Item("quit", delegate { Quit(); }));
            tray.ContextMenuStrip = trayMenu;

            barMenu = new ContextMenuStrip();
            barMenu.Items.Add(Item("open", delegate { TogglePopup(true, bar.Bounds); }));
            barMenu.Items.Add(Item("refresh", delegate { Menu("refresh", null); }));
            barMenu.Items.Add(new ToolStripSeparator());
            miBarPet = Item("showpet", delegate { SetPetVisible(!showPet); });
            miBarPet.Checked = true;
            barMenu.Items.Add(miBarPet);
            barMenu.Items.Add(Item("reset", delegate { barLeftDip = -1; PlaceBar(); Menu("resetbar", null); }));
            barMenu.Items.Add(Item("hidebar", delegate { showBar = false; miShowBar.Checked = false; ApplyBar(); Menu("showbar", false); }));
            barMenu.Items.Add(Item("log", delegate { OpenTarget(Path.Combine(dataDir, "capy-log.txt")); }));
            barMenu.Items.Add(new ToolStripSeparator());
            barMenu.Items.Add(Item("quit", delegate { Quit(); }));

            petMenu = new ContextMenuStrip();
            petMenu.Items.Add(Item("open", delegate { TogglePopup(true, pet.Bounds); }));
            petMenu.Items.Add(Item("refresh", delegate { Menu("refresh", null); }));
            petMenu.Items.Add(Item("ask", delegate { TogglePopup(true, pet.Bounds); popup.Post("{\"ch\":\"ask\"}"); }));
            foreach (int size in new[] { 80, 112, 144 }) {
                int pixels = size;
                petMenu.Items.Add(new ToolStripMenuItem("Capy  " + pixels + " px", null, delegate { Menu("pet-size", pixels); }) { Tag = pixels });
            }
            petMenu.Items.Add(Item("hidepet", delegate { SetPetVisible(false); }));
            petMenu.Items.Add(new ToolStripSeparator());
            petMenu.Items.Add(Item("quit", delegate { Quit(); }));
        }

        // ---------- popup ----------
        static void TogglePopup(bool? force, Rectangle? anchor)
        {
            if (force == null && !popup.Visible && (DateTime.Now - lastHide).TotalMilliseconds < 350) return; // the click that just blurred it
            bool show = force.HasValue ? force.Value : !popup.Visible;
            if (show)
            {
                if (!pinned || !popupPlaced) { PositionPopup(anchor); popupPlaced = true; }
                popup.Show(); popup.Activate(); Native.SetForegroundWindow(popup.Handle);
                if (popup.View != null) popup.View.Focus();
            }
            else popup.Hide();
        }
        static void PositionPopup(Rectangle? anchor)
        {
            float sc = popup.UiScale; int pad = (int)(8 * sc);
            Rectangle a = anchor.HasValue ? anchor.Value : Rectangle.Empty;
            Screen d = a.IsEmpty ? Screen.PrimaryScreen : Screen.FromPoint(new Point(a.X + a.Width / 2, a.Y + a.Height / 2));
            Rectangle wa = d.WorkingArea;
            int x, y;
            if (a.IsEmpty) { x = wa.Right - popup.Width - (int)(12 * sc); y = wa.Bottom - popup.Height - (int)(12 * sc); }
            else if (pet != null && a == pet.Bounds)                                             // next to the pet, never on top of it
            {
                x = a.X - popup.Width - pad >= wa.X ? a.X - popup.Width - pad : a.Right + pad;
                y = Math.Min(Math.Max(a.Bottom - popup.Height, wa.Y + pad), wa.Bottom - popup.Height - pad);
            }
            else
            {
                x = a.X + a.Width / 2 - popup.Width / 2;
                y = a.Y < wa.Y + wa.Height / 2 ? wa.Y + pad : wa.Bottom - popup.Height - pad;   // taskbar at top or bottom
            }
            x = Math.Min(Math.Max(x, wa.X + pad), wa.Right - popup.Width - pad);
            if (pet != null && pet.Visible && new Rectangle(x, y, popup.Width, popup.Height).IntersectsWith(pet.Bounds) && pet.Left - popup.Width - pad >= wa.X) x = pet.Left - popup.Width - pad;   // keep the pet visible beside the popup
            popup.Location = new Point(x, y);
        }

        // ---------- Capy desktop pet ----------
        static void ApplyPet()
        {
            if (pet == null) return;
            if (showPet)
            {
                PlacePet();
                if (!pet.Visible) pet.Show();
                AlignPetInput();
                if (!petInput.Visible) petInput.Show(pet);
            }
            else { petInput.Hide(); pet.Hide(); }
        }
        static void AlignPetInput()
        {
            float scale = pet.UiScale;
            int w = (int)Math.Round(petSize * scale), h = (int)Math.Round(petSize * .9 * scale);
            petInput.Bounds = new Rectangle(pet.Left + (pet.Width - w) / 2, pet.Bottom - h - (int)Math.Round(4 * scale), w, h);
        }
        static void MovePet(int dx, int dy)
        {
            pet.Location = ClampPet(pet.Left + dx, pet.Top + dy);
        }
        static Point ClampPet(int x, int y)
        {
            // Constrain the canvas, not the transparent space around it.
            int inset = (pet.Width - (int)Math.Round(petSize * pet.UiScale)) / 2;
            int above = pet.Height - (int)Math.Round((petSize * .9 + 4) * pet.UiScale);
            Rectangle vs = SystemInformation.VirtualScreen;
            return new Point(Math.Max(vs.Left - inset, Math.Min(x, vs.Right - pet.Width + inset)),
                             Math.Max(vs.Top - above, Math.Min(y, vs.Bottom - pet.Height)));
        }
        static void DropPet()
        {
            petXDip = pet.Left / pet.UiScale; petYDip = pet.Top / pet.UiScale;
            Menu("pet-moved", new double[] { petXDip, petYDip });
        }
        static void PlacePet()
        {
            float sc = pet.UiScale;
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            int x, y;
            if (!double.IsNaN(petXDip) && !double.IsNaN(petYDip)) { x = (int)Math.Round(petXDip * sc); y = (int)Math.Round(petYDip * sc); }
            else { x = wa.Right - pet.Width - (int)(8 * sc); y = wa.Bottom - pet.Height + (int)(4 * sc); }
            pet.Location = ClampPet(x, y);
        }

        // ---------- taskbar strip ----------
        static void ApplyBar()
        {
            if (showBar) { PlaceBar(); if (!bar.Visible) bar.Show(); }
            else if (bar.Visible) bar.Hide();
        }
        static void PlaceBar()
        {
            if (bar == null || !showBar) return;
            float sc = bar.UiScale;
            Screen d = Screen.PrimaryScreen;
            Rectangle b = d.Bounds, w = d.WorkingArea;
            int ty, th;
            if (w.Bottom < b.Bottom) { ty = w.Bottom; th = b.Bottom - w.Bottom; }          // taskbar at bottom
            else if (w.Y > b.Y) { ty = b.Y; th = w.Y - b.Y; }                              // taskbar at top
            else { th = (int)(48 * sc); ty = b.Bottom - th; }                              // auto-hide / vertical: sit on the bottom edge
            int h = Math.Max((int)(28 * sc), Math.Min((int)(38 * sc), th - (int)(8 * sc)));
            int left = barLeftDip >= 0 ? (int)Math.Round(barLeftDip * sc) : (int)(8 * sc);
            int x = Math.Max(b.X, Math.Min(b.X + left, b.Right - barWidthPx));
            bar.Bounds = new Rectangle(x, ty + (th - h) / 2, barWidthPx, h);
        }
        static void OnBarMoved()
        {
            Screen d = Screen.PrimaryScreen;
            barLeftDip = Math.Max(0, (bar.Left - d.Bounds.X) / bar.UiScale);
            Menu("bar-moved", barLeftDip);
            PlaceBar();   // snap back onto the taskbar row
        }

        // ---------- registry / secrets ----------
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        static bool GetAutoStart()
        {
            try
            {
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey(RunKey, true))
                {
                    object v = k == null ? null : k.GetValue("CapyU");
                    if (v == null) return false;
                    // after an update the old app-<version> folder is removed: re-point the entry at the running exe
                    string cur = "\"" + Application.ExecutablePath + "\"", old = v.ToString().Trim('"');
                    if (!string.Equals(v.ToString(), cur, StringComparison.OrdinalIgnoreCase) && (!File.Exists(old) || old.IndexOf("\\CapyU\\app-", StringComparison.OrdinalIgnoreCase) >= 0))
                        k.SetValue("CapyU", cur);
                    return true;
                }
            }
            catch { return false; }
        }
        static void SetAutoStart(bool on)
        {
            try
            {
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey(RunKey, true))
                {
                    if (on) k.SetValue("CapyU", "\"" + Application.ExecutablePath + "\""); else k.DeleteValue("CapyU", false);
                }
            }
            catch (Exception ex) { HostLog("autostart: " + ex.Message); }
        }
        // Random 32-byte key kept under the Windows user's DPAPI; the core uses it for AES-GCM on secrets.native.
        static string GetSecretKey()
        {
            string f = Path.Combine(dataDir, "native.key");
            try
            {
                if (File.Exists(f)) return Convert.ToBase64String(ProtectedData.Unprotect(File.ReadAllBytes(f), null, DataProtectionScope.CurrentUser));
            }
            catch (Exception ex) { HostLog("native.key unreadable, regenerating: " + ex.Message); }
            byte[] key = new byte[32];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider()) { rng.GetBytes(key); }
            File.WriteAllBytes(f, ProtectedData.Protect(key, null, DataProtectionScope.CurrentUser));
            return Convert.ToBase64String(key);
        }
        // Key of the old Electron build's secrets.bin ("Local State" → os_crypt.encrypted_key, DPAPI-protected). Read-only.
        static string GetLegacyKey()
        {
            try
            {
                string f = Path.Combine(dataDir, "Local State");
                if (!File.Exists(f) || !File.Exists(Path.Combine(dataDir, "secrets.bin"))) return null;
                Dictionary<string, object> ls = json.DeserializeObject(File.ReadAllText(f, Encoding.UTF8)) as Dictionary<string, object>;
                Dictionary<string, object> oc = ls["os_crypt"] as Dictionary<string, object>;
                byte[] enc = Convert.FromBase64String(oc["encrypted_key"] as string);
                byte[] blob = new byte[enc.Length - 5]; Array.Copy(enc, 5, blob, 0, blob.Length);   // strip "DPAPI"
                return Convert.ToBase64String(ProtectedData.Unprotect(blob, null, DataProtectionScope.CurrentUser));
            }
            catch (Exception ex) { HostLog("legacy key: " + ex.Message); return null; }
        }

        static void Quit()
        {
            if (quitting) return;
            quitting = true;
            try { tray.Visible = false; } catch { }
            // Let Node flush the pending daily history and cache on stdin EOF.
            try { if (coreIn != null) coreIn.Close(); } catch { }
            try { if (core != null && !core.HasExited && !core.WaitForExit(1500)) core.Kill(); } catch { }
            try { if (env != null) { popup.Close(); bar.Close(); } } catch { }
            Application.Exit();
            Environment.Exit(0);
        }
    }
}
