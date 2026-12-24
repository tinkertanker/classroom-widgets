using System.ComponentModel;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Windows;
using ClassroomWidgets;
using Xunit;

namespace ClassroomWidgetsTests;

public sealed class UpdateControllerTests
{
    private const string ReleasePage = "https://example.invalid/releases/v99.0.0";

    [Fact]
    public async Task ManualCheckDuringTheStartupCheckStillAnswersTheClick()
    {
        var network = new ReleaseHandler("v0.0.1");
        var messages = new List<string>();
        var updates = new UpdateController(() => Task.CompletedTask, network, (text, title, _, _) =>
        {
            messages.Add(title);
            return MessageBoxResult.OK;
        });

        var startup = updates.CheckAsync();
        var manual = updates.CheckAsync(manual: true);
        network.Release();
        await Task.WhenAll(startup, manual);

        Assert.Equal(new[] { "Classroom Widgets is up to date" }, messages);
        Assert.Equal(1, network.Requests);
    }

    [Fact]
    public async Task BrowserFailureIsNotReportedAsAFailedInstall()
    {
        var network = new ReleaseHandler("v99.0.0");
        network.Release();
        var messages = new List<string>();
        var updates = new UpdateController(
            () => Task.CompletedTask,
            network,
            (text, _, _, _) =>
            {
                messages.Add(text);
                return MessageBoxResult.OK;
            },
            _ => throw new Win32Exception("No browser is registered"));

        await updates.CheckAsync(manual: true);

        Assert.Equal(2, messages.Count);
        Assert.Contains("is not attached yet", messages[0]);
        Assert.DoesNotContain("could not be installed", messages[1]);
        Assert.Contains(ReleasePage, messages[1]);
    }

    /// <summary>Answers the release API with a release that has no assets, once released.</summary>
    private sealed class ReleaseHandler(string tag) : HttpMessageHandler
    {
        private readonly TaskCompletionSource _released = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public int Requests { get; private set; }
        public void Release() => _released.TrySetResult();

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests++;
            await _released.Task;
            var body = $$"""{"tag_name":"{{tag}}","html_url":"{{ReleasePage}}","assets":[]}""";
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        }
    }
}

public sealed class WindowsInstallationTests
{
    [Fact]
    public void RecognizesCustomInstallerDirectory()
    {
        var directory = Path.Combine(Path.GetTempPath(), "Classroom Widgets Custom");

        Assert.True(WindowsInstallation.MatchesInstallLocation(directory, directory + Path.DirectorySeparatorChar));
    }

    [Fact]
    public void RejectsPortableDirectoryBesideInstallation()
    {
        var installed = Path.Combine(Path.GetTempPath(), "Classroom Widgets");
        var portable = Path.Combine(Path.GetTempPath(), "Classroom Widgets Portable");

        Assert.False(WindowsInstallation.MatchesInstallLocation(portable, installed));
        Assert.False(WindowsInstallation.MatchesInstallLocation(portable, null));
    }
}

public sealed class DashboardSettingsTests
{
    [Theory]
    [InlineData("\"C:\\Apps\\ClassroomWidgets.exe\" --background", true)]
    [InlineData("\"C:\\Apps\\ClassroomWidgets.exe\" --background --other", true)]
    [InlineData("\"C:\\Apps\\--background\\ClassroomWidgets.exe\"", false)]
    [InlineData("\"C:\\Apps\\ClassroomWidgets.exe\" --backgrounding", false)]
    public void DetectsBackgroundAsAnExactArgument(string command, bool expected)
    {
        Assert.Equal(expected, DashboardSettings.HasBackgroundArgument(command));
    }
}
