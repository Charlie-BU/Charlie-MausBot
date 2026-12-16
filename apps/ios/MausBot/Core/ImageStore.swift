import Foundation
import CryptoKit
import ImageIO

private func digest(_ key: String) -> String {
    SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
}

private extension Connection {
    var mediaKey: String { digest([origin.absoluteString, deviceID, token].joined(separator: "\u{0}")) }
}

actor UploadPreviews {
    private let directory: URL
    private var closed = false
    private let capacity: Int

    init(connection: Connection, root: URL = .cachesDirectory, capacity: Int = 256 * Upload.megabyte) {
        directory = root.appending(path: "MausBot-Documents").appending(path: connection.mediaKey, directoryHint: .isDirectory)
        self.capacity = capacity
    }

    private func location(_ file: Attachment, in thread: String) -> URL {
        directory.appending(component: digest(thread + "\u{0}" + file.path))
    }

    func insert(_ data: Data, for file: Attachment, in thread: String) throws {
        guard !closed, !thread.isEmpty, file.kind == "file", !file.imageFile,
              !data.isEmpty, data.count <= min(capacity, Upload.fileMaximum) else { throw ClientError.invalidFile }
        let target = location(file, in: thread)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        #if os(iOS)
        try data.write(to: target, options: [.atomic, .completeFileProtection])
        #else
        try data.write(to: target, options: .atomic)
        #endif
        let keys: Set<URLResourceKey> = [.fileSizeKey, .contentModificationDateKey, .isRegularFileKey]
        let children = try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: Array(keys))
        let entries = children.compactMap { url -> (URL, Date, Int)? in
            guard url.lastPathComponent != target.lastPathComponent, let info = try? url.resourceValues(forKeys: keys),
                  info.isRegularFile == true, let date = info.contentModificationDate, let size = info.fileSize else { return nil }
            return (url, date, size)
        }
        var remaining = capacity - data.count
        for (url, date, size) in entries.sorted(by: { $0.1 > $1.1 }) {
            if remaining >= size && !expired(date) { remaining -= size }
            else { try? FileManager.default.removeItem(at: url) }
        }
    }

    private func expired(_ date: Date) -> Bool { Date.now.timeIntervalSince(date) > 7 * 24 * 60 * 60 }

    func export(_ file: Attachment, in thread: String) throws -> URL? {
        guard !closed, file.kind == "file", !thread.isEmpty else { return nil }
        let source = location(file, in: thread)
        guard let info = try? source.resourceValues(forKeys: [.contentModificationDateKey, .isRegularFileKey]),
              info.isRegularFile == true, let date = info.contentModificationDate else { return nil }
        guard !expired(date) else { remove(file, in: thread); return nil }
        return try Server.previewFile(file) { target in
            try FileManager.default.copyItem(at: source, to: target)
        }
    }

    func remove(_ file: Attachment, in thread: String) {
        guard !closed else { return }
        try? FileManager.default.removeItem(at: location(file, in: thread))
    }

    func erase() {
        closed = true
        try? FileManager.default.removeItem(at: directory)
    }
}

struct ChatImage: Hashable, Identifiable, Sendable {
    let file: Attachment
    let thread: String
    let message: String
    var id: String { [thread, message, file.kind, file.path].joined(separator: "\u{0}") }

    var cacheKey: String {
        if file.kind == "image", let name = file.assetName {
            return "image/" + name
        }
        return id
    }
}

actor ImageStore {
    private struct Download {
        let id = UUID()
        let task: Task<Data, Error>
    }
    private let directory: URL
    private var requests = [String: Download]()
    private var cleared = false
    private let maximum: Int
    private let lifetime: TimeInterval = 30 * 24 * 60 * 60
    private var records: [String: (date: Date, size: Int)]?
    private var total = 0
    private let memory = NSCache<NSString, NSData>()

    init(connection: Connection, root: URL = .cachesDirectory, limit: Int = 128 * Upload.megabyte) {
        directory = root.appending(path: "MausBot-Images").appending(path: connection.mediaKey, directoryHint: .isDirectory)
        maximum = limit
        memory.totalCostLimit = 12 * Upload.megabyte
        memory.countLimit = 18
    }

    func data(for image: ChatImage, using server: Server, online: Bool = true) async throws -> Data {
        try await data(for: image, online: online) {
            let url = try await server.export(image.file, thread: image.thread, message: image.message)
            defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
            guard let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
                  (1...Upload.fileMaximum).contains(size) else { throw ClientError.invalidFile }
            return try Data(contentsOf: url, options: .mappedIfSafe)
        }
    }

    func data(for image: ChatImage, online: Bool = true, fetch: @escaping @Sendable () async throws -> Data) async throws -> Data {
        guard !cleared, image.file.imageFile else { throw ClientError.invalidFile }
        try Task.checkCancellation()
        let key = digest(image.cacheKey)
        if let data = memory.object(forKey: key as NSString) { return data as Data }
        if let job = requests[key] { return try await job.task.value }
        if let hit = read(key) { return hit }
        guard online else { throw URLError(.notConnectedToInternet) }
        let job = Download(task: Task.detached(priority: Task.currentPriority) {
            let bytes = try await fetch()
            try Task.checkCancellation()
            guard Self.valid(bytes) else { throw ClientError.invalidFile }
            return bytes
        })
        requests[key] = job
        defer { if requests[key]?.id == job.id { requests[key] = nil } }
        let bytes = try await job.task.value
        guard !cleared, requests[key]?.id == job.id else { throw CancellationError() }
        save(bytes, key: key)
        return bytes
    }

    func insert(_ bytes: Data, for image: ChatImage) {
        guard !cleared, Self.valid(bytes) else { return }
        save(bytes, key: digest(image.cacheKey))
    }

    nonisolated private static func valid(_ bytes: Data) -> Bool {
        guard !bytes.isEmpty, bytes.count <= Upload.fileMaximum,
              let source = CGImageSourceCreateWithData(bytes as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              CGImageSourceGetCount(source) > 0,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int,
              width > 0, height > 0, width <= 150_000_000 / height else { return false }
        return true
    }

    private func read(_ key: String) -> Data? {
        prepare()
        guard let record = records?[key] else { return nil }
        let file = directory.appending(component: key)
        let now = Date.now
        guard now.timeIntervalSince(record.date) < lifetime,
              let bytes = try? Data(contentsOf: file, options: .mappedIfSafe), Self.valid(bytes) else {
            evict(key)
            return nil
        }
        records?[key] = (now, record.size)
        try? FileManager.default.setAttributes([.modificationDate: now], ofItemAtPath: file.path)
        keep(bytes, key: key)
        return bytes
    }

    private func keep(_ data: Data, key: String) {
        if data.count <= 6 * Upload.megabyte { memory.setObject(data as NSData, forKey: key as NSString, cost: data.count) }
    }

    private func save(_ data: Data, key: String) {
        keep(data, key: key)
        guard data.count <= maximum else { return }
        prepare()
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let target = directory.appending(component: key)
            #if os(iOS)
            try data.write(to: target, options: [.atomic, .completeFileProtection])
            #else
            try data.write(to: target, options: .atomic)
            #endif
            total += data.count - (records?[key]?.size ?? 0)
            records?[key] = (.now, data.count)
            trim()
        } catch { return }
    }

    private func prepare() {
        guard records == nil else { return }
        records = [:]
        let keys: Set<URLResourceKey> = [.contentModificationDateKey, .fileSizeKey, .isRegularFileKey]
        let children = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: Array(keys))) ?? []
        let cutoff = Date.now.addingTimeInterval(-lifetime)
        for url in children {
            guard let attributes = try? url.resourceValues(forKeys: keys), attributes.isRegularFile == true else { continue }
            let key = url.lastPathComponent
            guard let date = attributes.contentModificationDate, date >= cutoff,
                  let bytes = attributes.fileSize, bytes > 0, bytes <= maximum else {
                try? FileManager.default.removeItem(at: url)
                continue
            }
            records?[key] = (date, bytes)
            total += bytes
        }
        trim()
    }

    private func evict(_ key: String) {
        if let item = records?.removeValue(forKey: key) { total -= item.size }
        try? FileManager.default.removeItem(at: directory.appending(component: key))
    }

    private func trim() {
        guard total > maximum, let records else { return }
        for (key, _) in records.sorted(by: { $0.value.date < $1.value.date }) {
            if total <= maximum { break }
            evict(key)
        }
    }

    func trimMemory() { memory.removeAllObjects() }

    func releaseMemory() {
        trimMemory()
        requests.values.forEach { $0.task.cancel() }
        requests.removeAll()
    }

    func erase() {
        cleared = true
        releaseMemory()
        records = nil
        total = 0
        try? FileManager.default.removeItem(at: directory)
    }
}
