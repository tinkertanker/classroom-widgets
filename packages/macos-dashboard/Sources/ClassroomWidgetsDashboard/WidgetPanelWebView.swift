import AppKit
import WebKit

@MainActor
final class WidgetPanelWebViewFactory: NSObject, WKNavigationDelegate {
    typealias WebContext = (webView: WKWebView, messageHandler: WidgetPanelScriptMessageHandler)

    /// A hidden web view with the panel page loaded but no widget yet. The next
    /// panel adopts it, so opening a widget does not wait for a WebContent
    /// process and the panel page to start.
    private var spare: WebContext?
    private var spareTask: Task<Void, Never>?
    /// Kept so a spare whose WebContent process the system ends is replaced.
    private var spareOpacity: (@MainActor () -> Double)?

    static func panelURL(widgetID: String?, backgroundOpacity: Double) -> URL? {
        var components = URLComponents()
        components.scheme = dashboardURLScheme
        components.host = "app"
        components.path = "/"
        components.queryItems = [URLQueryItem(name: "surface", value: "widget-panel")]
            + (widgetID.map { [URLQueryItem(name: "widgetId", value: $0)] } ?? [])
            + [URLQueryItem(name: "backgroundOpacity", value: String(backgroundOpacity))]
        return components.url
    }

    /// Hands over the spare, if there is one, for `widgetID` to adopt.
    func takeSpare(widgetID: String) -> WebContext? {
        guard let spare else { return nil }
        self.spare = nil
        spare.webView.navigationDelegate = nil
        spare.messageHandler.adopt(widgetID: widgetID)
        return spare
    }

    /// Prepares the next spare a moment later, off the path of the panel that
    /// was just opened.
    func scheduleSpare(backgroundOpacity: @escaping @MainActor () -> Double) {
        spareOpacity = backgroundOpacity
        guard spare == nil, spareTask == nil else { return }
        spareTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            guard let self, !Task.isCancelled else { return }
            self.spareTask = nil
            guard self.spare == nil,
                  let url = Self.panelURL(widgetID: nil, backgroundOpacity: backgroundOpacity())
            else { return }
            let context = self.makeWebView(widgetID: nil)
            context.webView.navigationDelegate = self
            context.webView.load(URLRequest(url: url))
            self.spare = context
        }
    }

    func discardSpare() {
        spareTask?.cancel()
        spareTask = nil
        guard let spare else { return }
        self.spare = nil
        spare.webView.navigationDelegate = nil
        spare.webView.stopLoading()
        spare.webView.configuration.userContentController.removeScriptMessageHandler(forName: "classroomWidgetPanel")
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard spare?.webView === webView, let spareOpacity else { return }
        discardSpare()
        scheduleSpare(backgroundOpacity: spareOpacity)
    }

    func makeWebView(widgetID: String?) -> WebContext {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.processPool = DashboardWebKitShared.panelProcessPool
        configuration.allowsAirPlayForMediaPlayback = false
        configuration.setURLSchemeHandler(DashboardWebKitShared.schemeHandler, forURLScheme: dashboardURLScheme)

        let userContentController = WKUserContentController()
        userContentController.addUserScript(WKUserScript(
            source: DesktopHostScripts.macosFlag + DashboardAudioSettings.script(),
            injectionTime: .atDocumentStart,
            forMainFrameOnly: false
        ))
        let messageHandler = WidgetPanelScriptMessageHandler(widgetID: widgetID)
        userContentController.add(messageHandler, name: "classroomWidgetPanel")
        let perfHandler = PerfProbe.install(in: userContentController, surface: "widget-panel", id: widgetID)
        messageHandler.onAdopt = { perfHandler?.id = $0 }
        configuration.userContentController = userContentController

        let webView = WKWebView(frame: .zero, configuration: configuration)
        ClassroomWebViewTuning.apply(to: webView)
        webView.setValue(false, forKey: "drawsBackground")
        return (webView, messageHandler)
    }
}

@MainActor
final class WidgetPanelScriptMessageHandler: NSObject, WKScriptMessageHandler {
    var onReady: (@MainActor () -> Void)?
    var onContentReady: (@MainActor () -> Void)?
    var onStateChange: (@MainActor (WidgetPanelStateChange) -> Void)?
    var onRandomiserListChange: (@MainActor (WidgetPanelRandomiserListChange) -> Void)?
    var onWritesCheckpoint: (@MainActor () -> Void)?
    var onAdopt: (@MainActor (String) -> Void)?

    /// Nil while the page is a spare that no widget has adopted.
    private var widgetID: String?

    init(widgetID: String?) {
        self.widgetID = widgetID
    }

    func adopt(widgetID: String) {
        self.widgetID = widgetID
        onAdopt?(widgetID)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.request.url?.scheme == dashboardURLScheme,
              let body = message.body as? [String: Any],
              let type = body["type"] as? String
        else { return }

        let requestedWidgetID = body["widgetId"] as? String
        guard requestedWidgetID == nil || requestedWidgetID == widgetID else { return }
        let revision = (body["baseRevision"] as? NSNumber)?.intValue

        switch type {
        case "open-settings":
            NSApp.sendAction(#selector(AppDelegate.showSettings), to: NSApp.delegate, from: nil)
        case "panel-ready":
            onReady?()
        case "panel-content-ready":
            onContentReady?()
        case "panel-state-change":
            guard let widgetID, revision != nil, body["state"] != nil else { return }
            var payload = body
            payload.removeValue(forKey: "flush")
            onStateChange?(WidgetPanelStateChange(widgetID: widgetID, payload: payload))
        case "randomiser-list-save":
            guard (body["schemaVersion"] as? NSNumber)?.intValue == 1,
                  let name = body["name"] as? String,
                  !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                  let choices = body["choices"] as? [String],
                  choices.count <= 10_000
            else { return }
            onRandomiserListChange?(WidgetPanelRandomiserListChange(payload: body))
        case "randomiser-list-delete":
            guard (body["schemaVersion"] as? NSNumber)?.intValue == 1,
                  let id = body["id"] as? String,
                  !id.isEmpty
            else { return }
            onRandomiserListChange?(WidgetPanelRandomiserListChange(payload: body))
        case "panel-writes-checkpoint":
            onWritesCheckpoint?()
        default:
            return
        }
    }
}
