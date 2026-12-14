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

    static func thumbnail(_ url: URL, bound: Int) -> CGImage? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
        return thumbnail(source, bound: bound)
    }

    private static func thumbnail(_ source: CGImageSource, bound: Int) -> CGImage? {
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
            var destination = local.drafts[id] ?? Draft()
            destination.files.append(value)
            setDraft(destination, in: id)
        } catch { report(error) }
    }
}

@MainActor final class Thumbnails {
    private let cache = NSCache<NSString, CGImage>()
    private var revision = 0

    init() {
        cache.countLimit = 48
        cache.totalCostLimit = 24 * Upload.megabyte
    }

    private func key(_ file: Attachment, _ thread: String, _ message: String) -> NSString {
        if file.kind == "image", let asset = file.assetName { return ("image/" + asset) as NSString }
        return ([thread, message, file.kind, file.path].joined(separator: "\u{0}")) as NSString
    }

    func cached(_ file: Attachment, thread: String, message: String) -> CGImage? {
        cache.object(forKey: key(file, thread, message))
    }

    func store(_ image: CGImage, for file: Attachment, thread: String, message: String) {
        cache.setObject(image, forKey: key(file, thread, message), cost: image.bytesPerRow * image.height)
    }

    func load(_ file: Attachment, thread: String, message: String, using server: Server) async throws -> CGImage {
        if let hit = cached(file, thread: thread, message: message) { return hit }
        let generation = revision
        let image = try await server.thumbnail(file, thread: thread, message: message)
        try Task.checkCancellation()
        if generation == revision { store(image, for: file, thread: thread, message: message) }
        return image
    }

    func clear() {
        revision += 1
        cache.removeAllObjects()
    }
}

extension Server {
    func thumbnail(_ file: Attachment, thread: String, message: String) async throws -> CGImage {
        guard file.imageFile else { throw ClientError.invalidFile }
        let url = try await export(file, thread: thread, message: message)
        defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        try Task.checkCancellation()
        guard let image = Upload.thumbnail(url, bound: 640) else { throw ClientError.invalidFile }
        return image
    }
}
