using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text.Json;
using System.Windows;
using ClassroomWidgets;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using Xunit;

namespace ClassroomWidgetsTests;

public sealed class WebViewRecoveryTests
{
    // Failure modes: List inventories raise idle panels or allocate chrome again;
    // deduplication incorrectly drops changed constraints/theme or a recovered panel.
    [Fact]
    public void ListEditingPreservesPanelPresentation()
        => WithBrowser((host, _) =>
        {
            foreach (var type in new[] { 2, 1, 4, 12 }) Add(host, type);
            var panels = Panels(host);
            var list = panels.First();
            WaitForTextArea(View(list));
            for (var i = 0; i < panels.Count; i++)
                panels[i].SetFrame(new Rect(100 + i * 30, 100 + i * 30, 360, 430));
            list.Activate();
            var handles = panels.Select(p => new System.Windows.Interop.WindowInteropHelper(p).Handle).ToHashSet();
            nint[] Order()
            {
                var result = new List<nint>();
                for (var handle = GetTopWindow(0); handle != 0; handle = GetWindow(handle, 2))
                    if (handles.Contains(handle)) result.Add(handle);
                return result.ToArray();
            }
            var before = Order();
            Assert.Equal(4, before.Length);
            Assert.Equal(new System.Windows.Interop.WindowInteropHelper(list).Handle, before[0]);
            var resources = panels.Select(p => new[] { p.Resources["PanelBackground"], p.Resources["ChromeForeground"], p.Resources["ChromeHover"] }).ToArray();
            foreach (var text in new[] { "A", "AB", "ABC", "ABCD", "ABCDE" })
            {
                EnterText(View(list), text);
                WaitForState(host, text);
                Assert.Equal(before, Order());
                for (var i = 0; i < panels.Count; i++)
                {
                    Assert.Same(resources[i][0], panels[i].Resources["PanelBackground"]);
                    Assert.Same(resources[i][1], panels[i].Resources["ChromeForeground"]);
                    Assert.Same(resources[i][2], panels[i].Resources["ChromeHover"]);
                }
            }
            Log($"#213 five accepted List edits: stable native z-order {string.Join(",", before)}, no replacement chrome brushes");
            Capture("panel-presentation-list.png", View(list));
            var original = Descriptor(list);
            var dark = JsonSerializer.SerializeToElement(new { theme = "dark" });
            list.Apply(original with { Title = "Changed title", MinimumContentSize = new(271, 193),
                MaximumContentSize = new(643, 517), IsResizable = false, AspectRatio = 2, SnapshotPayload = dark });
            Assert.Equal("Changed title", list.Title);
            Assert.Equal("Changed title", list.TitleText.Text);
            Assert.Equal(271, list.MinWidth);
            Assert.Equal(223, list.MinHeight);
            Assert.Equal(643, list.MaxWidth);
            Assert.Equal(547, list.MaxHeight);
            Assert.Equal(ResizeMode.NoResize, list.ResizeMode);
            Assert.NotSame(resources[0][0], list.Resources["PanelBackground"]);
            list.Apply(original with { AspectRatio = 2 });
            var snapped = list.SnapFrame(WindowSnapPreset.LeftHalf, new Rect(0, 0, 1600, 1000))!.Value;
            Assert.InRange(snapped.Width / (snapped.Height - WidgetPanelWindow.ChromeHeight), 1.99, 2.01);
            Assert.Equal(original.Title, list.Title);
            Assert.Equal(double.PositiveInfinity, list.MaxWidth);
            Assert.Equal(ResizeMode.CanResize, list.ResizeMode);
            list.Apply(original);
            list.ApplyPresentationSettings(0.65, true);
            Assert.Equal(0.65, ((System.Windows.Media.SolidColorBrush)list.Resources["PanelBackground"]).Opacity);
            panels.Last().Activate();
            Assert.Equal(new System.Windows.Interop.WindowInteropHelper(panels.Last()).Handle, Order()[0]);
            Complete(host.PerformShortcutAsync(PanelHostMethod.ToggleWidget, 1));
            WpfTestHost.PumpUntil(() => !panels[1].IsVisible, TimeSpan.FromSeconds(15), "hidden Timer");
            Complete(host.PerformShortcutAsync(PanelHostMethod.ShowWidget, 1));
            WpfTestHost.PumpUntil(() => panels[1].IsVisible, TimeSpan.FromSeconds(15), "unhidden Timer");
            list.Hide();
            host.Coordinator.Activate();
            Assert.True(list.IsVisible);
            Complete(host.ReloadWidgetsAsync());
            WpfTestHost.PumpUntil(() => Panels(host).Count == 4 && !ReferenceEquals(Panels(host)[0], list),
                TimeSpan.FromSeconds(30), "replacement panels after reload");
            WaitForListText(View(Panels(host)[0]), "ABCDE");
            Log("#213 changed title/min/max/resize/aspect/theme/opacity apply; explicit raise, hide/show and reload recovery pass");
        });

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern nint GetTopWindow(nint parent);
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern nint GetWindow(nint window, uint command);

    // Failure modes: navigating a browser's closed control never restores the
    // host; a launcher's ready flag hides a crashed renderer; one failed panel
    // checkpoint discards another panel's destructively collected latest edit.
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void BrowserCrashRestoresHostPanelsAndLauncherWithSavedList(bool duringRendererRecovery)
        => WithBrowser((host, launcher) =>
        {
            Add(host, 2);
            var list = Panels(host).Single();
            WaitForTextArea(View(list));
            EnterText(View(list), "Saved before browser crash");
            WaitForState(host, "Saved before browser crash");
            // Let the page's debounce and Chromium's disk commit finish;
            // this scenario kills the browser, not just its renderer.
            WpfTestHost.PumpFor(TimeSpan.FromSeconds(7));
            var browserId = View(host).CoreWebView2.BrowserProcessId;
            var overlappedRecovery = false;
            if (duringRendererRecovery)
            {
                // Keep collection open for the real 900ms checkpoint timeout;
                // healthy acknowledgements can finish within one dispatcher pump.
                Script(View(list), "window.classroomWidgetPanel.takePendingState = () => null;");
                var rendererFailed = false;
                View(host).CoreWebView2.ProcessFailed += (_, args) =>
                {
                    rendererFailed |= args.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited;
                    if (args.ProcessFailedKind != CoreWebView2ProcessFailedKind.BrowserProcessExited) return;
                    overlappedRecovery = Field<bool>(host, "_recoveryInProgress");
                    Log($"D11 BrowserProcessExited during active recovery: {overlappedRecovery}");
                };
                CrashRenderer(View(host));
                WpfTestHost.PumpUntil(() => rendererFailed && Field<bool>(host, "_recoveryInProgress"),
                    TimeSpan.FromSeconds(15), "host collecting checkpoints after renderer failure");
                Log("D11 browser exit injected while renderer recovery is collecting checkpoints");
            }
            Log($"D11 killing owned browser PID {browserId}");
            using (var process = Process.GetProcessById((int)browserId)) process.Kill();
            WpfTestHost.PumpUntil(() => host.IsAvailable && BrowserId(View(host)) is { } id && id != browserId,
                TimeSpan.FromSeconds(30), "a replacement browser and host inventory");
            if (duringRendererRecovery) Assert.True(overlappedRecovery, "Fixture must exercise browser exit during active recovery.");
            WaitForState(host, "Saved before browser crash");
            var restored = Panels(host).Single();
            WaitForListText(View(restored), "Saved before browser crash");
            var suffix = duringRendererRecovery ? "during-recovery" : "idle";
            Capture($"browser-recovered-list-{suffix}.png", View(restored));
            AssertLauncherAddsWidget(host, launcher, $"browser-recovered-launcher-{suffix}.png");
            Log($"D11 recovered browser PID {BrowserId(View(host))}; saved List and launcher add action verified");
        });

    // A real SDK initialization failure must not consume replacement ownership
    // or the collected edit. Persistent failures must stop automatic retries,
    // while the tray's Reload action can retry once the runtime is healthy.
    [Theory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(true, true)]
    public void FailedBrowserReplacementRetriesWithoutLosingCollectedEdit(bool persistent, bool duringReplay)
        => WithBrowser((host, launcher) =>
        {
            Add(host, 2);
            var list = Panels(host).Single();
            WaitForTextArea(View(list));
            EnterText(View(list), "A");
            WaitForState(host, "A");
            Script(View(list), "window.classroomWidgetPanel.receiveSnapshot = () => {};");
            EnterText(View(list), "AB");
            WaitForState(host, "AB");
            WpfTestHost.PumpFor(TimeSpan.FromSeconds(7));
            EnterText(View(list), "ABC");
            Assert.Equal("AB", ListState(host));

            var environmentField = typeof(DashboardWebView).GetField("_environment", BindingFlags.Static | BindingFlags.NonPublic)!;
            var healthyEnvironment = DashboardWebView.Environment;
            // Keep a separate real browser alive. The SDK refuses a controller
            // sharing its profile with incompatible environment options, without
            // the modal startup error produced by an inaccessible profile.
            var occupiedProfile = Path.Combine(DashboardSettings.DataDirectory, "conflicting-runtime");
            using var occupiedView = new WebView2();
            var occupiedWindow = new Window { Content = occupiedView, Left = -32000, Top = -32000, ShowInTaskbar = false, ShowActivated = false };
            occupiedWindow.Show();
            var occupied = CoreWebView2Environment.CreateAsync(userDataFolder: occupiedProfile);
            Complete(occupied);
            Complete(occupiedView.EnsureCoreWebView2Async(occupied.Result));
            var unavailable = CoreWebView2Environment.CreateAsync(userDataFolder: occupiedProfile,
                options: new CoreWebView2EnvironmentOptions { AdditionalBrowserArguments = "--disable-gpu" });
            Complete(unavailable);

            var replacements = 0;
            Exception? initializationFailure = null;
            var hostWindow = Field<Window>(host, "_hostWindow");
            var contentProperty = System.ComponentModel.DependencyPropertyDescriptor.FromProperty(
                System.Windows.Controls.ContentControl.ContentProperty, typeof(Window));
            EventHandler replaced = (_, _) =>
            {
                replacements++;
                Log($"replacement initialization: native host control replacement {replacements}");
                View(host).CoreWebView2InitializationCompleted += (_, args) =>
                {
                    if (args.IsSuccess) return;
                    initializationFailure = args.InitializationException;
                    Log($"replacement initialization: real SDK {initializationFailure.GetType().Name}, HRESULT=0x{initializationFailure.HResult:X8}, persistent={persistent}");
                };
            };
            contentProperty.AddValueChanged(hostWindow, replaced);
            try
            {
                Script(View(list), DelayCheckpointAndTrackConsumedEdit);
                if (duringReplay)
                {
                    var blockReplay = View(host).CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync("""
                        (() => {
                            let host;
                            window.__blockedRecoveryWrites = 0;
                            Object.defineProperty(window, 'classroomPanelHost', {
                                configurable: true,
                                get: () => host,
                                set: value => {
                                    host = value;
                                    if (value) value.applyStateChange = () => {
                                        window.__blockedRecoveryWrites++;
                                        return false;
                                    };
                                }
                            });
                        })()
                        """);
                    Complete(blockReplay);
                }
                var preparation = host.ReloadWidgetsAsync();
                WpfTestHost.PumpUntil(() => SafeBool(View(list), "window.__consumedEdit === 'ABC'"),
                    TimeSpan.FromSeconds(10), "real List collection to consume ABC before browser exit");
                Assert.False(preparation.IsCompleted);
                if (duringReplay)
                {
                    CrashRenderer(View(host));
                    WpfTestHost.PumpUntil(() => SafeBool(View(host), "window.__blockedRecoveryWrites > 0"),
                        TimeSpan.FromSeconds(15), "actual renderer recovery replay awaiting an accepted write");
                    Log("replacement initialization: real renderer recovery has ABC replay pending before the second browser failure");
                }
                environmentField.SetValue(null, unavailable);
                var browserId = View(host).CoreWebView2.BrowserProcessId;
                using (var process = Process.GetProcessById((int)browserId)) process.Kill();
                WpfTestHost.PumpUntil(() => initializationFailure is not null,
                    TimeSpan.FromSeconds(15), "actual replacement controller SDK failure after browser exit");
                Assert.IsType<System.Runtime.InteropServices.COMException>(initializationFailure);
                Complete(preparation);
                Assert.False(host.IsAvailable);
                Assert.Null(View(host).CoreWebView2);
                if (persistent)
                {
                    WpfTestHost.PumpFor(TimeSpan.FromSeconds(5));
                    Assert.InRange(replacements, 2, 3);
                    var attempts = replacements;
                    WpfTestHost.PumpFor(TimeSpan.FromSeconds(2));
                    Assert.Equal(attempts, replacements);
                    Assert.False(host.IsAvailable);
                    var quit = host.PrepareForTerminationAsync();
                    Complete(quit);
                    Assert.False(quit.Result, "A stopped recovery must not report successful quit preparation.");
                    Log($"persistent SDK failure stopped after {attempts} replacements; restoring runtime before manual Reload");
                }
                environmentField.SetValue(null, healthyEnvironment);
                if (persistent) Complete(host.ReloadWidgetsAsync());
                WpfTestHost.PumpUntil(() => host.IsAvailable && BrowserId(View(host)) is { } id && id != browserId,
                    TimeSpan.FromSeconds(30), "host recovery after replacement initialization failed");
                WaitForState(host, "ABC");
                var restored = Panels(host).Single();
                WaitForListText(View(restored), "ABC");
                var suffix = duringReplay ? "overlapped-replay" : persistent ? "manual" : "automatic";
                Capture($"initialization-recovered-list-{suffix}.png", View(restored));
                launcher.Show();
                AssertLauncherAddsWidget(host, launcher, $"initialization-recovered-launcher-{suffix}.png");
                Log($"replacement initialization recovered ABC and launcher action; persistent={persistent}, replay={duringReplay}, replacements={replacements}");
            }
            finally
            {
                environmentField.SetValue(null, healthyEnvironment);
                contentProperty.RemoveValueChanged(hostWindow, replaced);
                occupiedWindow.Hide();
            }
        });

    [Fact]
    public void LauncherRendererCrashRecoversAndReopenedLauncherCanAddWidget()
        => WithBrowser((host, launcher) =>
        {
            var failed = false;
            View(launcher).CoreWebView2.ProcessFailed += (_, args) =>
                failed |= args.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited;
            // Target this page, not an arbitrary renderer PID which may belong
            // to another application. The response can fault when it crashes.
            CrashRenderer(View(launcher));
            WpfTestHost.PumpUntil(() => failed, TimeSpan.FromSeconds(15), "the launcher renderer failure event");
            Log("D12 Page.crash produced RenderProcessExited for the launcher");
            launcher.Hide();
            launcher.Show();
            AssertLauncherAddsWidget(host, launcher, "renderer-recovered-launcher.png");
            Log("D12 reopened launcher added Timer through its actual web bridge");
        });

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void FailedCheckpointPreservesAnotherPanelsLatestQueuedEdit(bool terminating)
        => WithBrowser((host, _) =>
        {
            Add(host, 2);
            var list = Panels(host).Single();
            WaitForTextArea(View(list));
            EnterText(View(list), "A");
            WaitForState(host, "A");
            // Hold acknowledgements while still delivering the first edit to
            // the real host, leaving the second edit genuinely queued locally.
            Script(View(list), "window.classroomWidgetPanel.receiveSnapshot = () => {};");
            EnterText(View(list), "AB");
            WaitForState(host, "AB");
            EnterText(View(list), "ABC");
            WpfTestHost.PumpFor(TimeSpan.FromMilliseconds(100));
            Assert.Equal("AB", ListState(host));
            Add(host, 12);
            var qr = Panels(host).Single(panel => panel != list);
            WpfTestHost.PumpUntil(() => SafeBool(View(qr), "!!window.classroomWidgetPanel"),
                TimeSpan.FromSeconds(15), "QR panel bridge");
            Script(View(qr), "window.classroomWidgetPanel.takePendingState = () => null;");
            Log("D13 pre-reload: host AB, List textarea ABC, QR checkpoint intentionally absent");
            if (terminating)
            {
                var preparation = host.PrepareForTerminationAsync();
                Complete(preparation);
                Assert.False(preparation.Result);
            }
            else Complete(host.ReloadWidgetsAsync());
            WaitForState(host, "ABC");
            var restored = Panels(host).Single(panel => Descriptor(panel).SnapshotPayload.GetProperty("widgetType").GetInt32() == 2);
            WaitForListText(View(restored), "ABC");
            Capture($"failed-checkpoint-preserved-list-{(terminating ? "quit" : "reload")}.png", View(restored));
            Log($"D13 refused {(terminating ? "quit" : "reload")} preserved ABC in both host inventory and rendered List");
        });

    // Failure modes: a native deadline shorter than a slow panel's answer
    // discards the edit the page already handed over (900 ms per panel, 2 s
    // for quit); quit then reports failure and the app exits without it.
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void SlowPanelKeepsLatestQueuedEdit(bool terminating)
        => WithBrowser((host, _) =>
        {
            Add(host, 2);
            var list = Panels(host).Single();
            WaitForTextArea(View(list));
            EnterText(View(list), "A");
            WaitForState(host, "A");
            Script(View(list), "window.classroomWidgetPanel.receiveSnapshot = () => {};");
            EnterText(View(list), "AB");
            WaitForState(host, "AB");
            EnterText(View(list), "ABC");
            WpfTestHost.PumpFor(TimeSpan.FromMilliseconds(100));
            Assert.Equal("AB", ListState(host));
            // Keep the real page busy for 2.5 s before it hands over ABC.
            Script(View(list), """
                (() => {
                    const take = window.classroomWidgetPanel.takePendingState;
                    window.classroomWidgetPanel.takePendingState = () => {
                        const start = Date.now();
                        while (Date.now() - start < 2500) {}
                        return take();
                    };
                })()
                """);
            var started = DateTime.UtcNow;
            if (terminating)
            {
                var quit = host.PrepareForTerminationAsync();
                Complete(quit);
                Log($"slow panel quit: ready={quit.Result} after {(DateTime.UtcNow - started).TotalSeconds:F2}s");
                Assert.True(quit.Result, "A slow but healthy panel must not make quit drop its edit");
                WaitForHostStorage(host, "ABC");
            }
            else
            {
                Complete(host.ReloadWidgetsAsync());
                WaitForState(host, "ABC");
                var restored = Panels(host).Single();
                WaitForListText(View(restored), "ABC");
            }
            Log($"slow panel {(terminating ? "quit" : "reload")}: ABC kept");
        });

    // Failure mode: a host inventory published while panels are still handing
    // over edits clears the reload guard, so a second quit collects nothing and
    // exits while the first collection still holds the edit.
    [Fact]
    public void HostUpdateDuringSlowReloadDoesNotStartSecondQuit()
        => WithBrowser((host, _) =>
        {
            Add(host, 2);
            var list = Panels(host).Single();
            WaitForTextArea(View(list));
            Script(View(list), "window.classroomWidgetPanel.receiveSnapshot = () => {};");
            // Hold the host's inventories so the one for A arrives mid-reload.
            Script(View(host), """
                (() => {
                    const post = window.chrome.webview.postMessage.bind(window.chrome.webview);
                    window.__heldInventories = [];
                    window.chrome.webview.postMessage = message => {
                        if (message?.type === 'widget-panels-changed') window.__heldInventories.push(message);
                        else post(message);
                    };
                    window.__releaseInventories = () => {
                        window.chrome.webview.postMessage = post;
                        window.__heldInventories.splice(0).forEach(post);
                    };
                })()
                """);
            EnterText(View(list), "A");
            WpfTestHost.PumpUntil(() => SafeBool(View(host), "window.__heldInventories.length > 0"),
                TimeSpan.FromSeconds(15), "host to apply A");
            EnterText(View(list), "AB");
            // Within the 900 ms budget, but long enough for the inventory to land first.
            Script(View(list), """
                (() => {
                    const post = window.chrome.webview.postMessage.bind(window.chrome.webview);
                    window.chrome.webview.postMessage = message => {
                        if (message.type === 'panel-writes-checkpoint') setTimeout(() => post(message), 800);
                        else post(message);
                    };
                })()
                """);
            var revision = Field<WidgetPanelInventory>(host.Coordinator, "_lastInventory").Revision;
            var reload = host.ReloadWidgetsAsync();
            WpfTestHost.PumpFor(TimeSpan.FromMilliseconds(200));
            Script(View(host), "window.__releaseInventories()");
            WpfTestHost.PumpUntil(() => Field<WidgetPanelInventory>(host.Coordinator, "_lastInventory").Revision > revision,
                TimeSpan.FromSeconds(5), "the held inventory to reach native");
            Assert.False(reload.IsCompleted, "The inventory must land while the reload is still collecting edits");
            Assert.True(Field<bool>(host, "_reloadInProgress"), "A host update must not end a reload that is still collecting edits");
            var quit = host.PrepareForTerminationAsync();
            Complete(quit);
            Log($"host update mid-reload: second quit ready={quit.Result}, reload done={reload.IsCompleted}");
            Assert.False(quit.Result, "Quit must not proceed while a reload is still collecting edits");
            Complete(reload);
            WaitForState(host, "AB");
            WaitForListText(View(Panels(host).Single()), "AB");
            Log("host update mid-reload: AB kept in host and rendered List");
        });

    // A failure must not dispose a panel while another operation is consuming
    // its edit. Browser exit also removes the checkpoint sender, so a valid
    // returned edit must survive even when that checkpoint cannot arrive.
    [Theory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(true, true)]
    public void HostFailureDuringUserPreparationPreservesConsumedEdit(bool terminating, bool browserExit)
        => WithBrowser((host, launcher) =>
        {
            Add(host, 2);
            var list = Panels(host).Single();
            WaitForTextArea(View(list));
            EnterText(View(list), "A");
            WaitForState(host, "A");
            Script(View(list), "window.classroomWidgetPanel.receiveSnapshot = () => {};");
            EnterText(View(list), "AB");
            WaitForState(host, "AB");
            // Persist the old host value before a real process crash. ABC is
            // deliberately still queued in the actual List, not in the host.
            WpfTestHost.PumpFor(TimeSpan.FromSeconds(7));
            EnterText(View(list), "ABC");
            Assert.Equal("AB", ListState(host));
            Script(View(list), DelayCheckpointAndTrackConsumedEdit);
            var oldInstance = Field<WidgetPanelInventory>(host.Coordinator, "_lastInventory").HostInstanceId;
            var browserId = View(host).CoreWebView2.BrowserProcessId;
            var failedDuringPreparation = false;
            View(host).CoreWebView2.ProcessFailed += (_, args) =>
            {
                var expected = browserExit ? CoreWebView2ProcessFailedKind.BrowserProcessExited
                    : CoreWebView2ProcessFailedKind.RenderProcessExited;
                if (args.ProcessFailedKind != expected) return;
                failedDuringPreparation = Field<bool>(host, "_reloadInProgress");
                Log($"preparation race {terminating}/{browserExit}: {expected}, preparation active={failedDuringPreparation}");
            };
            Task<bool>? quit = terminating ? host.PrepareForTerminationAsync() : null;
            var preparation = (Task?)quit ?? host.ReloadWidgetsAsync();
            WpfTestHost.PumpUntil(() => SafeBool(View(list), "window.__consumedEdit === 'ABC'"),
                TimeSpan.FromSeconds(10), "real destructive List collection to return ABC");
            Assert.False(preparation.IsCompleted, "Failure must overlap pending preparation.");
            Assert.False(Field<TaskCompletionSource>(list, "_writesCheckpoint").Task.IsCompleted,
                "Fixture must withhold the checkpoint until after failure injection.");
            Log($"preparation race {terminating}/{browserExit}: host AB, consumed ABC, checkpoint pending");
            if (browserExit)
            {
                using var process = Process.GetProcessById((int)browserId);
                process.Kill();
            }
            else
            {
                CrashRenderer(View(host));
            }
            WpfTestHost.PumpUntil(() => failedDuringPreparation, TimeSpan.FromSeconds(15), "actual host failure during preparation");
            Complete(preparation);
            if (quit is not null) Assert.False(quit.Result, "Interrupted quit preparation must not report success.");
            WpfTestHost.PumpUntil(() => host.IsAvailable && Panels(host).Count == 1
                && Field<WidgetPanelInventory>(host.Coordinator, "_lastInventory").HostInstanceId != oldInstance,
                TimeSpan.FromSeconds(30), "replacement host after interrupted preparation");
            WaitForState(host, "ABC");
            var restored = Panels(host).Single();
            WaitForListText(View(restored), "ABC");
            Capture($"preparation-race-{(terminating ? "quit" : "reload")}-{(browserExit ? "browser" : "renderer")}.png", View(restored));
            Log($"preparation race {terminating}/{browserExit}: recovered ABC in host and rendered List");
        });

    private static void WithBrowser(Action<WidgetHostController, LauncherWindow> scenario)
    {
        var original = DashboardSettings.DataDirectory;
        var directory = Path.Combine(Path.GetTempPath(), "ClassroomWidgetsBrowserTests", Guid.NewGuid().ToString("N"));
        DashboardSettings.UseDataDirectory(directory);
        WpfTestHost.Run(() =>
        {
            typeof(DashboardWebView).GetField("_environment", BindingFlags.Static | BindingFlags.NonPublic)!.SetValue(null, null);
            var settings = new DashboardSettings();
            var host = new WidgetHostController(settings);
            // Like App: return from WebMessageReceived before awaiting its
            // host operation, rather than re-entering WebView2's event loop.
            var launcher = new LauncherWindow(type => _ = host.AddWidgetAsync(type), () => { });
            try
            {
                Complete(host.StartAsync());
                WpfTestHost.PumpUntil(() => host.IsAvailable, TimeSpan.FromSeconds(30), "the real teacher host inventory");
                launcher.Show();
                WaitForLauncher(launcher);
                Log($"fixture: {App.AppVersion}, browser PID {BrowserId(View(host))}, profile {directory}");
                scenario(host, launcher);
            }
            finally
            {
                host.Coordinator.Deactivate();
                View(host).Dispose();
                View(launcher).Dispose();
                Field<Window>(host, "_hostWindow").Hide();
                Field<Window>(launcher, "_window").Hide();
                WpfTestHost.PumpFor(TimeSpan.FromMilliseconds(300));
                DashboardSettings.UseDataDirectory(original);
            }
        });
        // Keep a failed run's isolated profile for diagnosis. No real user
        // profile is touched; the browser may release its files asynchronously.
    }

    private static void Add(WidgetHostController host, int type)
    {
        var count = Panels(host).Count;
        Complete(host.AddWidgetAsync(type));
        WpfTestHost.PumpUntil(() => Panels(host).Count == count + 1, TimeSpan.FromSeconds(15), "new native widget panel");
    }

    private static void AssertLauncherAddsWidget(WidgetHostController host, LauncherWindow launcher, string captureName)
    {
        WaitForLauncher(launcher);
        WpfTestHost.PumpUntil(() => host.IsAvailable, TimeSpan.FromSeconds(30), "host after renderer recovery");
        // The actual add action closes the launcher; capture it while visible.
        Capture(captureName, View(launcher));
        var count = Panels(host).Count;
        Assert.True(Script(View(launcher), "(() => { const b = [...document.querySelectorAll('button')].find(b => /Timer/.test(b.textContent)); if (!b) return false; b.click(); return true; })()").GetBoolean());
        WpfTestHost.PumpUntil(() => Panels(host).Count == count + 1, TimeSpan.FromSeconds(15), "launcher to add Timer through the host");
    }

    private static void WaitForLauncher(LauncherWindow launcher)
        => WpfTestHost.PumpUntil(() => SafeBool(View(launcher), "document.querySelector('h1')?.textContent === 'Add a widget'"),
            TimeSpan.FromSeconds(30), "live launcher content");

    private static void WaitForTextArea(WebView2 view)
        => WpfTestHost.PumpUntil(() => SafeBool(view, "!!document.querySelector('textarea')"),
            TimeSpan.FromSeconds(15), "List textarea");

    private static void WaitForListText(WebView2 view, string text)
        => WpfTestHost.PumpUntil(() => SafeBool(view,
            $"[...document.querySelectorAll('textarea')].some(t => t.value === {JsonSerializer.Serialize(text)}) || [...document.querySelectorAll('div')].some(d => d.childElementCount === 0 && d.textContent === {JsonSerializer.Serialize(text)})"),
            TimeSpan.FromSeconds(15), $"rendered List text {text}");

    private static void EnterText(WebView2 view, string text)
    {
        Script(view, $"(() => {{ const t = document.querySelector('textarea'); t.focus(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, {JsonSerializer.Serialize(text)}); t.dispatchEvent(new Event('input', {{bubbles:true}})); }})()");
        WpfTestHost.DoEvents();
        Assert.Equal(text, Script(view, "document.querySelector('textarea').value").GetString());
    }

    private static void WaitForState(WidgetHostController host, string text)
        => WpfTestHost.PumpUntil(() => ListState(host) == text, TimeSpan.FromSeconds(15), $"host List state {text}");

    // Panels are closed after a successful quit, so read the host's own storage.
    private static void WaitForHostStorage(WidgetHostController host, string text)
        => WpfTestHost.PumpUntil(() => SafeBool(View(host),
            $"Object.values(localStorage).some(v => v.includes(JSON.stringify({JsonSerializer.Serialize(text)})))"),
            TimeSpan.FromSeconds(15), $"host storage {text}");

    private static string? ListState(WidgetHostController host)
    {
        var list = Panels(host).Select(Descriptor).FirstOrDefault(d => d.SnapshotPayload.GetProperty("widgetType").GetInt32() == 2);
        if (list is null || !list.SnapshotPayload.TryGetProperty("state", out var state) || state.ValueKind != JsonValueKind.Object) return null;
        return state.TryGetProperty("inputs", out var inputs) && inputs.GetArrayLength() > 0 ? inputs[0].GetString() : null;
    }

    private static bool SafeBool(WebView2 view, string script)
    {
        try { return Script(view, script).ValueKind == JsonValueKind.True; }
        catch (Exception error) when (error is InvalidOperationException or System.Runtime.InteropServices.COMException or NullReferenceException) { return false; }
    }

    private static uint? BrowserId(WebView2 view)
    {
        try { return view.CoreWebView2?.BrowserProcessId; }
        catch (InvalidOperationException) { return null; }
    }

    // Delays the panel's writes checkpoint by 600 ms and records the edit takePendingState consumed.
    private const string DelayCheckpointAndTrackConsumedEdit = """
        (() => {
            const post = window.chrome.webview.postMessage.bind(window.chrome.webview);
            window.chrome.webview.postMessage = message => {
                if (message.type === 'panel-writes-checkpoint') setTimeout(() => post(message), 600);
                else post(message);
            };
            const take = window.classroomWidgetPanel.takePendingState;
            window.classroomWidgetPanel.takePendingState = () => {
                const change = take();
                window.__consumedEdit = change?.state?.inputs?.[0];
                return change;
            };
        })()
        """;

    // The DevTools response can fault when the renderer crashes.
    private static void CrashRenderer(WebView2 view)
    {
        var crash = view.CoreWebView2.CallDevToolsProtocolMethodAsync("Page.crash", "{}");
        _ = crash.ContinueWith(task => _ = task.Exception, TaskContinuationOptions.OnlyOnFaulted);
    }

    private static JsonElement Script(WebView2 view, string script)
    {
        var task = view.CoreWebView2.ExecuteScriptAsync(script);
        Complete(task);
        using var document = JsonDocument.Parse(task.Result);
        return document.RootElement.Clone();
    }

    private static void Complete(Task task)
    {
        WpfTestHost.PumpUntil(() => task.IsCompleted, TimeSpan.FromSeconds(30), "native asynchronous operation");
        task.GetAwaiter().GetResult();
    }

    private static WebView2 View(object owner) => owner is WidgetPanelWindow panel ? panel.WebView : Field<WebView2>(owner, "_webView");
    private static WidgetPanelDescriptor Descriptor(WidgetPanelWindow panel) => Field<WidgetPanelDescriptor>(panel, "_descriptor");
    private static List<WidgetPanelWindow> Panels(WidgetHostController host) => NativeMovementTests.Panels(host);
    private static T Field<T>(object owner, string name) => NativeMovementTests.Field<T>(owner, name);

    private static void Capture(string name, WebView2 view)
    {
        var directory = Environment.GetEnvironmentVariable("CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR");
        if (string.IsNullOrEmpty(directory)) return;
        Directory.CreateDirectory(directory);
        using var stream = File.Create(Path.Combine(directory, name));
        Complete(view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream));
    }

    private static void Log(string message)
    {
        var line = $"{DateTime.UtcNow:O} {message}";
        Console.WriteLine(line);
        var directory = Environment.GetEnvironmentVariable("CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR");
        if (string.IsNullOrEmpty(directory)) return;
        Directory.CreateDirectory(directory);
        File.AppendAllText(Path.Combine(directory, "webview-recovery.log"), line + Environment.NewLine);
    }
}
