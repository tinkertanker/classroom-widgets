import AppKit
import CryptoKit
import XCTest
@testable import ClassroomWidgets

final class UpdateControllerTests: XCTestCase {
    @MainActor
    func testAutomaticCheckPublishesAvailableVersionWithoutInterrupting() async throws {
        let fixture = try UpdateFixture()
        defer { fixture.remove() }

        await fixture.makeController().check()

        XCTAssertEqual(fixture.availableVersions, ["0.12.0"])
        XCTAssertTrue(fixture.alerts.isEmpty)
        XCTAssertEqual(fixture.installAttempts, 0)
    }

    @MainActor
    func testSuccessfulChecksClearWithdrawnOrInstalledUpdates() async throws {
        let fixture = try UpdateFixture()
        defer { fixture.remove() }
        let controller = fixture.makeController()

        await controller.check()
        fixture.includeAsset = false
        await controller.check()
        fixture.releaseVersion = "0.11.2"
        await controller.check()
        fixture.releaseVersion = "0.12.0"
        fixture.includeAsset = true
        fixture.assetDigest = nil
        await controller.check()
        fixture.assetDigest = "sha256:" + String(repeating: "A", count: 64)
        await controller.check()
        fixture.assetDigest = "sha256:" + String(repeating: "ａ", count: 64)
        await controller.check()
        fixture.releaseVersion = "nightly"
        await controller.check()
        fixture.releaseVersion = "0.1.0.invalid"
        await controller.check()
        fixture.releaseVersion = "0..1"
        await controller.check()

        XCTAssertEqual(fixture.availableVersions, ["0.12.0", nil, nil, nil, nil, nil])
        XCTAssertTrue(fixture.alerts.isEmpty)
    }

    @MainActor
    func testApprovedManualUpdateFailureIsVisible() async throws {
        try await assertApprovedUpdateFailureIsVisible(manual: true)
    }

    @MainActor
    func testReadOnlyFailureExplainsRecoveryAndAllowsAnotherCheck() async throws {
        let fixture = try UpdateFixture()
        defer { fixture.remove() }
        fixture.installError = UpdateError.readOnlyApplication
        fixture.responses = [.alertFirstButtonReturn, .alertSecondButtonReturn, .alertSecondButtonReturn]
        let controller = fixture.makeController()

        await controller.check(manual: true)
        let failure = try XCTUnwrap(fixture.alerts.dropFirst().first)
        XCTAssertEqual(failure.messageText, "Unable to install update")
        XCTAssertTrue(failure.informativeText.contains("cannot replace itself"))
        XCTAssertTrue(failure.informativeText.contains("Applications"))
        XCTAssertTrue(fixture.openedURLs.isEmpty, "Cancel must not open a browser")

        await controller.check(manual: true)
        XCTAssertEqual(fixture.releaseRequests, 2, "Failure must release the checking guard")
        XCTAssertEqual(fixture.installAttempts, 1, "Later on the second prompt must not retry installation")
        XCTAssertEqual(fixture.alerts.count, 3)
    }

    @MainActor
    func testUnapprovedAutomaticCheckFailureStaysQuietButManualCheckReportsIt() async throws {
        let fixture = try UpdateFixture()
        defer { fixture.remove() }
        fixture.releaseError = URLError(.notConnectedToInternet)
        let controller = fixture.makeController()

        await controller.check()
        XCTAssertTrue(fixture.alerts.isEmpty)
        XCTAssertEqual(fixture.installAttempts, 0)
        await controller.check(manual: true)
        XCTAssertEqual(fixture.releaseRequests, 2)
        XCTAssertEqual(fixture.alerts.map(\.messageText), ["Unable to check for updates"])
        XCTAssertEqual(fixture.installAttempts, 0)
    }

    @MainActor
    func testLaterDoesNotDownloadOrInstall() async throws {
        let fixture = try UpdateFixture()
        defer { fixture.remove() }
        fixture.responses = [.alertSecondButtonReturn]

        await fixture.makeController().check(manual: true)

        XCTAssertEqual(fixture.alerts.count, 1)
        XCTAssertEqual(fixture.alerts.first?.buttons.map(\.title), ["Install and Restart", "Later"])
        XCTAssertEqual(fixture.installAttempts, 0)
        XCTAssertTrue(fixture.openedURLs.isEmpty)
    }

    @MainActor
    func testInstallLetsTheMainThreadRunWhileUnpackingTheUpdate() async throws {
        let fixture = try UpdateFixture()
        defer { fixture.remove() }
        try fixture.useRealInstaller()
        fixture.responses = [.alertFirstButtonReturn, .alertSecondButtonReturn]

        await fixture.makeController().check(manual: true)

        // The archive holds no app, so unpacking succeeds and the install then
        // fails. The main actor must have had a turn before that failure shows.
        XCTAssertEqual(fixture.alerts.map(\.messageText), ["Classroom Widgets 0.12.0 is available.", "Unable to install update"])
        // This error comes after the hash matched and ditto unpacked the archive.
        XCTAssertEqual(fixture.alerts.last?.informativeText, UpdateError.invalidApplication.localizedDescription)
        XCTAssertEqual(fixture.mainActorTurnsAtAlerts.last, 1)
    }

    @MainActor
    func testSemanticVersionComparison() {
        XCTAssertTrue(UpdateController.isNewerVersion("0.12.0", than: "0.11.9"))
        XCTAssertTrue(UpdateController.isNewerVersion("0.11.10", than: "0.11.9"))
        XCTAssertFalse(UpdateController.isNewerVersion("0.11.2", than: "0.11.2"))
        XCTAssertFalse(UpdateController.isNewerVersion("0.10.99", than: "0.11.0"))
        XCTAssertFalse(UpdateController.isNewerVersion("nightly", than: "0.11.0"))
        XCTAssertFalse(UpdateController.isNewerVersion("0.1.0.invalid", than: "0.11.0"))
        XCTAssertFalse(UpdateController.isNewerVersion("0..1", than: "0.11.0"))
    }

    @MainActor
    private func assertApprovedUpdateFailureIsVisible(manual: Bool) async throws {
        let fixture = try UpdateFixture()
        defer { fixture.remove() }
        fixture.installError = URLError(.timedOut)
        fixture.responses = [.alertFirstButtonReturn, .alertFirstButtonReturn]
        let controller = fixture.makeController()

        await controller.check(manual: manual)

        XCTAssertEqual(fixture.installAttempts, 1)
        XCTAssertEqual(fixture.alerts.count, 2)
        let failure = try XCTUnwrap(fixture.alerts.dropFirst().first)
        XCTAssertEqual(failure.messageText, "Unable to install update")
        XCTAssertTrue(failure.informativeText.contains(URLError(.timedOut).localizedDescription))
        XCTAssertEqual(failure.buttons.map(\.title), ["Open Downloads", "Cancel"])
        XCTAssertEqual(fixture.openedURLs, [UpdateFixture.releaseURL])
    }
}

@MainActor
private final class UpdateFixture {
    static let releaseURL = URL(string: "https://example.invalid/releases/v0.12.0")!
    private let directory: URL
    private let bundle: Bundle
    var releaseError: Error?
    var installError: Error?
    var releaseVersion = "0.12.0"
    var includeAsset = true
    var assetDigest: String? = "sha256:" + String(repeating: "a", count: 64)
    var responses: [NSApplication.ModalResponse] = []
    var alerts: [NSAlert] = []
    var openedURLs: [URL] = []
    var availableVersions: [String?] = []
    var releaseRequests = 0
    var installAttempts = 0
    var mainActorTurnsAtAlerts: [Int] = []
    private var mainActorTurns = 0
    private var updateArchive: URL?

    init() throws {
        _ = NSApplication.shared
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("update-test-\(UUID().uuidString)")
        let application = directory.appendingPathComponent("Fixture.app")
        let contents = application.appendingPathComponent("Contents")
        try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
        let plist = try PropertyListSerialization.data(fromPropertyList: [
            "CFBundleIdentifier": "sg.tk.classroomwidgets.update-test.\(UUID().uuidString)",
            "CFBundlePackageType": "APPL",
            "CFBundleShortVersionString": "0.11.2"
        ], format: .xml, options: 0)
        try plist.write(to: contents.appendingPathComponent("Info.plist"))
        bundle = try XCTUnwrap(Bundle(url: application), "Fixture: expected a disposable application bundle")
    }

    func remove() { try? FileManager.default.removeItem(at: directory) }

    /// Serves a real zip with a matching digest to the built-in installer
    /// instead of the stubbed `installUpdate`.
    func useRealInstaller() throws {
        let contents = directory.appendingPathComponent("archive-contents")
        try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
        try Data(repeating: 7, count: 1 << 20).write(to: contents.appendingPathComponent("payload.bin"))
        let archive = directory.appendingPathComponent("update.zip")
        let zip = Process()
        zip.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
        zip.arguments = ["-c", "-k", contents.path, archive.path]
        try zip.run()
        zip.waitUntilExit()
        XCTAssertEqual(zip.terminationStatus, 0)
        let hash = SHA256.hash(data: try Data(contentsOf: archive))
        assetDigest = "sha256:" + hash.map { String(format: "%02x", $0) }.joined()
        updateArchive = archive
    }

    func makeController() -> UpdateController {
        UpdateController(
            prepareForTermination: { XCTFail("The test must never quit an application"); return false },
            cancelTermination: { XCTFail("The test must never start termination") },
            applicationBundle: bundle,
            loadRelease: { request in
                self.releaseRequests += 1
                if let error = self.releaseError { throw error }
                XCTAssertEqual(request.value(forHTTPHeaderField: "User-Agent"), "ClassroomWidgets/0.11.2")
                let digest = self.assetDigest.map { ",\"digest\":\"\($0)\"" } ?? ""
                let assets = self.includeAsset
                    ? "[{\"name\":\"ClassroomWidgets-v\(self.releaseVersion)-macos.zip\",\"browser_download_url\":\"https://example.invalid/update.zip\"\(digest)}]"
                    : "[]"
                let data = Data("""
                {"tag_name":"v\(self.releaseVersion)","html_url":"https://example.invalid/releases/v\(self.releaseVersion)",
                 "assets":\(assets)}
                """.utf8)
                return (data, try XCTUnwrap(HTTPURLResponse(
                    url: try XCTUnwrap(request.url), statusCode: 200, httpVersion: nil, headerFields: nil
                )))
            },
            presentAlert: { alert in
                self.alerts.append(alert)
                self.mainActorTurnsAtAlerts.append(self.mainActorTurns)
                return self.responses.isEmpty ? .alertSecondButtonReturn : self.responses.removeFirst()
            },
            openDownloads: { self.openedURLs.append($0) },
            updateAvailable: { self.availableVersions.append($0) },
            installUpdate: updateArchive != nil ? nil : { asset, version in
                self.installAttempts += 1
                XCTAssertEqual(asset.downloadURL.absoluteString, "https://example.invalid/update.zip")
                XCTAssertEqual(version, "0.12.0")
                if let error = self.installError { throw error }
            },
            downloadUpdate: { request in
                let archive = try XCTUnwrap(self.updateArchive, "Only the real installer downloads")
                let download = self.directory.appendingPathComponent("download-\(UUID().uuidString).zip")
                try FileManager.default.copyItem(at: archive, to: download)
                // Queued now, this runs only once the installer stops holding the main actor.
                Task { @MainActor in self.mainActorTurns += 1 }
                return (download, try XCTUnwrap(HTTPURLResponse(
                    url: try XCTUnwrap(request.url), statusCode: 200, httpVersion: nil, headerFields: nil
                )))
            },
            stagingRoot: directory
        )
    }
}
