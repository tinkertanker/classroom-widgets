using System.ComponentModel;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;

namespace ClassroomWidgets;

/// <summary>
/// A borderless always-on-top window presenting exactly one compact widget.
/// The chrome strip (title, add, arrange, close) is revealed while the pointer
/// is over the window and fades out shortly after it leaves.
/// </summary>
public partial class WidgetPanelWindow : Window
{
    public const double ChromeHeight = 30;

    private static readonly Color LightBackground = Color.FromRgb(0xF5, 0xF5, 0xF7);
    private static readonly Color DarkBackground = Color.FromRgb(0x1E, 0x1F, 0x24);
    private static readonly Color LightForeground = Color.FromRgb(0x1F, 0x29, 0x33);
    private static readonly Color DarkForeground = Color.FromRgb(0xE6, 0xE8, 0xEC);
    private static readonly SolidColorBrush LightForegroundBrush = Frozen(LightForeground);
    private static readonly SolidColorBrush DarkForegroundBrush = Frozen(DarkForeground);
    private static readonly SolidColorBrush LightHoverBrush = Frozen(Color.FromArgb(0x22, 0x00, 0x00, 0x00));
    private static readonly SolidColorBrush DarkHoverBrush = Frozen(Color.FromArgb(0x33, 0xFF, 0xFF, 0xFF));

    // Unset only while this is a spare panel that no widget has adopted yet.
    private WidgetPanelDescriptor _descriptor = null!;
    private bool _adopted;
    private double _backgroundOpacity;
    private readonly DashboardSettings _settings;
    private bool _isDark;
    // What the chrome resources were last built from. Every inventory
    // re-applies the descriptor, so only swap brushes when these change (#213).
    private bool? _appliedChromeIsDark;
    private (bool IsDark, double Opacity)? _appliedPanelBackground;
    private readonly DispatcherTimer _hoverTimer;
    private readonly DispatcherTimer _frameTimer;
    private DateTime _pointerLeftAt = DateTime.MinValue;
    private bool _chromeVisible;
    private bool _webReady;
    private bool _panelReady;
    private bool _closingPermanently;
    private bool _programmaticFrameChange;
    private int? _lastPushedRevision;
    private int? _lastPushedStateRevision;
    private TaskCompletionSource? _writesCheckpoint;

    public event Action<WidgetPanelStateChange>? PanelStateChanged;
    public event Action<JsonElement>? RandomiserListChanged;
    public event Action<string>? RemovalRequested;
    public event Action<int>? WidgetCreationRequested;
    public event Action? DisplayPreviewRequested;
    public event Action<WidgetPanelLayout>? LayoutRequested;
    public event Action<WindowSnapPreset>? SnapRequested;
    public event Action<string, Rect>? FrameChanged;
    public event Action? OpenSettingsRequested;

    public Func<bool> HasMultipleVisiblePanels { get; set; } = () => false;

    public string WidgetId => _descriptor.Id;
    public bool IsResizable => _descriptor.IsResizable;
    public bool IsHidden => _descriptor.Hidden;
    public Rect CurrentFrame => new(Left, Top, ActualWidth > 0 ? ActualWidth : Width, ActualHeight > 0 ? ActualHeight : Height);
    public Size PreferredFrameSize
    {
        get
        {
            var content = _descriptor.PreferredContentSize.Clamped();
            return new Size(content.Width, content.Height + ChromeHeight);
        }
    }

    /// <summary>
    /// With no descriptor, this is a spare panel: shown off-screen, it starts
    /// WebView2 and loads the panel page, and <see cref="Adopt"/> later gives it
    /// the next widget to open, which then skips both.
    /// </summary>
    public WidgetPanelWindow(WidgetPanelDescriptor? descriptor, double backgroundOpacity, bool alwaysOnTop, DashboardSettings settings)
    {
        _backgroundOpacity = Math.Clamp(backgroundOpacity, 0, 1);
        _settings = settings;
        InitializeComponent();
        Topmost = alwaysOnTop;
        if (descriptor is not null)
        {
            Adopt(descriptor);
        }
        else
        {
            var staging = WebViewStaging.CreateWindow(Title, 350, 445);
            (Left, Top, Width, Height) = (staging.Left, staging.Top, staging.Width, staging.Height);
        }
        UpdateVolumeButton();

        _hoverTimer = new DispatcherTimer(DispatcherPriority.Background) { Interval = TimeSpan.FromMilliseconds(120) };
        _hoverTimer.Tick += (_, _) => UpdateChromeForPointer();
        _frameTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(400) };
        _frameTimer.Tick += (_, _) =>
        {
            _frameTimer.Stop();
            FrameChanged?.Invoke(WidgetId, CurrentFrame);
        };

        LocationChanged += (_, _) => NoteFrameChange();
        SizeChanged += (_, _) => NoteFrameChange();
        SourceInitialized += (_, _) =>
        {
            var handle = new WindowInteropHelper(this).Handle;
            var source = HwndSource.FromHwnd(handle);
            source?.AddHook(WindowProc);
            if (source?.CompositionTarget is { } target) target.BackgroundColor = Colors.Transparent;
            EnableCompositedTransparency(handle);
            if (!_adopted) SetToolWindow(handle, true);
        };
        Loaded += async (_, _) => await InitializeWebViewAsync();
        if (PerfLog.Enabled) ContentRendered += (_, _) => PerfMark("panel.rendered");
    }

    private void PerfMark(string name) => PerfLog.Mark(name, _adopted ? WidgetId : "spare", _adopted ? _descriptor.PerfWidgetType : null);

    /// <summary>Gives a spare panel its widget; the page binds to the first snapshot.</summary>
    public void Adopt(WidgetPanelDescriptor descriptor)
    {
        _descriptor = descriptor;
        _adopted = true;
        var handle = new WindowInteropHelper(this).Handle;
        if (handle != IntPtr.Zero)
        {
            // Only a spare has a native window before it is adopted.
            SetToolWindow(handle, false);
            PerfMark("panel.spare");
        }
        ApplyDescriptorPresentation();
        PushSnapshot(force: true);
    }

    public void ShowPanel()
    {
        if (_closingPermanently || _descriptor.Hidden) return;
        if (!IsVisible)
        {
            PerfMark("panel.show");
            Show();
        }
        _hoverTimer.Start();
    }

    public void HidePanel()
    {
        _hoverTimer.Stop();
        if (IsVisible) Hide();
    }

    public void ClosePermanently()
    {
        _closingPermanently = true;
        _hoverTimer.Stop();
        _frameTimer.Stop();
        Close();
    }

    public void Apply(WidgetPanelDescriptor descriptor)
    {
        _descriptor = descriptor;
        ApplyDescriptorPresentation();
        PushSnapshot();
    }

    public void ApplyPresentationSettings(double backgroundOpacity, bool alwaysOnTop)
    {
        var next = Math.Clamp(backgroundOpacity, 0, 1);
        var opacityChanged = _backgroundOpacity != next;
        _backgroundOpacity = next;
        Topmost = alwaysOnTop;
        // Native shortener preferences outrank anything a panel cached, so
        // republish them on every settings change, like macOS does.
        ApplyShortenerSettings();
        ApplyAudioSettings();
        UpdateVolumeButton();
        if (!opacityChanged) return;
        ApplyPanelBackground();
        ApplyWebPresentation();
    }

    public void SetWidgetCreationOptions(IReadOnlyList<CompactWidgetOption> options)
    {
        AddMenu.Items.Clear();
        var display = new MenuItem { Header = CompactWidgetMenu.DisplayLabel };
        display.Click += (_, _) => DisplayPreviewRequested?.Invoke();
        AddMenu.Items.Add(display);
        foreach (var (option, separatorBefore) in CompactWidgetMenu.Entries(options))
        {
            if (separatorBefore) AddMenu.Items.Add(new Separator());
            var item = new MenuItem { Header = CompactWidgetMenu.Label(option) };
            item.Click += (_, _) => WidgetCreationRequested?.Invoke(option.WidgetType);
            AddMenu.Items.Add(item);
        }
        AddButton.IsEnabled = true;
    }

    public void SetFrame(Rect frame, bool initializing = false)
    {
        _programmaticFrameChange = true;
        try
        {
            Left = frame.X;
            Top = frame.Y;
            Width = Math.Max(frame.Width, MinWidth);
            Height = Math.Max(frame.Height, MinHeight);
        }
        finally
        {
            _programmaticFrameChange = false;
        }
        if (initializing) _frameTimer.Stop();
    }

    /// <summary>
    /// Frame (DIPs) for a position preset on <paramref name="workArea"/>: resizable widgets
    /// fill the region within their size limits and web aspect ratio; fixed-size ones only move.
    /// </summary>
    public Rect? SnapFrame(WindowSnapPreset preset, Rect workArea)
    {
        var chrome = new Size(0, ChromeHeight);
        var current = CurrentFrame;
        if (!_descriptor.IsResizable)
        {
            var size = PreferredFrameSize;
            return WindowSnapGeometry.Frame(preset, workArea, null, chrome, size, size, current, 12);
        }
        double? aspect = _descriptor.AspectRatio is { } ratio && double.IsFinite(ratio) && ratio > 0 ? ratio : null;
        Size? maximum = double.IsFinite(MaxWidth) && double.IsFinite(MaxHeight) ? new Size(MaxWidth, MaxHeight) : null;
        return WindowSnapGeometry.Frame(preset, workArea, aspect, chrome, new Size(MinWidth, MinHeight), maximum, current, 12);
    }

    public Rect DefaultFrame()
    {
        var workArea = ScreenGeometry.PrimaryWorkArea();
        var size = PreferredFrameSize;
        var width = Math.Min(size.Width, workArea.Width);
        var height = Math.Min(size.Height, workArea.Height);
        return new Rect(workArea.X + (workArea.Width - width) / 2, workArea.Y + (workArea.Height - height) / 2, width, height);
    }

    protected override void OnClosing(CancelEventArgs args)
    {
        if (_closingPermanently || !_adopted)
        {
            base.OnClosing(args);
            return;
        }
        args.Cancel = true;
        HidePanel();
        RemovalRequested?.Invoke(WidgetId);
    }

    protected override void OnClosed(EventArgs args)
    {
        _hoverTimer.Stop();
        _frameTimer.Stop();
        WebView.Dispose();
        base.OnClosed(args);
    }

    private void ApplyDescriptorPresentation()
    {
        if (Title != _descriptor.Title) Title = _descriptor.Title;
        if (TitleText.Text != _descriptor.Title) TitleText.Text = _descriptor.Title;

        var minimum = _descriptor.MinimumContentSize.Clamped();
        var minHeight = minimum.Height + ChromeHeight;
        var maximum = _descriptor.MaximumContentSize;
        var maxWidth = maximum is { } widthLimit ? Math.Max(widthLimit.Width, minimum.Width) : double.PositiveInfinity;
        var maxHeight = maximum is { } heightLimit ? Math.Max(heightLimit.Height + ChromeHeight, minHeight) : double.PositiveInfinity;
        if (MinWidth != minimum.Width) MinWidth = minimum.Width;
        if (MinHeight != minHeight) MinHeight = minHeight;
        if (MaxWidth != maxWidth) MaxWidth = maxWidth;
        if (MaxHeight != maxHeight) MaxHeight = maxHeight;
        var resizeMode = _descriptor.IsResizable ? ResizeMode.CanResize : ResizeMode.NoResize;
        if (ResizeMode != resizeMode) ResizeMode = resizeMode;

        var isDark = _descriptor.SnapshotPayload.TryGetProperty("theme", out var theme) && theme.GetString() == "dark";
        _isDark = isDark;
        ApplyPanelBackground();
        if (_appliedChromeIsDark == isDark) return;
        _appliedChromeIsDark = isDark;
        Resources["ChromeForeground"] = isDark ? DarkForegroundBrush : LightForegroundBrush;
        Resources["ChromeHover"] = isDark ? DarkHoverBrush : LightHoverBrush;
    }

    private void ApplyPanelBackground()
    {
        var next = (_isDark, _backgroundOpacity);
        if (_appliedPanelBackground == next) return;
        _appliedPanelBackground = next;
        var brush = new SolidColorBrush(_isDark ? DarkBackground : LightBackground) { Opacity = _backgroundOpacity };
        brush.Freeze();
        Resources["PanelBackground"] = brush;
    }

    private static SolidColorBrush Frozen(Color color)
    {
        var brush = new SolidColorBrush(color);
        brush.Freeze();
        return brush;
    }

    private void NoteFrameChange()
    {
        if (_programmaticFrameChange || _closingPermanently || !IsLoaded || !_adopted) return;
        _frameTimer.Stop();
        _frameTimer.Start();
    }
}
