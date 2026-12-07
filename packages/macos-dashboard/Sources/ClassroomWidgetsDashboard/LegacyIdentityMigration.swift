import Foundation

/// Carries settings and widgets over the first time the app runs as
/// `com.tinkertanker.ClassroomWidgets` after being `sg.tk.classroomwidgets`.
/// macOS keys preferences and WebKit storage, where the widget layout lives,
/// by bundle identifier, so without this an updated Mac starts empty.
/// Login items and privacy permissions cannot be carried over.
enum LegacyIdentityMigration {
    static let legacyIdentifier = "sg.tk.classroomwidgets"
    static let currentIdentifier = "com.tinkertanker.ClassroomWidgets"
    static let completedKey = "migratedFromLegacyBundleIdentifier"

    /// Must run before anything reads defaults or creates a web view.
    /// Returns false when the widget store could not be copied. The
    /// migration then stays pending, and the caller must not open the
    /// persistent store, which would leave an empty one that later launches
    /// keep instead of retrying the copy.
    @discardableResult
    static func run(
        bundleIdentifier: String? = Bundle.main.bundleIdentifier,
        defaults: UserDefaults = .standard,
        legacyPreferences: [String: Any]? = UserDefaults.standard.persistentDomain(forName: legacyIdentifier),
        library: URL = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
    ) -> Bool {
        guard bundleIdentifier == currentIdentifier, !defaults.bool(forKey: completedKey) else { return true }

        for (key, value) in legacyPreferences ?? [:] where defaults.object(forKey: key) == nil {
            defaults.set(value, forKey: key)
        }

        let fileManager = FileManager.default
        let webKit = library.appendingPathComponent("WebKit", isDirectory: true)
        let source = webKit.appendingPathComponent(legacyIdentifier, isDirectory: true)
        let destination = webKit.appendingPathComponent(currentIdentifier, isDirectory: true)
        // Only a definite absence means there is nothing to copy. A folder
        // that cannot be read must not be mistaken for a fresh install.
        let legacyStoreExists: Bool
        do {
            _ = try fileManager.attributesOfItem(atPath: source.path)
            legacyStoreExists = true
        } catch CocoaError.fileReadNoSuchFile {
            legacyStoreExists = false
        } catch {
            DashboardLog.app.error("Could not check for widgets from \(legacyIdentifier, privacy: .public): \(error.localizedDescription, privacy: .public)")
            return false
        }
        if legacyStoreExists, !fileManager.fileExists(atPath: destination.path) {
            // Copy beside the destination first, so an interrupted copy never
            // leaves a partial store that a later launch would keep.
            let partial = webKit.appendingPathComponent(".\(currentIdentifier).migrating-\(UUID().uuidString)", isDirectory: true)
            do {
                try fileManager.copyItem(at: source, to: partial)
                try fileManager.moveItem(at: partial, to: destination)
            } catch {
                try? fileManager.removeItem(at: partial)
                DashboardLog.app.error("Could not copy widgets from \(legacyIdentifier, privacy: .public): \(error.localizedDescription, privacy: .public)")
                return false
            }
        }

        defaults.set(true, forKey: completedKey)
        return true
    }
}
