import CryptoKit
import Foundation

enum Appearance: String, Codable, CaseIterable {
    case system, light, dark
}

struct PendingUpload: Codable, Equatable, Identifiable, Sendable {
    let id: String
    let thread: String
    let name: String
    let mime: String
    let image: Bool
    let size: Int
    let order: Int
    var attempts: Int = 0
    var failure: String?
}

struct LocalState: Codable {
    var drafts: [String: Draft] = [:]
    var uploads: [PendingUpload] = []
    var pending: [Outgoing] = []
    var peers: [Peer] = []
    var recentThread: String?
    var recentMessages: [Message] = []
    var appearance: Appearance = .system
    var activeThread: String?
    private var navigationVersion = 1
    var alertsEnabled = true
    var remoteAlerts = false
    var pushRemovalPending = false
    var phoneApps: Set<String> = []
    var phoneInstallId: String?
    var phoneRegistered = false

    init() {}

    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        drafts = try fields.decodeIfPresent([String: Draft].self, forKey: .drafts) ?? [:]
        uploads = (try? fields.decode([PendingUpload].self, forKey: .uploads)) ?? []
        pending = try fields.decodeIfPresent([Outgoing].self, forKey: .pending) ?? []
        peers = (try? fields.decode([Peer].self, forKey: .peers)) ?? []
        recentThread = try? fields.decode(String.self, forKey: .recentThread)
        recentMessages = (try? fields.decode([Message].self, forKey: .recentMessages)) ?? []
        appearance = (try? fields.decode(Appearance.self, forKey: .appearance)) ?? .system
        alertsEnabled = (try? fields.decode(Bool.self, forKey: .alertsEnabled)) ?? true
        remoteAlerts = (try? fields.decode(Bool.self, forKey: .remoteAlerts)) ?? false
        pushRemovalPending = (try? fields.decode(Bool.self, forKey: .pushRemovalPending)) ?? false
        phoneApps = (try? fields.decode(Set<String>.self, forKey: .phoneApps)) ?? []
        phoneInstallId = try? fields.decode(String.self, forKey: .phoneInstallId)
        phoneRegistered = (try? fields.decode(Bool.self, forKey: .phoneRegistered)) ?? false
        if (try? fields.decode(Int.self, forKey: .navigationVersion)) == navigationVersion {
            activeThread = try? fields.decode(String.self, forKey: .activeThread)
        }
    }

    @discardableResult
    mutating func accept(_ messages: [Message], in thread: String) -> Bool {
        guard !pending.isEmpty else { return false }
        let before = pending.count
        let received = Set(messages.compactMap(\.sendId))
        pending.removeAll { $0.thread == thread && received.contains($0.id) }
        return pending.count != before
    }
}

struct LocalFile {
    private let url: URL
    let uploadsDirectory: URL

    init(connection: Connection, directory: URL = .applicationSupportDirectory) {
        let key = connection.origin.absoluteString + ":" + connection.deviceID
        let digest = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        url = directory.appending(path: digest + ".json")
        uploadsDirectory = directory.appending(path: digest + "-uploads", directoryHint: .isDirectory)
    }

    func uploadURL(for id: String) -> URL {
        uploadsDirectory.appending(path: id + ".bin")
    }

    func writeUpload(_ data: Data, id: String) throws {
        try FileManager.default.createDirectory(at: uploadsDirectory, withIntermediateDirectories: true)
        let target = uploadURL(for: id)
        #if os(iOS)
        // Keep readable during short background upload grace even if screen locks.
        try data.write(to: target, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        #else
        try data.write(to: target, options: [.atomic])
        #endif
        var file = target
        var settings = URLResourceValues()
        settings.isExcludedFromBackup = true
        try? file.setResourceValues(settings)
    }

    func readUpload(id: String) throws -> Data {
        try Data(contentsOf: uploadURL(for: id))
    }

    func removeUpload(id: String) {
        let target = uploadURL(for: id)
        if FileManager.default.fileExists(atPath: target.path) {
            try? FileManager.default.removeItem(at: target)
        }
    }

    func pruneUploads(keeping ids: Set<String>) {
        guard let entries = try? FileManager.default.contentsOfDirectory(at: uploadsDirectory, includingPropertiesForKeys: nil) else { return }
        for entry in entries {
            let id = entry.deletingPathExtension().lastPathComponent
            if !ids.contains(id) { try? FileManager.default.removeItem(at: entry) }
        }
    }

    func load() throws -> LocalState {
        do { return try JSONDecoder().decode(LocalState.self, from: Data(contentsOf: url)) }
        catch CocoaError.fileReadNoSuchFile { return LocalState() }
    }

    func write(_ state: LocalState) throws {
        try commit(JSONEncoder().encode(state))
    }

    func commit(_ data: Data) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        #if os(iOS)
        try data.write(to: url, options: [.atomic, .completeFileProtection])
        #else
        try data.write(to: url, options: .atomic)
        #endif
        var file = url
        var settings = URLResourceValues()
        settings.isExcludedFromBackup = true
        try file.setResourceValues(settings)
    }

    func clear() throws {
        if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
        if FileManager.default.fileExists(atPath: uploadsDirectory.path) {
            try? FileManager.default.removeItem(at: uploadsDirectory)
        }
    }
}
