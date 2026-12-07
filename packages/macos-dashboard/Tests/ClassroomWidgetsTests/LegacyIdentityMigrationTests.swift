import XCTest
@testable import ClassroomWidgets

/// The first launch as `com.tinkertanker.ClassroomWidgets` after an update
/// from `sg.tk.classroomwidgets`. macOS keys preferences and WebKit storage
/// (which holds the widget layout) by bundle identifier.
///
/// Failure modes, written before the code:
/// - Nothing carries over, so an updated Mac starts with no widgets and
///   default settings.
/// - Values change type or get lost on the way (numbers, strings, data,
///   nested arrays).
/// - A value the new app already has is overwritten by the old one, for
///   example after a fresh DMG install was set up before the old data
///   appeared.
/// - It runs again on later launches: settings the teacher changed since are
///   reset, and deleted WebKit data comes back.
/// - The old-identifier build (the bridge, and `-macos.zip` builds) copies
///   anything or marks itself migrated, which would block the real move.
/// - Existing WebKit data for the new identifier is replaced or merged.
final class LegacyIdentityMigrationTests: XCTestCase {
    private var defaults: UserDefaults!
    private var suiteName: String!
    private var library: URL!

    override func setUpWithError() throws {
        suiteName = "LegacyIdentityMigrationTests.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suiteName)
        library = FileManager.default.temporaryDirectory
            .appendingPathComponent("legacy-identity-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: library, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        defaults.removePersistentDomain(forName: suiteName)
        try? FileManager.default.removeItem(at: library)
    }

    private let legacyPreferences: [String: Any] = [
        "outputVolume": 0.35,
        "appIconVisibility": "menuBarOnly",
        "widgetFrame.timer-1": "{{10, 20}, {300, 200}}",
        "widgetLaunchShortcuts": Data([1, 2, 3]),
        "keepOnAllSpaces": true,
        "nested": ["a", "b"]
    ]

    private func webKit(_ identifier: String) -> URL {
        library.appendingPathComponent("WebKit/\(identifier)", isDirectory: true)
    }

    private func writeWebKitFile(_ identifier: String, _ contents: String) throws {
        let file = webKit(identifier).appendingPathComponent("WebsiteData/Default/salt/LocalStorage/localstorage.sqlite3")
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(contents.utf8).write(to: file)
    }

    private func readWebKitFile(_ identifier: String) throws -> String {
        let file = webKit(identifier).appendingPathComponent("WebsiteData/Default/salt/LocalStorage/localstorage.sqlite3")
        return String(decoding: try Data(contentsOf: file), as: UTF8.self)
    }

    private func migrate(as identifier: String = "com.tinkertanker.ClassroomWidgets", legacy: [String: Any]? = nil) {
        LegacyIdentityMigration.run(
            bundleIdentifier: identifier,
            defaults: defaults,
            legacyPreferences: legacy ?? legacyPreferences,
            library: library
        )
    }

    func testFirstLaunchOnNewIdentifierCarriesPreferencesAndWidgetStorageOver() throws {
        try writeWebKitFile("sg.tk.classroomwidgets", "widgets: timer, randomiser")

        migrate()

        XCTAssertEqual(defaults.double(forKey: "outputVolume"), 0.35)
        XCTAssertEqual(defaults.string(forKey: "appIconVisibility"), "menuBarOnly")
        XCTAssertEqual(defaults.string(forKey: "widgetFrame.timer-1"), "{{10, 20}, {300, 200}}")
        XCTAssertEqual(defaults.data(forKey: "widgetLaunchShortcuts"), Data([1, 2, 3]))
        XCTAssertTrue(defaults.bool(forKey: "keepOnAllSpaces"))
        XCTAssertEqual(defaults.stringArray(forKey: "nested"), ["a", "b"])
        XCTAssertEqual(try readWebKitFile("com.tinkertanker.ClassroomWidgets"), "widgets: timer, randomiser")
        XCTAssertEqual(try readWebKitFile("sg.tk.classroomwidgets"), "widgets: timer, randomiser", "The old data stays as a fallback")
    }

    func testValuesTheNewAppAlreadyHasAreKept() throws {
        defaults.set(0.9, forKey: "outputVolume")
        try writeWebKitFile("sg.tk.classroomwidgets", "old layout")
        try writeWebKitFile("com.tinkertanker.ClassroomWidgets", "new layout")

        migrate()

        XCTAssertEqual(defaults.double(forKey: "outputVolume"), 0.9)
        XCTAssertEqual(defaults.string(forKey: "appIconVisibility"), "menuBarOnly", "Missing values are still filled in")
        XCTAssertEqual(try readWebKitFile("com.tinkertanker.ClassroomWidgets"), "new layout")
    }

    func testRunsOnlyOnce() throws {
        try writeWebKitFile("sg.tk.classroomwidgets", "old layout")
        migrate()

        defaults.set(0.6, forKey: "outputVolume")
        defaults.removeObject(forKey: "appIconVisibility")
        try FileManager.default.removeItem(at: webKit("com.tinkertanker.ClassroomWidgets"))
        migrate()

        XCTAssertEqual(defaults.double(forKey: "outputVolume"), 0.6)
        XCTAssertNil(defaults.object(forKey: "appIconVisibility"))
        XCTAssertFalse(FileManager.default.fileExists(atPath: webKit("com.tinkertanker.ClassroomWidgets").path))
    }

    func testOldIdentifierBuildChangesNothing() throws {
        try writeWebKitFile("sg.tk.classroomwidgets", "old layout")

        migrate(as: "sg.tk.classroomwidgets")

        XCTAssertNil(defaults.object(forKey: "outputVolume"))
        XCTAssertNil(defaults.object(forKey: LegacyIdentityMigration.completedKey))
        XCTAssertFalse(FileManager.default.fileExists(atPath: webKit("com.tinkertanker.ClassroomWidgets").path))
    }

    func testFailedWidgetCopyStaysPendingAndRecoversAtTheNextLaunch() throws {
        try writeWebKitFile("sg.tk.classroomwidgets", "old layout")
        let webKitFolder = library.appendingPathComponent("WebKit", isDirectory: true)
        // A folder the copy cannot write into stands in for a full disk.
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: webKitFolder.path)
        defer { try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: webKitFolder.path) }

        let firstLaunchReady = LegacyIdentityMigration.run(
            bundleIdentifier: "com.tinkertanker.ClassroomWidgets",
            defaults: defaults,
            legacyPreferences: legacyPreferences,
            library: library
        )

        XCTAssertFalse(firstLaunchReady, "The app must not open the new persistent store over a failed copy")
        XCTAssertFalse(defaults.bool(forKey: LegacyIdentityMigration.completedKey))
        XCTAssertFalse(FileManager.default.fileExists(atPath: webKit("com.tinkertanker.ClassroomWidgets").path))

        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: webKitFolder.path)
        let secondLaunchReady = LegacyIdentityMigration.run(
            bundleIdentifier: "com.tinkertanker.ClassroomWidgets",
            defaults: defaults,
            legacyPreferences: legacyPreferences,
            library: library
        )

        XCTAssertTrue(secondLaunchReady)
        XCTAssertTrue(defaults.bool(forKey: LegacyIdentityMigration.completedKey))
        XCTAssertEqual(try readWebKitFile("com.tinkertanker.ClassroomWidgets"), "old layout")
    }

    func testUnreadableOldStoreIsNotMistakenForNoOldData() throws {
        try writeWebKitFile("sg.tk.classroomwidgets", "old layout")
        let webKitFolder = library.appendingPathComponent("WebKit", isDirectory: true)
        // Cannot even look inside: the old store's existence is unknown.
        try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: webKitFolder.path)
        defer { try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: webKitFolder.path) }

        let firstLaunchReady = LegacyIdentityMigration.run(
            bundleIdentifier: "com.tinkertanker.ClassroomWidgets",
            defaults: defaults,
            legacyPreferences: legacyPreferences,
            library: library
        )

        XCTAssertFalse(firstLaunchReady)
        XCTAssertFalse(defaults.bool(forKey: LegacyIdentityMigration.completedKey))

        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: webKitFolder.path)
        migrate()

        XCTAssertEqual(try readWebKitFile("com.tinkertanker.ClassroomWidgets"), "old layout")
    }

    func testFreshInstallWithoutOldDataIsMarkedDone() throws {
        migrate(legacy: [:])

        XCTAssertTrue(defaults.bool(forKey: LegacyIdentityMigration.completedKey))
        XCTAssertFalse(FileManager.default.fileExists(atPath: webKit("com.tinkertanker.ClassroomWidgets").path))
    }
}
