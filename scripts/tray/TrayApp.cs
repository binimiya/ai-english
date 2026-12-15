using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

namespace AiEnglishTray
{
    static class Program
    {
        static Mutex mutex;

        [STAThread]
        static void Main(string[] args)
        {
            bool isNew;
            mutex = new Mutex(true, "aiEnglishTrayApp", out isNew);
            bool hidden = Array.IndexOf(args, "--hidden") >= 0;

            if (!isNew)
            {
                if (!hidden)
                {
                    try { Process.Start("http://localhost:5173/"); }
                    catch { }
                }
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            TrayApp app = new TrayApp(hidden);
            Application.Run();
        }
    }

    class TrayApp
    {
        const int Port = 5173;
        const string Url = "http://localhost:5173/";
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        const string RunValue = "aiEnglishTray";

        readonly string root;
        readonly string guardScript;
        readonly string logDir;
        readonly string exePath;
        readonly Form shell;
        readonly NotifyIcon tray;
        readonly ContextMenuStrip menu;
        readonly ToolStripMenuItem statusItem;
        readonly ToolStripMenuItem autoItem;
        readonly System.Windows.Forms.Timer timer;
        readonly Icon iconOnline;
        readonly Icon iconOffline;

        bool online;
        bool checking;
        bool restarting;
        DateTime lastAutoStart = DateTime.MinValue;

        public TrayApp(bool hidden)
        {
            root = Path.GetFullPath(Path.Combine(Application.StartupPath, ".."));
            guardScript = Path.Combine(root, Path.Combine("scripts", "dev-guard.ps1"));
            logDir = Path.Combine(root, "logs");
            exePath = Application.ExecutablePath;

            // hidden host keeps a UI handle for marshaling
            shell = new Form();
            shell.ShowInTaskbar = false;
            shell.FormBorderStyle = FormBorderStyle.None;
            shell.StartPosition = FormStartPosition.Manual;
            shell.Location = new Point(-32000, -32000);
            shell.Size = new Size(1, 1);
            IntPtr unused = shell.Handle;

            iconOnline = BuildIcon(true);
            iconOffline = BuildIcon(false);

            statusItem = new ToolStripMenuItem("正在检测服务…");
            statusItem.Enabled = false;

            ToolStripMenuItem openItem = new ToolStripMenuItem("打开网站");
            openItem.Font = new Font(openItem.Font, FontStyle.Bold);
            openItem.Click += delegate { OpenSite(); };

            ToolStripMenuItem restartItem = new ToolStripMenuItem("立即重启服务");
            restartItem.Click += delegate { RestartServer(); };

            ToolStripMenuItem logItem = new ToolStripMenuItem("查看日志");
            logItem.Click += delegate { OpenLogs(); };

            autoItem = new ToolStripMenuItem("随 Windows 启动");
            autoItem.Checked = IsAutostartOn();
            autoItem.Click += delegate { ToggleAutostart(); };

            ToolStripMenuItem exitItem = new ToolStripMenuItem("退出");
            exitItem.Click += delegate { ExitApp(); };

            menu = new ContextMenuStrip();
            menu.Items.Add(statusItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(openItem);
            menu.Items.Add(restartItem);
            menu.Items.Add(logItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(autoItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(exitItem);

            tray = new NotifyIcon();
            tray.Icon = iconOffline;
            tray.Text = "ai英语 · 正在检测服务…";
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += delegate { OpenSite(); };
            tray.Visible = true;

            timer = new System.Windows.Forms.Timer();
            timer.Interval = 8000;
            timer.Tick += delegate { CheckAsync(); };
            timer.Start();

            if (hidden)
            {
                StartGuard("-Watch");
            }
            else
            {
                // manual launch: ensure server, guard opens the browser when ready
                StartGuard("");
            }
            CheckAsync();
        }

        async void CheckAsync()
        {
            if (checking) return;
            checking = true;
            bool ok;
            try { ok = await IsHealthyAsync(); }
            catch { ok = false; }
            checking = false;
            UpdateStatus(ok);
        }

        async Task<bool> IsHealthyAsync()
        {
            HttpWebRequest req = null;
            try
            {
                req = (HttpWebRequest)WebRequest.Create(Url);
                req.Proxy = null;
                req.Method = "GET";
                req.Timeout = 2500;
                Task<WebResponse> task = req.GetResponseAsync();
                Task first = await Task.WhenAny(task, Task.Delay(2500)).ConfigureAwait(true);
                if (first != task)
                {
                    try { req.Abort(); }
                    catch { }
                    return false;
                }
                WebResponse resp = await task;
                using (resp) { return true; }
            }
            catch
            {
                return false;
            }
        }

        void UpdateStatus(bool ok)
        {
            bool changed = (ok != online);
            online = ok;
            OnUi(delegate
            {
                tray.Icon = ok ? iconOnline : iconOffline;
                tray.Text = ok
                    ? "ai英语 · 在线 (localhost:5173)"
                    : "ai英语 · 离线（自动重启中）";
                statusItem.Text = ok ? "服务在线 · localhost:5173" : "服务离线";
                if (changed && ok && !restarting)
                {
                    ShowBalloon("服务已恢复", "本地服务已就绪，可以正常使用了。");
                }
                if (changed && !ok)
                {
                    ShowBalloon("服务已离线", "正在后台自动重启，通常几秒后恢复。");
                }
            });
            if (!ok && !restarting) TryAutoRestart();
        }

        void TryAutoRestart()
        {
            if ((DateTime.UtcNow - lastAutoStart).TotalSeconds < 30) return;
            StartGuard("-Watch");
        }

        void StartGuard(string extraArgs)
        {
            try
            {
                lastAutoStart = DateTime.UtcNow;
                string args = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \""
                    + guardScript + "\"";
                if (!string.IsNullOrEmpty(extraArgs)) args += " " + extraArgs;
                ProcessStartInfo psi = new ProcessStartInfo("powershell.exe", args);
                psi.WorkingDirectory = root;
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                Process.Start(psi);
            }
            catch (Exception ex)
            {
                ShowBalloon("启动失败", ex.Message);
            }
        }

        void RestartServer()
        {
            if (restarting) return;
            restarting = true;
            try
            {
                ShowBalloon("正在重启服务", "先停止旧进程，再重新启动 npm run dev。");
                int pid = FindListenerPid(Port);
                if (pid > 0)
                {
                    try
                    {
                        Process p = Process.GetProcessById(pid);
                        if (string.Equals(p.ProcessName, "node", StringComparison.OrdinalIgnoreCase))
                        {
                            p.Kill();
                            p.WaitForExit(3000);
                        }
                    }
                    catch { }
                }
                StartGuard("-Watch");
            }
            finally
            {
                restarting = false;
            }
        }

        int FindListenerPid(int port)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo("netstat.exe", "-ano -p tcp");
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                psi.RedirectStandardOutput = true;
                using (Process p = Process.Start(psi))
                {
                    string text = p.StandardOutput.ReadToEnd();
                    p.WaitForExit(3000);
                    string[] lines = text.Split(new char[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
                    string marker = ":" + port.ToString();
                    foreach (string line in lines)
                    {
                        if (line.IndexOf(marker, StringComparison.Ordinal) < 0) continue;
                        if (line.IndexOf("LISTENING", StringComparison.OrdinalIgnoreCase) < 0) continue;
                        string[] parts = line.Split(new char[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
                        if (parts.Length < 5) continue;
                        if (!parts[1].EndsWith(marker, StringComparison.Ordinal)) continue;
                        int pid;
                        if (int.TryParse(parts[parts.Length - 1], out pid)) return pid;
                    }
                }
            }
            catch { }
            return 0;
        }

        void OpenSite()
        {
            if (online)
            {
                try { Process.Start(Url); }
                catch { }
                return;
            }
            ShowBalloon("正在启动服务", "服务就绪后会自动打开浏览器，请稍等。");
            StartGuard("");
        }

        void OpenLogs()
        {
            try
            {
                if (!Directory.Exists(logDir)) Directory.CreateDirectory(logDir);
                Process.Start("explorer.exe", "\"" + logDir + "\"");
            }
            catch { }
        }

        bool IsAutostartOn()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunKey, false))
                {
                    if (key == null) return false;
                    object v = key.GetValue(RunValue);
                    return v != null && v.ToString().IndexOf(exePath, StringComparison.OrdinalIgnoreCase) >= 0;
                }
            }
            catch { return false; }
        }

        void ToggleAutostart()
        {
            bool on = IsAutostartOn();
            try
            {
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(RunKey))
                {
                    if (on)
                    {
                        key.DeleteValue(RunValue, false);
                    }
                    else
                    {
                        key.SetValue(RunValue, "\"" + exePath + "\" --hidden");
                    }
                }
                autoItem.Checked = !on;
                ShowBalloon("随 Windows 启动", on ? "已关闭" : "已开启");
            }
            catch (Exception ex)
            {
                ShowBalloon("设置失败", ex.Message);
            }
        }

        void ShowBalloon(string title, string text)
        {
            OnUi(delegate
            {
                try { tray.ShowBalloonTip(3000, title, text, ToolTipIcon.Info); }
                catch { }
            });
        }

        void OnUi(Action action)
        {
            try
            {
                if (shell.InvokeRequired) shell.BeginInvoke(action);
                else action();
            }
            catch { }
        }

        void ExitApp()
        {
            try { timer.Stop(); }
            catch { }
            try
            {
                tray.Visible = false;
                tray.Dispose();
            }
            catch { }
            try { shell.Dispose(); }
            catch { }
            Application.Exit();
        }

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        static extern bool DestroyIcon(IntPtr handle);

        static Icon BuildIcon(bool online)
        {
            Bitmap bmp = new Bitmap(32, 32);
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);
                using (GraphicsPath path = RoundedRect(new Rectangle(1, 1, 30, 30), 8))
                using (SolidBrush fill = new SolidBrush(Color.FromArgb(30, 105, 78)))
                {
                    g.FillPath(fill, path);
                }
                using (Font font = new Font("Microsoft YaHei", 15f, FontStyle.Bold, GraphicsUnit.Pixel))
                using (StringFormat fmt = new StringFormat())
                {
                    fmt.Alignment = StringAlignment.Center;
                    fmt.LineAlignment = StringAlignment.Center;
                    g.DrawString("英", font, Brushes.White, new RectangleF(1, 0, 30, 25), fmt);
                }
                using (SolidBrush dot = new SolidBrush(online
                    ? Color.FromArgb(46, 204, 113)
                    : Color.FromArgb(149, 165, 166)))
                {
                    g.FillEllipse(dot, 20, 20, 11, 11);
                }
                using (Pen ring = new Pen(Color.White, 2f))
                {
                    g.DrawEllipse(ring, 21, 21, 9, 9);
                }
            }
            IntPtr h = bmp.GetHicon();
            Icon icon = (Icon)Icon.FromHandle(h).Clone();
            DestroyIcon(h);
            bmp.Dispose();
            return icon;
        }

        static GraphicsPath RoundedRect(Rectangle bounds, int radius)
        {
            GraphicsPath path = new GraphicsPath();
            int d = radius * 2;
            path.AddArc(bounds.X, bounds.Y, d, d, 180, 90);
            path.AddArc(bounds.Right - d, bounds.Y, d, d, 270, 90);
            path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
            path.AddArc(bounds.X, bounds.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }
    }
}
