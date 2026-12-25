import AppKit
import WebKit
import XCTest
@testable import ClassroomWidgets

final class WidgetCheckpointTests: XCTestCase {
    // Inventories emitted by List editing must not raise idle overlapping panels.
    // Initial display, explicit raises, hidden panels and reload recovery still show.
    @MainActor
    func testListEditingPreservesOverlappingPanelOrder() async throws {
        try XCTSkipUnless(FileManager.default.fileExists(atPath: WebRootResolver.resolve().appendingPathComponent("index.html").path),
                          "Build teacher assets with pnpm --filter @classroom-widgets/teacher build:desktop")
        _ = NSApplication.shared
        let panels = WidgetPanelCoordinator()
        let host = WidgetHostController(websiteDataStore: .nonPersistent(), panelCoordinator: panels)
        defer { panels.deactivate(); host.webView.stopLoading() }
        try await waitUntil { !host.widgetOptions.isEmpty }
        for type in [2, 1, 4, 12] { host.addWidget(type) }
        let titles = ["List", "Timer", "Traffic Light", "QR Code"]
        try await waitUntil { titles.allSatisfy { self.panelWebView(title: $0) != nil } }
        let list = try XCTUnwrap(panelWebView(title: "List"))
        let window = try XCTUnwrap(list.window)
        let windows = try titles.map { try XCTUnwrap(panelWebView(title: $0)?.window) }
        for (index, panel) in windows.enumerated() {
            panel.setFrameOrigin(NSPoint(x: 100 + index * 30, y: 180 + index * 30))
        }
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
        let ids = Set(windows.map(\.windowNumber))
        // XCTest is not a bundled foreground application: NSApp.orderedWindows
        // can be empty even while its panels are visible. Read WindowServer's
        // front-to-back order and restrict it to this fixture's native windows.
        func order() -> [Int] {
            let entries = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] ?? []
            return entries.compactMap { $0[kCGWindowNumber as String] as? Int }.filter { ids.contains($0) }
        }
        // Ordering is committed asynchronously by WindowServer, independently
        // of the AppKit call returning. Settle explicit setup before measuring.
        try await waitUntil { order().count == 4 && order().first == window.windowNumber }
        let before = order()
        XCTAssertEqual(before.count, 4, "All four native panels must be visible to WindowServer")
        XCTAssertEqual(before.first, window.windowNumber)
        try await waitUntil { (try? await list.evaluateJavaScript("!!document.querySelector('textarea')")) as? Bool == true }
        var observedOrders: [String] = []
        for text in ["A", "AB", "ABC", "ABCD", "ABCDE"] {
            try await type(text, in: list)
            try await waitUntil { try await self.hostContains(text, host: host) }
            let after = order()
            observedOrders.append("\(text): \(after)")
            XCTAssertEqual(after, before, "Accepted List edit \(text) must not reorder visible panels")
        }
        let other = try XCTUnwrap(windows.last)
        other.makeKeyAndOrderFront(nil)
        try await waitUntil { order().first == other.windowNumber }
        XCTAssertEqual(order().first, other.windowNumber, "Explicit user raises must still work")
        other.orderOut(nil)
        try await waitUntil { !other.isVisible && !order().contains(other.windowNumber) }
        XCTAssertFalse(other.isVisible)
        panels.activate()
        try await waitUntil { other.isVisible && order().contains(other.windowNumber) }
        host.reloadWidgets()
        try await waitUntil { self.panelWebView(title: "List").map { $0 !== list } == true }
        try await waitUntil { (try? await self.panelWebView(title: "List")?.evaluateJavaScript("document.querySelector('textarea')?.value")) as? String == "ABCDE" }
        let evidence = "Initial order: \(before)\nObserved edits: \(observedOrders.joined(separator: "; "))\nCompleted explicit raise, order-out recovery and reload with ABCDE\n"
        print(evidence)
        if let directory = ProcessInfo.processInfo.environment["CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR"] {
            try FileManager.default.createDirectory(atPath: directory, withIntermediateDirectories: true)
            try evidence.write(toFile: directory + "/panel-presentation.txt", atomically: true, encoding: .utf8)
        }
    }

    @MainActor
    func testFailedReloadPreservesHealthyPendingEdits() async throws {
        try await exerciseFailedCheckpoint(quit: false)
    }

    @MainActor
    func testRefusedQuitPreservesHealthyPendingEdits() async throws {
        try await exerciseFailedCheckpoint(quit: true)
    }

    @MainActor
    func testFailedReloadDoesNotExposeStaleEditorWhileHealthyCheckpointIsPending() async throws {
        try await exerciseFailedCheckpoint(quit: false, delayRecovery: true)
    }

    @MainActor
    func testRefusedQuitDoesNotExposeStaleEditorWhileHealthyCheckpointIsPending() async throws {
        try await exerciseFailedCheckpoint(quit: true, delayRecovery: true)
    }

    @MainActor
    func testFailedReloadRetriesRejectedHealthyCheckpointBeforeReopeningEditors() async throws {
        try await exerciseFailedCheckpoint(quit: false, delayRecovery: true, rejectedApplies: 1)
    }

    @MainActor
    func testRefusedQuitCanRetryRetainedCheckpointAfterRecoveryAttemptsFail() async throws {
        try await exerciseFailedCheckpoint(quit: true, delayRecovery: true, rejectedApplies: 100)
    }

    @MainActor
    func testFailedReloadCanRetryAppliedCheckpointWithoutInventoryAcknowledgement() async throws {
        try await exerciseFailedCheckpoint(quit: false, delayRecovery: true, lostInventory: true)
    }

    @MainActor
    func testFailedReloadResumesAfterSameStateCheckpointCompletes() async throws {
        try await exerciseSameStateCheckpoint(quit: false)
    }

    @MainActor
    func testRefusedQuitResumesAfterSameStateCheckpointCompletes() async throws {
        try await exerciseSameStateCheckpoint(quit: true)
    }

    @MainActor
    func testHostRestartDuringFailedCheckpointWaitsForRecoveredInventory() async throws {
        try await exerciseRestartDuringResumption(sameState: false)
    }

    @MainActor
    func testHostRestartResumesSameStateCheckpointDespiteResetRevision() async throws {
        try await exerciseRestartDuringResumption(sameState: true)
    }

    @MainActor
    func testReloadKeepsEditFromPanelThatAnswersLate() async throws {
        try await exerciseSlowPanel(quit: false, fault: .lateAnswer)
    }

    @MainActor
    func testQuitKeepsEditFromPanelThatAnswersLate() async throws {
        try await exerciseSlowPanel(quit: true, fault: .lateAnswer)
    }

    @MainActor
    func testQuitKeepsEditFromPanelThatNeverConfirmsCheckpoint() async throws {
        try await exerciseSlowPanel(quit: true, fault: .missingCheckpointMessage)
    }

    @MainActor
    func testHostUpdateDuringSlowReloadDoesNotStartSecondQuit() async throws {
        try await exerciseSlowPanel(quit: false, fault: .hostUpdateThenQuit)
    }

    /// After panels hand over their edits, the reload still has to apply them.
    /// An inventory published by that apply must not reshow the emptied panels,
    /// which drop new typing, or let a quit start before the reload finishes.
    @MainActor
    func testHostUpdateWhileReloadAppliesEditsKeepsPanelsClosed() async throws {
        try XCTSkipUnless(FileManager.default.fileExists(atPath: WebRootResolver.resolve().appendingPathComponent("index.html").path),
                          "Build teacher assets with pnpm --filter @classroom-widgets/teacher build:desktop")
        _ = NSApplication.shared
        let oldPolicy = NSApp.activationPolicy()
        NSApp.setActivationPolicy(.regular)
        NSApp.finishLaunching()
        defer { NSApp.setActivationPolicy(oldPolicy) }
        let panels = WidgetPanelCoordinator()
        let host = WidgetHostController(websiteDataStore: .nonPersistent(), panelCoordinator: panels)
        defer { panels.deactivate(); host.webView.stopLoading() }
        let (list, _) = try await openListAndQR(in: host)
        _ = try await list.evaluateJavaScript("window.classroomWidgetPanel.receiveSnapshot = () => {}; true")
        try await type("A", in: list)
        try await waitUntil { try await self.hostContains("A", host: host) }
        try await type("AB", in: list)
        // Apply the reload's flush at once, so the host publishes its inventory,
        // but hold the reply that lets the reload continue.
        _ = try await host.webView.evaluateJavaScript("""
            (() => {
              const apply = window.classroomPanelHost.applyStateChange;
              window.classroomPanelHost.applyStateChange = change => {
                const accepted = apply(change);
                if (!change.flush) return accepted;
                window.flushApplied = true;
                return new Promise(resolve => { window.releaseFlushReply = () => resolve(accepted); });
              };
              return true;
            })()
            """)
        host.reloadWidgets()
        try await waitUntil { (try? await host.webView.evaluateJavaScript("window.flushApplied === true")) as? Bool == true }
        try await waitUntil { try await self.hostContains("AB", host: host) }
        try await Task.sleep(nanoseconds: 600_000_000)
        let reshown = panelWebView(title: "List")
        let quitReady = await host.prepareForTermination()
        print("APPLY-PHASE reshownList=\(reshown != nil) quitReady=\(quitReady)")
        XCTAssertNil(reshown, "Panels that already handed over their edits must stay closed while the reload applies them")
        XCTAssertFalse(quitReady, "Quit must not start while the reload is still applying edits")
        _ = try await host.webView.evaluateJavaScript("window.releaseFlushReply(); true")
        try await waitUntil { self.panelWebView(title: "List").map { $0 !== list } == true }
        let rebuilt = try XCTUnwrap(panelWebView(title: "List"))
        try await waitUntil { (try? await rebuilt.evaluateJavaScript("document.querySelector('textarea')?.value")) as? String == "AB" }
    }

    private enum SlowPanelFault: String {
        /// The page is busy for 2.5 s, longer than any earlier native deadline.
        case lateAnswer
        /// The page returns its edit but its checkpoint message never arrives.
        case missingCheckpointMessage
        /// While the page is busy, the host publishes an earlier write and the
        /// teacher presses Quit.
        case hostUpdateThenQuit
    }

    /// A panel page that is slow to hand over its queued edit, as on a slow or
    /// memory-starved Mac, must not lose that edit on reload or quit.
    @MainActor
    private func exerciseSlowPanel(quit: Bool, fault: SlowPanelFault) async throws {
        try XCTSkipUnless(FileManager.default.fileExists(atPath: WebRootResolver.resolve().appendingPathComponent("index.html").path),
                          "Build teacher assets with pnpm --filter @classroom-widgets/teacher build:desktop")
        _ = NSApplication.shared
        let oldPolicy = NSApp.activationPolicy()
        NSApp.setActivationPolicy(.regular)
        NSApp.finishLaunching()
        defer { NSApp.setActivationPolicy(oldPolicy) }
        let panels = WidgetPanelCoordinator()
        let host = WidgetHostController(websiteDataStore: .nonPersistent(), panelCoordinator: panels)
        defer { panels.deactivate(); host.webView.stopLoading() }
        let (list, _) = try await openListAndQR(in: host)
        _ = try await list.evaluateJavaScript("window.classroomWidgetPanel.receiveSnapshot = () => {}; true")
        if fault == .hostUpdateThenQuit {
            // Hold the host's apply of A so it lands, and publishes an inventory,
            // only after the reload has started.
            _ = try await host.webView.evaluateJavaScript("""
                (() => {
                  const apply = window.classroomPanelHost.applyStateChange;
                  window.heldApplies = [];
                  window.classroomPanelHost.applyStateChange = change => change.flush ? apply(change)
                    : new Promise(resolve => window.heldApplies.push(() => resolve(apply(change))));
                  window.releaseApplies = () => { window.heldApplies.splice(0).forEach(run => run()); return true; };
                  return true;
                })()
                """)
            try await type("A", in: list)
            try await waitUntil { (try? await host.webView.evaluateJavaScript("window.heldApplies.length === 1")) as? Bool == true }
        } else {
            try await type("A", in: list)
            try await waitUntil { try await self.hostContains("A", host: host) }
        }
        try await type("AB", in: list)
        let alreadySaved = try await hostContains("AB", host: host)
        XCTAssertFalse(alreadySaved, "The last edit must still be pending, not already saved")
        if fault == .missingCheckpointMessage {
            _ = try await list.evaluateJavaScript("""
                (() => {
                  const handler = window.webkit.messageHandlers.classroomWidgetPanel;
                  const post = handler.postMessage.bind(handler);
                  handler.postMessage = message => { if (message.type !== 'panel-writes-checkpoint') post(message); };
                  return true;
                })()
                """)
        } else {
            _ = try await list.evaluateJavaScript("""
                (() => {
                  const take = window.classroomWidgetPanel.takePendingState;
                  window.classroomWidgetPanel.takePendingState = () => {
                    const start = Date.now();
                    while (Date.now() - start < 2500) {}
                    return take();
                  };
                  return true;
                })()
                """)
        }

        var quitReady: Bool?
        if quit {
            quitReady = await host.prepareForTermination()
            XCTAssertEqual(quitReady, fault == .lateAnswer, fault == .lateAnswer
                           ? "A slow but healthy panel must not refuse quit"
                           : "A panel that never confirms its checkpoint must refuse quit")
        } else {
            host.reloadWidgets()
        }
        if fault == .hostUpdateThenQuit {
            try await Task.sleep(nanoseconds: 300_000_000)
            _ = try await host.webView.evaluateJavaScript("window.releaseApplies()")
            try await waitUntil { try await self.hostContains("A", host: host) }
            try await Task.sleep(nanoseconds: 300_000_000)
            // On a runner slower than the 2.5 s stall, the checks below would pass vacuously.
            XCTAssertTrue(panels.isPreparingDeactivation, "The host update must land while the reload is still collecting edits")
            XCTAssertFalse(list.window?.isVisible ?? false, "A host update must not reshow panels that are still saving")
            quitReady = await host.prepareForTermination()
            XCTAssertEqual(quitReady, false, "Quit must wait for the reload already collecting edits")
        }
        var rebuiltText: String?
        if quitReady != true {
            try await waitUntil { self.panelWebView(title: "List").map { $0 !== list } == true }
            let rebuilt = try XCTUnwrap(panelWebView(title: "List"))
            try await waitUntil { (try? await rebuilt.evaluateJavaScript("!!document.querySelector('textarea')")) as? Bool == true }
            rebuiltText = try await rebuilt.evaluateJavaScript("document.querySelector('textarea').value") as? String
            XCTAssertEqual(rebuiltText, "AB", "The reopened editor must show the edit the slow panel handed over")
        }
        try await waitUntil { try await self.hostContains("AB", host: host) }
        print("SLOW-PANEL \(fault.rawValue) action=\(quit ? "quit" : "reload") quitReady=\(quitReady.map(String.init) ?? "n/a") rebuiltList=\(rebuiltText ?? "n/a") hostContainsAB=true")
    }

    @MainActor
    private func exerciseRestartDuringResumption(sameState: Bool) async throws {
        try XCTSkipUnless(FileManager.default.fileExists(atPath: WebRootResolver.resolve().appendingPathComponent("index.html").path),
                          "Build teacher assets with pnpm --filter @classroom-widgets/teacher build:desktop")
        _ = NSApplication.shared
        let panels = WidgetPanelCoordinator()
        let host = WidgetHostController(websiteDataStore: .nonPersistent(), panelCoordinator: panels)
        defer { panels.deactivate(); host.webView.stopLoading() }
        let (list, qr) = try await openListAndQR(in: host)
        _ = try await list.evaluateJavaScript("window.classroomWidgetPanel.receiveSnapshot = () => {}; true")
        try await type("A", in: list)
        try await waitUntil { try await self.hostContains("A", host: host) }
        try await type("AB", in: list)
        if sameState { try await type("A", in: list) }
        _ = try await qr.evaluateJavaScript("window.classroomWidgetPanel.takePendingState = () => null; true")
        _ = try await host.webView.evaluateJavaScript("""
            window.classroomPanelHost.applyStateChange = () => {
              window.oldCheckpointWaiting = true;
              return new Promise(() => {});
            }; true
            """)
        host.reloadWidgets()
        try await waitUntil { (try? await host.webView.evaluateJavaScript("window.oldCheckpointWaiting === true")) as? Bool == true }
        XCTAssertNil(panelWebView(title: "List"))

        // Install the fault before the real replacement document loads. Keep the
        // real host apply, its completion, and native inventory independently gated.
        host.webView.configuration.userContentController.addUserScript(WKUserScript(source: """
            window.restartCalls = [];
            window.restartInventories = [];
            const handler = window.webkit.messageHandlers.classroomDashboard;
            const post = handler.postMessage.bind(handler);
            handler.postMessage = message => {
              if (message.type === 'widget-panels-changed') {
                if (window.restartApplying) { window.restartInventories.push(message); return; }
                const list = message.widgets.find(widget => widget.widgetType === 2);
                if (list) window.restartInitialRevision = list.stateRevision;
              }
              post(message);
            };
            window.releaseRestartInventories = () => {
              handler.postMessage = post;
              window.restartInventories.splice(0).forEach(post);
              return true;
            };
            let bridge;
            Object.defineProperty(window, 'classroomPanelHost', {
              configurable: true,
              get: () => bridge,
              set: value => {
                bridge = value;
                if (!value) return;
                const apply = value.applyStateChange;
                value.applyStateChange = change => {
                  if (!change.flush) return apply(change);
                  window.restartApplying = true;
                  const accepted = apply(change);
                  window.restartCalls.push({ accepted, baseRevision: change.baseRevision, text: change.state.items[0].text });
                  return new Promise(resolve => { window.completeRestartApply = () => resolve(accepted); });
                };
              }
            });
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // Inject the native termination notification, not a fake host response:
        // the controller must navigate and initialise its actual replacement host.
        host.webViewWebContentProcessDidTerminate(host.webView)
        try await waitUntil { (try? await host.webView.evaluateJavaScript("window.restartCalls?.some(call => call.accepted)")) as? Bool == true }
        XCTAssertNil(panelWebView(title: "List"), "Host restart must not reopen editors before retained apply completes")
        let calls = try await host.webView.evaluateJavaScript("JSON.stringify(window.restartCalls)") as? String
        let resetRevision = try await host.webView.evaluateJavaScript("window.restartInitialRevision") as? NSNumber
        let baseRevision = try await host.webView.evaluateJavaScript("window.restartCalls[0].baseRevision") as? NSNumber
        XCTAssertGreaterThan(try XCTUnwrap(baseRevision).intValue, try XCTUnwrap(resetRevision).intValue,
                             "The replacement host must exercise a lower revision namespace")
        _ = try await host.webView.evaluateJavaScript("window.completeRestartApply(); true")
        if !sameState {
            try await waitUntil { (try? await host.webView.evaluateJavaScript("window.restartInventories.length > 0")) as? Bool == true }
            try await Task.sleep(nanoseconds: 600_000_000)
            let stale = panelWebView(title: "List")
            let staleText = try? await stale?.evaluateJavaScript("document.querySelector('textarea')?.value")
            print("RESTART heldInventory: calls=\(calls ?? "nil") resetRevision=\(resetRevision?.intValue ?? -1) editorVisible=\(stale != nil) text=\(staleText as? String ?? "nil")")
            XCTAssertNil(stale, "Recovered state must reach native inventory before any editable stale panel is recreated")
        } else {
            let publications = try await host.webView.evaluateJavaScript("window.restartInventories.length") as? NSNumber
            XCTAssertEqual(publications?.intValue, 0, "A real same-state apply cannot publish a new inventory")
            print("RESTART no-op: calls=\(calls ?? "nil") resetRevision=\(resetRevision?.intValue ?? -1) publications=\(publications?.intValue ?? -1)")
        }
        _ = try await host.webView.evaluateJavaScript("window.releaseRestartInventories()")
        let expected = sameState ? "A" : "AB"
        try await waitUntil { (try? await self.panelWebView(title: "List")?.evaluateJavaScript("document.querySelector('textarea')?.value")) as? String == expected }
        try await waitUntil { try await self.hostContains(expected, host: host) }
        let restored = try XCTUnwrap(panelWebView(title: "List"))
        try await type("ABC", in: restored)
        try await waitUntil { try await self.hostContains("ABC", host: host) }
        print("RESTART restored=\(expected) followUpHost=ABC")
    }

    @MainActor
    private func exerciseSameStateCheckpoint(quit: Bool) async throws {
        try XCTSkipUnless(FileManager.default.fileExists(atPath: WebRootResolver.resolve().appendingPathComponent("index.html").path),
                          "Build teacher assets with pnpm --filter @classroom-widgets/teacher build:desktop")
        _ = NSApplication.shared
        let panels = WidgetPanelCoordinator()
        let host = WidgetHostController(websiteDataStore: .nonPersistent(), panelCoordinator: panels)
        defer { panels.deactivate(); host.webView.stopLoading() }
        let (list, qr) = try await openListAndQR(in: host)

        // Hold the panel's echo of A so its write stays in flight: the panel
        // drops a queued write whose value matches the echo, so an
        // un-acknowledged in-flight write is the only same-state checkpoint a
        // real panel can still produce. Also record the baseRevision the panel
        // cites on that write — its last-seen stateRevision.
        _ = try await list.evaluateJavaScript("""
            window.classroomWidgetPanel.receiveSnapshot = snapshot => { window.heldSnapshot = snapshot; };
            const handler = window.webkit.messageHandlers.classroomWidgetPanel;
            const post = handler.postMessage.bind(handler);
            window.lastSeenRevision = null;
            handler.postMessage = message => {
              if (message.type === 'panel-state-change') window.lastSeenRevision = message.baseRevision;
              post(message);
            };
            true
            """)
        try await type("A", in: list)
        try await waitUntil { try await self.hostContains("A", host: host) }
        try await waitUntil { (try? await list.evaluateJavaScript("window.heldSnapshot?.state?.items?.[0]?.text === 'A'")) as? Bool == true }
        let revisionValue = try await list.evaluateJavaScript("window.lastSeenRevision") as? NSNumber
        let baseRevision = try XCTUnwrap(revisionValue).intValue

        // Observe real host acceptance/publication, holding only flush completion.
        // A >= revision check without awaiting apply must fail the early-open check.
        _ = try await host.webView.evaluateJavaScript("""
            (() => {
              const apply = window.classroomPanelHost.applyStateChange;
              window.noOpCalls = [];
              window.noOpInventories = 0;
              window.classroomPanelHost.applyStateChange = change => {
                const run = () => {
                  const accepted = apply(change);
                  window.noOpCalls.push({ baseRevision: change.baseRevision, flush: !!change.flush,
                    text: change.state.items[0].text, accepted });
                  return accepted;
                };
                if (change.flush) return new Promise(resolve => { window.releaseNoOpFlush = () => resolve(run()); });
                return run();
              };
              const handler = window.webkit.messageHandlers.classroomDashboard;
              const post = handler.postMessage.bind(handler);
              handler.postMessage = message => {
                if (message.type === 'widget-panels-changed') window.noOpInventories++;
                post(message);
              };
              return true;
            })()
            """)
        _ = try await list.evaluateJavaScript("""
            (() => {
              const take = window.classroomWidgetPanel.takePendingState;
              window.classroomWidgetPanel.takePendingState = () => {
                window.producedCheckpoint = take();
                return window.producedCheckpoint;
              };
              return true;
            })()
            """)
        _ = try await qr.evaluateJavaScript("window.classroomWidgetPanel.takePendingState = () => null; true")
        if quit {
            let ready = await host.prepareForTermination()
            XCTAssertFalse(ready)
        } else {
            host.reloadWidgets()
        }
        try await waitUntil { (try? await host.webView.evaluateJavaScript("typeof window.releaseNoOpFlush === 'function'")) as? Bool == true }
        let checkpointRevision = try await list.evaluateJavaScript("window.producedCheckpoint.baseRevision") as? NSNumber
        let checkpointText = try await list.evaluateJavaScript("window.producedCheckpoint.state.items[0].text") as? String
        XCTAssertEqual(checkpointRevision?.intValue, baseRevision, "The checkpoint must carry the panel's last-seen stateRevision: the echo of A is still held, so it bases itself on the revision its in-flight write cited")
        XCTAssertEqual(checkpointText, "A")
        try await Task.sleep(nanoseconds: 600_000_000)
        XCTAssertNil(panelWebView(title: "List"), "An equal snapshot must not reopen editors before the asynchronous flush completes")
        print("NO-OP beforeRelease action=\(quit ? "quit" : "reload") baseRevision=\(baseRevision) checkpointRevision=\(checkpointRevision?.intValue ?? -1) editorVisible=\(panelWebView(title: "List") != nil)")
        _ = try await host.webView.evaluateJavaScript("window.releaseNoOpFlush(); true")
        try await waitUntil { (try? await host.webView.evaluateJavaScript("window.noOpCalls.some(call => call.flush && call.accepted)")) as? Bool == true }
        for _ in 0..<600 {
            if panelWebView(title: "List") != nil { break }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        let calls = try await host.webView.evaluateJavaScript("JSON.stringify(window.noOpCalls)") as? String
        let publications = try await host.webView.evaluateJavaScript("window.noOpInventories") as? NSNumber
        let saved = try await hostContains("A", host: host)
        let rebuilt = panelWebView(title: "List")
        print("NO-OP afterRelease action=\(quit ? "quit" : "reload") calls=\(calls ?? "nil") publications=\(publications?.intValue ?? -1) editorVisible=\(rebuilt != nil) hostContainsA=\(saved)")
        XCTAssertEqual(publications?.intValue, 0, "The accepted same-state flush must exercise a real host no-op, not a fresh inventory")
        XCTAssertTrue(saved)
        XCTAssertNotNil(rebuilt, "An accepted same-state checkpoint must resume editors without waiting forever for an inventory that will not publish")
        guard let rebuilt else { return }
        do {
            try await waitUntil { (try? await rebuilt.evaluateJavaScript("document.querySelector('textarea')?.value")) as? String == "A" }
            print("NO-OP restoredEditor=A")
            try await type("AB", in: rebuilt)
            print("NO-OP follow-up edit dispatched")
            try await waitUntil { try await self.hostContains("AB", host: host) }
        } catch {
            let panelText = try? await rebuilt.evaluateJavaScript("document.querySelector('textarea')?.value")
            let calls = try? await host.webView.evaluateJavaScript("JSON.stringify(window.noOpCalls)")
            let hostHasA = try? await hostContains("A", host: host)
            let hostHasAB = try? await hostContains("AB", host: host)
            print("NO-OP follow-up failure panel=\(panelText as? String ?? "nil") hostA=\(hostHasA ?? false) hostAB=\(hostHasAB ?? false) calls=\(calls as? String ?? "nil")")
            throw error
        }
    }

    @MainActor
    private func exerciseFailedCheckpoint(quit: Bool, delayRecovery: Bool = false, rejectedApplies: Int = 0, lostInventory: Bool = false) async throws {
        try XCTSkipUnless(FileManager.default.fileExists(atPath: WebRootResolver.resolve().appendingPathComponent("index.html").path),
                          "Build teacher assets with pnpm --filter @classroom-widgets/teacher build:desktop")
        _ = NSApplication.shared
        let oldPolicy = NSApp.activationPolicy()
        NSApp.setActivationPolicy(.regular)
        NSApp.finishLaunching()
        defer { NSApp.setActivationPolicy(oldPolicy) }
        let panels = WidgetPanelCoordinator()
        let host = WidgetHostController(websiteDataStore: .nonPersistent(), panelCoordinator: panels)
        defer { panels.deactivate(); host.webView.stopLoading() }
        let (list, qr) = try await openListAndQR(in: host, logProgress: true)

        // Keep A in flight by withholding its acknowledgement. A subsequent real
        // textarea edit queues AB in React, rather than handing native a fake state.
        _ = try await list.evaluateJavaScript("window.classroomWidgetPanel.receiveSnapshot = () => {}; true")
        try await type("A", in: list)
        try await waitUntil { try await self.hostContains("A", host: host) }
        try await type("AB", in: list)
        let alreadySaved = try await hostContains("AB", host: host)
        XCTAssertFalse(alreadySaved, "The last edit must still be pending, not already saved")
        _ = try await qr.evaluateJavaScript("window.classroomWidgetPanel.takePendingState = () => null; true")

        if delayRecovery {
            // Hold host applications in FIFO order, modelling a slow host without
            // blocking the independent panel renderer or reordering user edits.
            _ = try await host.webView.evaluateJavaScript("""
                (() => {
                  const apply = window.classroomPanelHost.applyStateChange;
                  window.deferredPanelChanges = [];
                  window.rejectedAppliesRemaining = \(rejectedApplies);
                  window.rejectedCheckpoints = 0;
                  window.classroomPanelHost.applyStateChange = change => {
                    if (change.flush && window.rejectedAppliesRemaining > 0) {
                      window.rejectedAppliesRemaining--;
                      window.rejectedCheckpoints++;
                      return false;
                    }
                    return new Promise(resolve => {
                      window.deferredPanelChanges.push(() => resolve(apply(change)));
                    });
                  };
                  window.releasePanelChanges = () => {
                    window.classroomPanelHost.applyStateChange = apply;
                    window.deferredPanelChanges.splice(0).forEach(run => run());
                    return true;
                  };
                  const handler = window.webkit.messageHandlers.classroomDashboard;
                  const post = handler.postMessage.bind(handler);
                  window.deferredInventories = [];
                  handler.postMessage = message => {
                    if (message.type === 'widget-panels-changed') {
                      window.deferredInventories.push(message);
                    } else {
                      post(message);
                    }
                  };
                  window.releaseInventories = () => {
                    handler.postMessage = post;
                    window.deferredInventories.splice(0).forEach(post);
                    return true;
                  };
                  return true;
                })()
                """)
        }

        if quit {
            let ready = await host.prepareForTermination()
            XCTAssertFalse(ready, "The unresponsive QR checkpoint must refuse quit")
        } else {
            host.reloadWidgets()
        }
        if rejectedApplies > 0 {
            try await waitUntil { (try? await host.webView.evaluateJavaScript("window.rejectedCheckpoints > 0")) as? Bool == true }
            if rejectedApplies > 1 {
                // A persistently unavailable bridge must stop retrying, retain AB,
                // and allow an explicit retry once the host is available again.
                // Retries run every 150 ms plus a host round trip, so how long
                // they take depends on the machine. Wait for the count to hold
                // still for longer than one retry interval, within a deadline.
                var before: NSNumber?
                var after: NSNumber?
                let deadline = Date().addingTimeInterval(15)
                repeat {
                    before = try await host.webView.evaluateJavaScript("window.rejectedCheckpoints") as? NSNumber
                    try await Task.sleep(nanoseconds: 600_000_000)
                    after = try await host.webView.evaluateJavaScript("window.rejectedCheckpoints") as? NSNumber
                } while before != after && Date() < deadline
                XCTAssertEqual(before, after, "Recovery attempts must be bounded")
                XCTAssertNil(panelWebView(title: "List"), "Failed application must not expose stale A")
                _ = try await host.webView.evaluateJavaScript("window.rejectedAppliesRemaining = 0; true")
                host.reloadWidgets()
            }
            var retried = false
            for _ in 0..<600 {
                retried = (try? await host.webView.evaluateJavaScript("window.deferredPanelChanges.length > 0")) as? Bool == true
                if retried { break }
                try await Task.sleep(nanoseconds: 50_000_000)
            }
            let rejected = try await host.webView.evaluateJavaScript("window.rejectedCheckpoints") as? NSNumber
            let savedA = try await hostContains("A", host: host)
            print("REJECTED-APPLY action=\(quit ? "quit" : "reload") rejected=\(rejected?.intValue ?? -1) retryQueued=\(retried) editorVisible=\(panelWebView(title: "List") != nil) hostContainsA=\(savedA)")
            XCTAssertTrue(retried, "A failed healthy checkpoint must not strand resumption permanently")
            guard retried else { return }
        }
        if delayRecovery {
            try await waitUntil { (try? await host.webView.evaluateJavaScript("window.deferredPanelChanges.length > 0")) as? Bool == true }
            try await Task.sleep(nanoseconds: 600_000_000)
            let stale = panelWebView(title: "List")
            if let stale {
                try await waitUntil { (try? await stale.evaluateJavaScript("!!document.querySelector('textarea')")) as? Bool == true }
                let before = try await stale.evaluateJavaScript("document.querySelector('textarea').value")
                try await type("AC", in: stale)
                try await waitUntil { (try? await host.webView.evaluateJavaScript("window.deferredPanelChanges.length == 2")) as? Bool == true }
                let edited = try await stale.evaluateJavaScript("document.querySelector('textarea').value")
                print("SLOW-HOST staleEditor=\(before as? String ?? "unavailable") userEdited=\(edited as? String ?? "unavailable") queuedApplications=2")
            }
            XCTAssertNil(stale, "Do not expose an editable stale snapshot while the healthy checkpoint is unapplied")
            _ = try await host.webView.evaluateJavaScript("window.releasePanelChanges()")
            try await waitUntil { (try? await host.webView.evaluateJavaScript("window.deferredInventories.length > 0")) as? Bool == true }
            try await Task.sleep(nanoseconds: 600_000_000)
            let unpublishedEditor = panelWebView(title: "List")
            XCTAssertNil(unpublishedEditor, "Host application alone must not expose an editor before its fresh inventory arrives")
            print("SLOW-HOST appliedButUnpublished editorVisible=\(unpublishedEditor != nil)")
            if lostInventory {
                // Keep the real accepted AB inventory withheld beyond recovery's
                // bounded interval. A user retry must reapply retained AB without
                // exposing cached A or pretending that an inventory arrived.
                try await Task.sleep(nanoseconds: 4_000_000_000)
                XCTAssertNil(panelWebView(title: "List"), "An acknowledgement timeout must not reopen stale editors")
                _ = try await host.webView.evaluateJavaScript("""
                    const apply = window.classroomPanelHost.applyStateChange;
                    window.inventoryRetryCalls = [];
                    window.classroomPanelHost.applyStateChange = change => {
                      const accepted = apply(change);
                      window.inventoryRetryCalls.push({ accepted, flush: !!change.flush, text: change.state.items[0].text });
                      return accepted;
                    }; true
                    """)
                host.reloadWidgets()
                // Wait for the retry as long as a slow runner needs, then keep
                // the full pause before the editor check below.
                var retried = false
                for _ in 0..<600 {
                    retried = (try? await host.webView.evaluateJavaScript("window.inventoryRetryCalls.some(call => call.accepted && call.flush && call.text === 'AB')")) as? Bool == true
                    if retried { break }
                    try await Task.sleep(nanoseconds: 50_000_000)
                }
                try await Task.sleep(nanoseconds: 600_000_000)
                let calls = try await host.webView.evaluateJavaScript("JSON.stringify(window.inventoryRetryCalls)") as? String
                print("MISSING-INVENTORY retryAccepted=\(retried) calls=\(calls ?? "nil") editorVisible=\(panelWebView(title: "List") != nil)")
                XCTAssertTrue(retried, "An accepted checkpoint with no acknowledged inventory must allow a later explicit retry")
                XCTAssertNil(panelWebView(title: "List"), "Retry completion still must not bypass inventory acknowledgement")
                guard retried else { return }
            }
            _ = try await host.webView.evaluateJavaScript("window.releaseInventories()")
            do {
                try await waitUntil { (try? await self.panelWebView(title: "List")?.evaluateJavaScript("document.querySelector('textarea')?.value")) as? String == "AB" }
            } catch {
                let panelText = try? await panelWebView(title: "List")?.evaluateJavaScript("document.querySelector('textarea')?.value")
                let hostText = try? await host.webView.evaluateJavaScript("""
                    (() => {
                      const data = JSON.parse(localStorage.getItem('classroom-widgets-storage-v2') || 'null');
                      const workspace = data?.workspaces?.[data.currentWorkspaceId];
                      const listId = workspace?.widgets?.find(widget => widget.type === 2)?.id;
                      const state = workspace?.widgetStates?.find(([id]) => id === listId)?.[1];
                      return state?.items?.[0]?.text ?? state?.inputs?.[0] ?? null;
                    })()
                    """)
                print("SLOW-HOST afterRelease panel=\(panelText as? String ?? "unavailable") host=\(hostText as? String ?? "unavailable")")
                throw error
            }
        }
        try await waitUntil { self.panelWebView(title: "List").map { $0 !== list } == true }
        let rebuilt = try XCTUnwrap(panelWebView(title: "List"))
        try await waitUntil { (try? await rebuilt.evaluateJavaScript("!!document.querySelector('textarea')")) as? Bool == true }
        let text = try await rebuilt.evaluateJavaScript("document.querySelector('textarea').value") as? String
        XCTAssertEqual(text, "AB", "A failed sibling checkpoint must not discard healthy queued text")
        // The host debounces its localStorage persistence independently of the
        // inventory acknowledgement used to rebuild the visible panel.
        try await waitUntil { try await self.hostContains("AB", host: host) }
        let saved = try await hostContains("AB", host: host)
        XCTAssertTrue(saved, "The authoritative host must retain the healthy edit too")
        print("CHECKPOINT \(quit ? "refused-quit" : "failed-reload"): rebuiltList=\(text ?? "nil") hostContainsAB=\(saved)")

        if let directory = ProcessInfo.processInfo.environment["CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR"] {
            let window = try XCTUnwrap(rebuilt.window)
            print("CAPTURE \(quit ? "quit" : "reload") before: visible=\(window.isVisible) unoccluded=\(window.occlusionState.contains(.visible)) frame=\(window.frame)")
            NSApp.activate(ignoringOtherApps: true)
            window.makeKeyAndOrderFront(nil)
            // XCTest pumps a CFRunLoop, not NSApplication.run(). Dispatch real
            // AppKit activation/visibility events before asking WebKit to paint.
            let deadline = Date().addingTimeInterval(2)
            while !window.occlusionState.contains(.visible), Date() < deadline {
                if let event = NSApp.nextEvent(matching: .any, until: Date().addingTimeInterval(0.05), inMode: .default, dequeue: true) {
                    NSApp.sendEvent(event)
                }
            }
            try await waitUntil { window.occlusionState.contains(.visible) }
            // DOM readiness can precede the first compositor frame in WebKit.
            _ = try await rebuilt.callAsyncJavaScript(
                "await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); return true;",
                arguments: [:], in: nil, in: .page
            )
            print("CAPTURE \(quit ? "quit" : "reload") ready: unoccluded=\(window.occlusionState.contains(.visible))")
            let image = try await rebuilt.takeSnapshot(configuration: nil)
            let bitmap = try XCTUnwrap(image.tiffRepresentation.flatMap(NSBitmapImageRep.init(data:)))
            let png = try XCTUnwrap(bitmap.representation(using: .png, properties: [:]))
            try FileManager.default.createDirectory(atPath: directory, withIntermediateDirectories: true)
            try png.write(to: URL(fileURLWithPath: directory).appendingPathComponent(quit ? "refused-quit.png" : "failed-reload.png"))
        }
        if delayRecovery {
            try await type("ABC", in: rebuilt)
            try await waitUntil { try await self.hostContains("ABC", host: host) }
        }
        host.reloadWidgets()
        try await waitUntil { self.panelWebView(title: "List").map { $0 !== rebuilt } == true }
        let expectedText = delayRecovery ? "ABC" : "AB"
        try await waitUntil { (try? await self.panelWebView(title: "List")?.evaluateJavaScript("document.querySelector('textarea')?.value")) as? String == expectedText }
        print("CHECKPOINT follow-up reload: panel=\(expectedText)")
        if rejectedApplies > 0 {
            let ready = await host.prepareForTermination()
            XCTAssertTrue(ready, "A recovered apply must not permanently refuse later quit")
            print("REJECTED-APPLY follow-up quit: ready=\(ready)")
        }
    }

    /// Adds a List and a QR Code panel and waits until both pages are ready.
    @MainActor
    private func openListAndQR(in host: WidgetHostController, logProgress: Bool = false) async throws -> (list: WKWebView, qr: WKWebView) {
        try await waitUntil { !host.widgetOptions.isEmpty }
        if logProgress { print("CHECKPOINT fixture: host loaded") }
        host.addWidget(2) // List
        host.addWidget(12) // QR Code
        try await waitUntil { self.panelWebView(title: "List") != nil && self.panelWebView(title: "QR Code") != nil }
        let list = try XCTUnwrap(panelWebView(title: "List"))
        let qr = try XCTUnwrap(panelWebView(title: "QR Code"))
        try await waitUntil { (try? await list.evaluateJavaScript("!!document.querySelector('textarea')")) as? Bool == true }
        try await waitUntil { (try? await qr.evaluateJavaScript("!!window.classroomWidgetPanel")) as? Bool == true }
        if logProgress { print("CHECKPOINT fixture: List and QR loaded") }
        return (list, qr)
    }

    @MainActor
    private func hostContains(_ text: String, host: WidgetHostController) async throws -> Bool {
        let data = try JSONEncoder().encode(text)
        let quoted = try XCTUnwrap(String(data: data, encoding: .utf8))
        return try await host.webView.evaluateJavaScript("Object.values(localStorage).some(value => value.includes(JSON.stringify(\(quoted))))") as? Bool == true
    }

    @MainActor
    private func type(_ text: String, in view: WKWebView) async throws {
        let data = try JSONEncoder().encode(text)
        let quoted = try XCTUnwrap(String(data: data, encoding: .utf8))
        _ = try await view.evaluateJavaScript("""
            (() => {
              const input = document.querySelector('textarea');
              Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, \(quoted));
              input.dispatchEvent(new Event('input', { bubbles: true }));
            })()
            """)
        try await Task.sleep(nanoseconds: 100_000_000)
    }

    @MainActor
    private func panelWebView(title: String) -> WKWebView? {
        func webView(in view: NSView) -> WKWebView? {
            if let web = view as? WKWebView { return web }
            return view.subviews.lazy.compactMap { webView(in: $0) }.first
        }
        return NSApp.windows.filter { $0.title == title && $0.isVisible }
            .compactMap { $0.contentView.flatMap { webView(in: $0) } }.first
    }

    @MainActor
    private func waitUntil(file: StaticString = #filePath, line: UInt = #line, _ condition: () async throws -> Bool) async throws {
        // Polls stop as soon as the condition holds, so only a slow CI runner
        // waits anywhere near this 30 s limit.
        for _ in 0..<600 {
            if try await condition() { return }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        XCTFail("Timed out waiting for the real WebKit fixture", file: file, line: line)
        throw NSError(domain: "WidgetCheckpointTests", code: 1)
    }
}
