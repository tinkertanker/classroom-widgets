import AppKit
import CryptoKit
import Foundation

@MainActor
final class UpdateController {
    private static let latestReleaseURL = URL(string: "https://api.github.com/repos/tinkertanker/classroom-widgets/releases/latest")!
    private let prepareForTermination: () async -> Bool
    private let cancelTermination: () -> Void
    private let applicationBundle: Bundle
    private let loadRelease: @MainActor (URLRequest) async throws -> (Data, URLResponse)
    private let presentAlert: @MainActor (NSAlert) -> NSApplication.ModalResponse
    private let openDownloads: @MainActor (URL) -> Void
    private let updateAvailable: @MainActor (String?) -> Void
    private let installUpdate: (@MainActor (GitHubAsset, String) async throws -> Void)?
    private let downloadUpdate: @MainActor (URLRequest) async throws -> (URL, URLResponse)
    private let stagingRoot: URL
    private let launchHelper: @MainActor (Process) throws -> Void
    private let terminate: @MainActor () -> Void
    private var checking = false

    init(
        prepareForTermination: @escaping () async -> Bool,
        cancelTermination: @escaping () -> Void,
        applicationBundle: Bundle = .main,
        loadRelease: @escaping @MainActor (URLRequest) async throws -> (Data, URLResponse) = {
            try await URLSession.shared.data(for: $0)
        },
        presentAlert: @escaping @MainActor (NSAlert) -> NSApplication.ModalResponse = { $0.runModal() },
        openDownloads: @escaping @MainActor (URL) -> Void = { NSWorkspace.shared.open($0) },
        updateAvailable: @escaping @MainActor (String?) -> Void = { _ in },
        installUpdate: (@MainActor (GitHubAsset, String) async throws -> Void)? = nil,
        downloadUpdate: @escaping @MainActor (URLRequest) async throws -> (URL, URLResponse) = {
            try await URLSession.shared.download(for: $0)
        },
        stagingRoot: URL = FileManager.default.temporaryDirectory,
        launchHelper: @escaping @MainActor (Process) throws -> Void = { try $0.run() },
        terminate: @escaping @MainActor () -> Void = { NSApp.terminate(nil) }
    ) {
        self.prepareForTermination = prepareForTermination
        self.cancelTermination = cancelTermination
        self.applicationBundle = applicationBundle
        self.loadRelease = loadRelease
        self.presentAlert = presentAlert
        self.openDownloads = openDownloads
        self.updateAvailable = updateAvailable
        self.installUpdate = installUpdate
        self.downloadUpdate = downloadUpdate
        self.stagingRoot = stagingRoot
        self.launchHelper = launchHelper
        self.terminate = terminate
    }

    func check(manual: Bool = false) async {
        guard !checking else { return }
        guard applicationBundle.bundleURL.pathExtension == "app" else { return }
        checking = true
        defer { checking = false }

        do {
            var request = URLRequest(url: Self.latestReleaseURL)
            request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
            request.setValue("ClassroomWidgets/\(currentVersion)", forHTTPHeaderField: "User-Agent")
            let (data, response) = try await loadRelease(request)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                throw UpdateError.invalidResponse
            }
            let release = try JSONDecoder().decode(GitHubRelease.self, from: data)
            let availableVersion = release.tagName.hasPrefix("v") ? String(release.tagName.dropFirst()) : release.tagName
            guard Self.versionParts(availableVersion) != nil, Self.versionParts(currentVersion) != nil else {
                throw UpdateError.invalidResponse
            }
            guard Self.isNewerVersion(availableVersion, than: currentVersion) else {
                updateAvailable(nil)
                if manual { showMessage(title: "Classroom Widgets is up to date", detail: "Version \(currentVersion) is the latest version.") }
                return
            }
            // From the move to com.tinkertanker.ClassroomWidgets on, releases
            // attach that build as `-mac.zip`, and keep `-macos.zip` on
            // sg.tk.classroomwidgets for updaters that predate the move. An
            // install already on the new identifier can only use `-mac.zip`.
            let suffixes = applicationBundle.bundleIdentifier == "com.tinkertanker.ClassroomWidgets" ? ["mac"] : ["mac", "macos"]
            guard let asset = suffixes.lazy.compactMap({ suffix in
                release.assets.first(where: {
                    $0.name == "ClassroomWidgets-v\(availableVersion)-\(suffix).zip" && Self.hasUsableDigest($0.digest)
                })
            }).first else {
                updateAvailable(nil)
                if manual {
                    showReleaseFallback(release.htmlURL, detail: "Version \(availableVersion) is available, but its macOS update is not attached yet.")
                }
                return
            }
            updateAvailable(availableVersion)
            guard manual else { return }

            let alert = NSAlert()
            alert.messageText = "Classroom Widgets \(availableVersion) is available."
            alert.informativeText = "You are using version \(currentVersion). The update will be downloaded and the app will restart."
            alert.addButton(withTitle: "Install and Restart")
            alert.addButton(withTitle: "Later")
            NSApp.activate(ignoringOtherApps: true)
            guard presentAlert(alert) == .alertFirstButtonReturn else { return }
            do {
                if let installUpdate {
                    try await installUpdate(asset, availableVersion)
                } else {
                    try await downloadAndInstall(asset: asset, version: availableVersion)
                }
            } catch {
                DashboardLog.app.error("Update installation failed: \(error.localizedDescription, privacy: .public)")
                showReleaseFallback(
                    release.htmlURL, detail: error.localizedDescription, title: "Unable to install update"
                )
            }
        } catch {
            DashboardLog.app.error("Update check failed: \(error.localizedDescription, privacy: .public)")
            if manual { showMessage(title: "Unable to check for updates", detail: "Check your connection and try again.") }
        }
    }

    static func isNewerVersion(_ candidate: String, than current: String) -> Bool {
        guard let candidateParts = versionParts(candidate), let currentParts = versionParts(current) else { return false }
        return candidateParts.lexicographicallyPrecedes(currentParts) == false && candidateParts != currentParts
    }

    private var currentVersion: String {
        applicationBundle.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.0.0"
    }

    private func downloadAndInstall(asset: GitHubAsset, version: String) async throws {
        let fileManager = FileManager.default
        let target = applicationBundle.bundleURL
        // Fail before downloading when the app cannot replace itself, for
        // example a standard user without write access to /Applications.
        guard Self.canReplace(target) else { throw UpdateError.readOnlyApplication }
        removeStaleStaging()

        var request = URLRequest(url: asset.downloadURL)
        request.setValue("ClassroomWidgets/\(currentVersion)", forHTTPHeaderField: "User-Agent")
        let (download, response) = try await downloadUpdate(request)
        defer { try? fileManager.removeItem(at: download) }
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { throw UpdateError.invalidResponse }

        let staging = stagingRoot.appendingPathComponent("classroom-widgets-update-\(UUID().uuidString)", isDirectory: true)
        try fileManager.createDirectory(at: staging, withIntermediateDirectories: true)
        // The staging folder belongs to this method until the helper starts;
        // after that the helper removes it once the swap is done.
        var helperOwnsStaging = false
        defer {
            if !helperOwnsStaging { try? fileManager.removeItem(at: staging) }
        }
        let archive = staging.appendingPathComponent(asset.name)
        try fileManager.moveItem(at: download, to: archive)
        guard let expectedDigest = asset.digest, Self.hasUsableDigest(expectedDigest) else {
            throw UpdateError.checksumMismatch
        }
        guard try await Self.offMain({ try Self.sha256Digest(of: archive) }) == expectedDigest else {
            throw UpdateError.checksumMismatch
        }
        try await Self.offMain { try Self.run("/usr/bin/ditto", arguments: ["-x", "-k", archive.path, staging.path]) }

        let replacement = staging.appendingPathComponent("Classroom Widgets Dashboard.app", isDirectory: true)
        guard let replacementBundle = Bundle(url: replacement),
              Self.acceptsReplacement(replacementBundle.bundleIdentifier, for: applicationBundle.bundleIdentifier),
              replacementBundle.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String == version else {
            throw UpdateError.invalidApplication
        }
        try await Self.offMain { try Self.run("/usr/bin/codesign", arguments: ["--verify", "--deep", "--strict", replacement.path]) }
        if let installedTeam = try await Self.offMain({ try Self.signingTeam(at: target) }),
           try await Self.offMain({ try Self.signingTeam(at: replacement) }) != installedTeam {
            throw UpdateError.invalidApplication
        }

        // Checked again: the folder's permissions can change during the download.
        guard Self.canReplace(target) else { throw UpdateError.readOnlyApplication }
        let script = staging.appendingPathComponent("install-update.sh")
        let backup = target.deletingLastPathComponent().appendingPathComponent(".\(target.lastPathComponent).previous-\(UUID().uuidString)")
        try Self.helperScript.write(to: script, atomically: true, encoding: .utf8)
        try fileManager.setAttributes([.posixPermissions: 0o700], ofItemAtPath: script.path)
        let helper = Process()
        helper.executableURL = URL(fileURLWithPath: "/bin/sh")
        helper.arguments = [script.path, String(ProcessInfo.processInfo.processIdentifier), replacement.path, target.path, staging.path, backup.path]
        guard await prepareForTermination() else { throw UpdateError.unableToQuit }
        do {
            try launchHelper(helper)
        } catch {
            cancelTermination()
            throw error
        }
        helperOwnsStaging = true
        terminate()
    }

    /// Removes staging folders that an earlier attempt left behind, for
    /// example when the app was force-quit mid-update or by versions before
    /// this cleanup existed. Only folders older than a day are touched, so a
    /// helper that is still installing is never affected.
    private func removeStaleStaging() {
        let fileManager = FileManager.default
        guard let entries = try? fileManager.contentsOfDirectory(
            at: stagingRoot, includingPropertiesForKeys: [.contentModificationDateKey], options: [.skipsHiddenFiles]
        ) else { return }
        let cutoff = Date().addingTimeInterval(-Self.staleStagingAge)
        for entry in entries where entry.lastPathComponent.hasPrefix("classroom-widgets-update-") {
            guard let modified = try? entry.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate,
                  modified < cutoff else { continue }
            try? fileManager.removeItem(at: entry)
        }
    }

    private static let staleStagingAge: TimeInterval = 24 * 60 * 60

    private static func canReplace(_ target: URL) -> Bool {
        target.pathExtension == "app" && FileManager.default.isWritableFile(atPath: target.deletingLastPathComponent().path)
    }

    /// Runs blocking file and process work off the main thread, so the menu
    /// bar and widgets keep responding while an update unpacks and verifies.
    private static func offMain<T: Sendable>(_ work: @escaping @Sendable () throws -> T) async throws -> T {
        try await Task.detached(operation: work).value
    }

    /// Hashes the archive in 1 MB chunks instead of reading it into memory.
    private nonisolated static func sha256Digest(of file: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: file)
        defer { try? handle.close() }
        var hasher = SHA256()
        while let chunk = try handle.read(upToCount: 1 << 20), !chunk.isEmpty {
            hasher.update(data: chunk)
        }
        return "sha256:" + hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }

    private func showReleaseFallback(_ url: URL, detail: String, title: String = "Update available") {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = detail
        alert.addButton(withTitle: "Open Downloads")
        alert.addButton(withTitle: "Cancel")
        if presentAlert(alert) == .alertFirstButtonReturn { openDownloads(url) }
    }

    private func showMessage(title: String, detail: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = detail
        _ = presentAlert(alert)
    }

    private nonisolated static func run(_ executable: String, arguments: [String]) throws {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: executable)
        process.arguments = arguments
        try process.run()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { throw UpdateError.commandFailed(executable) }
    }

    private nonisolated static func signingTeam(at application: URL) throws -> String? {
        let process = Process()
        let output = Pipe()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/codesign")
        process.arguments = ["-dv", "--verbose=4", application.path]
        process.standardError = output
        try process.run()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { throw UpdateError.invalidApplication }
        let details = String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        return details.split(separator: "\n").first(where: { $0.hasPrefix("TeamIdentifier=") }).map { String($0.dropFirst("TeamIdentifier=".count)) }
    }

    /// An update must keep the installed app's bundle identifier, except for
    /// the one planned move from `sg.tk.classroomwidgets` to
    /// `com.tinkertanker.ClassroomWidgets`, which only goes forward.
    private static func acceptsReplacement(_ replacement: String?, for installed: String?) -> Bool {
        guard let replacement, let installed else { return false }
        return replacement == installed
            || (installed == "sg.tk.classroomwidgets" && replacement == "com.tinkertanker.ClassroomWidgets")
    }

    private static func versionParts(_ version: String) -> [Int]? {
        let components = version.split(separator: ".", omittingEmptySubsequences: false)
        guard components.count == 3,
              components.allSatisfy({ !$0.isEmpty && $0.utf8.allSatisfy { (48...57).contains($0) } }) else {
            return nil
        }
        let parts = components.compactMap { Int($0) }
        return parts.count == 3 ? parts : nil
    }

    private static func hasUsableDigest(_ digest: String?) -> Bool {
        guard let digest, digest.hasPrefix("sha256:"), digest.utf8.count == 71 else { return false }
        return digest.utf8.dropFirst("sha256:".utf8.count).allSatisfy {
            (48...57).contains($0) || (97...102).contains($0)
        }
    }

    private static let helperScript = """
    #!/bin/sh
    pid="$1"
    source="$2"
    target="$3"
    staging="$4"
    backup="$5"
    while kill -0 "$pid" 2>/dev/null; do sleep 1; done
    if ! mv "$target" "$backup"; then
      rm -rf "$staging"
      exit 1
    fi
    if /usr/bin/ditto "$source" "$target" && /usr/bin/open "$target"; then
      rm -rf "$backup"
    else
      rm -rf "$target"
      mv "$backup" "$target"
      /usr/bin/open "$target"
    fi
    rm -rf "$staging"
    """
}

private struct GitHubRelease: Decodable {
    let tagName: String
    let htmlURL: URL
    let assets: [GitHubAsset]

    enum CodingKeys: String, CodingKey {
        case tagName = "tag_name"
        case htmlURL = "html_url"
        case assets
    }
}

struct GitHubAsset: Decodable {
    let name: String
    let downloadURL: URL
    let digest: String?

    enum CodingKeys: String, CodingKey {
        case name
        case downloadURL = "browser_download_url"
        case digest
    }
}

enum UpdateError: LocalizedError {
    case invalidResponse
    case invalidApplication
    case readOnlyApplication
    case checksumMismatch
    case unableToQuit
    case commandFailed(String)

    var errorDescription: String? {
        switch self {
        case .invalidResponse: "The update server returned an invalid response."
        case .invalidApplication: "The downloaded application is not a valid Classroom Widgets update."
        case .readOnlyApplication:
            "Classroom Widgets cannot replace itself from this location. Move it to a writable Applications folder, then try again."
        case .checksumMismatch: "The downloaded update did not match its published checksum."
        case .unableToQuit: "Classroom Widgets could not save its state, so the update was cancelled."
        case .commandFailed(let command): "The update command failed: \(command)"
        }
    }
}
