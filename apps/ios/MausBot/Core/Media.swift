import Foundation
import ImageIO
import UniformTypeIdentifiers

struct Upload: Sendable {
    let data: Data
    let name: String
    let mime: String
    let image: Bool
    static let megabyte = 1024 * 1024
    static let fileMaximum = 100 * megabyte
    static let imageMaximum = 10 * megabyte
    static let totalImages = 40 * megabyte

    static func read(_ url: URL) async throws -> Upload {
        let reading = url.startAccessingSecurityScopedResource()
        defer { if reading { url.stopAccessingSecurityScopedResource() } }
        let info = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey, .contentTypeKey])
        guard info.isRegularFile == true, let size = info.fileSize, size > 0,
              size <= fileMaximum else { throw ClientError.invalidFile }
        let data = try Data(contentsOf: url, options: .mappedIfSafe)
        let type = info.contentType ?? UTType(filenameExtension: url.pathExtension)
        if type?.conforms(to: .image) == true {
            return try await photo(data, name: url.lastPathComponent)
        }
        return Upload(data: data, name: url.lastPathComponent,
                      mime: type?.preferredMIMEType ?? "application/octet-stream", image: false)
    }

    static func thumbnail(_ data: Data, bound: Int) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return thumbnail(source, bound: bound)
    }

    fileprivate static func thumbnail(_ source: CGImageSource, bound: Int) -> CGImage? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: bound
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }

    static func photo(_ data: Data, name: String? = nil) async throws -> Upload {
        guard data.count <= fileMaximum,
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              let identifier = CGImageSourceGetType(source), let type = UTType(identifier as String)
        else { throw ClientError.invalidFile }
        let base = (name as NSString?)?.deletingPathExtension.nonempty ?? "照片"
        if [UTType.png, .jpeg, .gif, .webP].contains(type), data.count <= imageMaximum,
           let mime = type.preferredMIMEType, let ext = type.preferredFilenameExtension {
            return Upload(data: data, name: base + "." + ext, mime: mime, image: true)
        }
        guard let pixels = thumbnail(data, bound: 3072) else { throw ClientError.invalidFile }
        let output = NSMutableData()
        guard let target = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil) else {
            throw ClientError.invalidFile
        }
        CGImageDestinationAddImage(target, pixels, [kCGImageDestinationLossyCompressionQuality: 0.86] as CFDictionary)
        guard CGImageDestinationFinalize(target), output.length <= imageMaximum else { throw ClientError.invalidFile }
        return Upload(data: output as Data, name: base + ".jpg", mime: "image/jpeg", image: true)
    }
}

enum EngineIcon: Decodable {
    case preset(String)
    case custom(CGImage)
    case unavailable

    private struct Payload: Decodable {
        let kind: String
        let preset: String?
        let dataUrl: String?
    }

    init(from decoder: Decoder) throws {
        guard let payload = try? Payload(from: decoder) else { self = .unavailable; return }
        if payload.kind == "preset", let key = payload.preset?.nonempty {
            self = .preset(key)
            return
        }
        let limit = 128 * 1024
        guard payload.kind == "custom", let url = payload.dataUrl,
              let type = [UTType.png, .jpeg, .webP].first(where: {
                  url.hasPrefix("data:" + ($0.preferredMIMEType ?? "") + ";base64,")
              }), let comma = url.firstIndex(of: ",") else { self = .unavailable; return }
        let encoded = url[url.index(after: comma)...]
        guard encoded.utf8.count <= (limit + 2) / 3 * 4,
              let bytes = Data(base64Encoded: String(encoded)), bytes.count <= limit,
              let source = CGImageSourceCreateWithData(bytes as CFData, nil),
              CGImageSourceGetType(source) as String? == type.identifier,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int, (1...1024).contains(width),
              let height = properties[kCGImagePropertyPixelHeight] as? Int, (1...1024).contains(height),
              let image = Upload.thumbnail(source, bound: 96) else { self = .unavailable; return }
        self = .custom(image)
    }
}

struct ImageBudget {
    private(set) var count = 0
    private(set) var bytes = 0

    mutating func reserve(_ size: Int, existing: [Attachment]) -> Bool {
        guard (1...Upload.imageMaximum).contains(size) else { return false }
        let images = existing.filter { $0.kind == "image" }
        guard count + images.count < 10 else { return false }
        var remaining = Upload.totalImages - bytes - size
        for file in images {
            if let length = file.size {
                guard (0...Upload.imageMaximum).contains(length) else { return false }
                remaining -= length
            }
        }
        guard remaining >= 0 else { return false }
        count += 1
        bytes += size
        return true
    }

    mutating func release(_ size: Int) {
        count -= 1
        bytes -= size
    }
}

extension Workspace {
    func upload(in id: String, prepare: @escaping @MainActor () async throws -> Upload) async {
        guard online else { notice = "请在重新连接后添加附件。"; return }
        guard !id.isEmpty, !closed else { return }
        uploading[id, default: 0] += 1
        defer {
            uploading[id, default: 1] -= 1
            if uploading[id] == 0 { uploading[id] = nil }
        }
        do {
            let file = try await prepare()
            try Task.checkCancellation()
            guard online else { return }
            let existing = local.drafts[id]?.files ?? []
            if file.image && !reservedImages[id, default: ImageBudget()].reserve(file.data.count, existing: existing) {
                notice = "每条消息最多添加 10 张图片，共 40 MB。"
                return
            }
            defer {
                if file.image {
                    reservedImages[id]?.release(file.data.count)
                    if reservedImages[id]?.count == 0 { reservedImages[id] = nil }
                }
            }
            let value = try await server.upload(file.data, name: file.name, mime: file.mime,
                                                 image: file.image, uploadID: UUID().uuidString)
            try Task.checkCancellation()
            guard !closed, status != .revoked else { return }
            if value.imageFile {
                await thumbnails.originals.insert(file.data, for: ChatImage(file: value, thread: id, message: ""))
            } else {
                do { try await documents.insert(file.data, for: value, in: id) }
                catch { if !closed { notice = "附件已上传，本机无法存储预览。" } }
            }
            guard !closed else { return }
            var destination = local.drafts[id] ?? Draft()
            destination.files.append(value)
            setDraft(destination, in: id)
        } catch { report(error) }
    }
}

@MainActor final class Thumbnails {
    let originals: ImageStore
    private let cache = NSCache<NSString, CGImage>()
    private var revision = 0
    private var flights: [String: Task<CGImage, Error>] = [:]
    private var prefetching = Set<String>()
    private var upcoming: [ChatImage] = []

    init(connection: Connection, root: URL = .cachesDirectory) {
        originals = ImageStore(connection: connection, root: root)
        cache.countLimit = 72
        cache.totalCostLimit = 36 * Upload.megabyte
    }

    func cached(_ file: Attachment, thread: String, message: String) -> CGImage? {
        let key = ChatImage(file: file, thread: thread, message: message).cacheKey
        return cache.object(forKey: key as NSString)
    }

    func store(_ image: CGImage, for file: Attachment, thread: String, message: String) {
        let key = ChatImage(file: file, thread: thread, message: message).cacheKey
        cache.setObject(image, forKey: key as NSString, cost: image.bytesPerRow * image.height)
    }

    func load(_ file: Attachment, thread: String, message: String, using server: Server, online: Bool = true) async throws -> CGImage {
        if let hit = cached(file, thread: thread, message: message) { return hit }
        let item = ChatImage(file: file, thread: thread, message: message)
        let key = item.cacheKey
        if let job = flights[key] { return try await job.value }
        let generation = revision
        let job = Task.detached(priority: Task.currentPriority) { [originals] in
            let data = try await originals.data(for: item, using: server, online: online)
            try Task.checkCancellation()
            guard let pixels = Upload.thumbnail(data, bound: 720) else { throw ClientError.invalidFile }
            return pixels
        }
        flights[key] = job
        defer { if generation == revision { flights[key] = nil } }
        let image = try await job.value
        guard generation == revision else { throw CancellationError() }
        store(image, for: file, thread: thread, message: message)
        return image
    }

    func prefetch(_ items: [ChatImage], using server: Server) {
        guard let current = items.first?.thread else { return }
        var seen = prefetching
        var queued = [ChatImage]()
        for item in items + upcoming where item.thread == current {
            guard seen.insert(item.cacheKey).inserted, flights[item.cacheKey] == nil,
                  cached(item.file, thread: item.thread, message: item.message) == nil else { continue }
            queued.append(item)
            if queued.count == 12 { break }
        }
        upcoming = queued
        startPrefetch(using: server)
    }

    private func startPrefetch(using server: Server) {
        while prefetching.count < 3, !upcoming.isEmpty {
            let item = upcoming.removeFirst()
            guard flights[item.cacheKey] == nil, cached(item.file, thread: item.thread, message: item.message) == nil,
                  prefetching.insert(item.cacheKey).inserted else { continue }
            let generation = revision
            Task(priority: .utility) { [weak self] in
                guard let self, generation == revision else { return }
                _ = try? await load(item.file, thread: item.thread, message: item.message, using: server)
                guard generation == revision else { return }
                prefetching.remove(item.cacheKey)
                startPrefetch(using: server)
            }
        }
    }

    func releaseMemory() {
        cache.removeAllObjects()
        upcoming.removeAll()
        Task { [originals] in await originals.trimMemory() }
    }

    func clear() {
        revision += 1
        flights.values.forEach { $0.cancel() }
        flights.removeAll()
        prefetching.removeAll()
        upcoming.removeAll()
        cache.removeAllObjects()
        Task { [originals] in await originals.releaseMemory() }
    }

    func erase() {
        clear()
        Task { [originals] in await originals.erase() }
    }
}
