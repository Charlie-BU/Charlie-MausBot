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

struct CachedThread: Codable, Equatable {
    var thread: String
    var messages: [Message]
    var hasMore = true

    var estimatedBytes: Int {
        messages.reduce(64) { total, item in
            let spokenBytes = item.call?.spoken?.reduce(0) { $0 + $1.text.utf8.count } ?? 0
            return total + 256 + spokenBytes + (item.text?.utf8.count ?? 0) + (item.tool?.output?.utf8.count ?? 0) +
                (item.tool?.input?.utf8.count ?? 0) + (item.compaction?.summary?.utf8.count ?? 0)
        }
    }
}

struct LocalState: Codable {
    static let maxCachedThreads = 24
    static let maxCachedMessages = 80
    static let maxCachedBytes = 1_500_000

    var drafts: [String: Draft] = [:]
    var uploads: [PendingUpload] = []
    var pending: [Outgoing] = []
    var peers: [Peer] = []
    var cachedThreads: [CachedThread] = []
    var appearance: Appearance = .system
    var activeThread: String?
    private var navigationVersion = 1
    var alertsEnabled = true
    var remoteAlerts = false
    var pushRemovalPending = false
    var phoneApps: Set<String> = []
    var phoneInstallId: String?
    var phoneRegistered = false

    private enum LegacyKeys: String, CodingKey { case recentThread, recentMessages }

    init() {}

    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        drafts = try fields.decodeIfPresent([String: Draft].self, forKey: .drafts) ?? [:]
        uploads = (try? fields.decode([PendingUpload].self, forKey: .uploads)) ?? []
        pending = try fields.decodeIfPresent([Outgoing].self, forKey: .pending) ?? []
        peers = (try? fields.decode([Peer].self, forKey: .peers)) ?? []
        if fields.contains(.cachedThreads) {
            cachedThreads = (try? fields.decode([CachedThread].self, forKey: .cachedThreads)) ?? []
            trimCache()
        } else if let legacy = try? decoder.container(keyedBy: LegacyKeys.self),
                  let id = (try? legacy.decode(String.self, forKey: .recentThread))?.nonempty {
            let saved = (try? legacy.decode([Message].self, forKey: .recentMessages)) ?? []
            cache(saved, hasMore: true, in: id)
        }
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

    func cached(_ thread: String) -> CachedThread? {
        cachedThreads.first { $0.thread == thread }
    }

    mutating func cache(_ messages: [Message], hasMore: Bool, in thread: String, promote: Bool = true) {
        guard !thread.isEmpty else { return }
        if messages.isEmpty {
            cachedThreads.removeAll { $0.thread == thread }
            return
        }
        let slice = messages.suffix(Self.maxCachedMessages).map { message in
            guard message.png != nil else { return message }
            var stripped = message
            stripped.png = nil
            return stripped
        }
        let entry = CachedThread(thread: thread, messages: slice, hasMore: hasMore || messages.count > slice.count)
        if !promote, let index = cachedThreads.firstIndex(where: { $0.thread == thread }) {
            cachedThreads[index] = entry
        } else {
            cachedThreads.removeAll { $0.thread == thread }
            cachedThreads.insert(entry, at: 0)
        }
        trimCache()
    }

    mutating func pruneCache(keeping valid: (String) -> Bool) {
        cachedThreads.removeAll { !valid($0.thread) }
    }

    private mutating func trimCache() {
        if cachedThreads.count > Self.maxCachedThreads {
            cachedThreads.removeSubrange(Self.maxCachedThreads...)
        }
        var used = 0
        for index in cachedThreads.indices {
            used += cachedThreads[index].estimatedBytes
            if index > 0 && used > Self.maxCachedBytes {
                cachedThreads.removeSubrange(index...)
                break
            }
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
