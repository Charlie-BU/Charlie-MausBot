import Foundation
import ImageIO
import UniformTypeIdentifiers
#if os(iOS)
import UIKit
#endif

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

    mutating func reserve(_ size: Int, existing: [Attachment], queued: [PendingUpload] = []) -> Bool {
        guard (1...Upload.imageMaximum).contains(size) else { return false }
        let images = existing.filter { $0.kind == "image" }
        let queuedImages = queued.filter(\.image)
        guard count + images.count + queuedImages.count < 10 else { return false }
        var remaining = Upload.totalImages - bytes - size
        for file in images {
            if let length = file.size {
                guard (0...Upload.imageMaximum).contains(length) else { return false }
                remaining -= length
            }
        }
        for item in queuedImages {
            guard (0...Upload.imageMaximum).contains(item.size) else { return false }
            remaining -= item.size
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
    static let maxConcurrentUploads = 3
    private static let uploadRetryDelays: [UInt64] = [1, 3, 8]

    var hasActiveUploads: Bool {
        !uploadTasks.isEmpty || local.uploads.contains { $0.failure == nil } || preparingUploads.values.contains { $0 > 0 }
    }

    private var backgroundUploadActive: Bool {
        #if os(iOS)
        return backgroundUploadTask != .invalid
        #else
        return false
        #endif
    }

    func pendingUploads(in id: String) -> [PendingUpload] {
        local.uploads.filter { $0.thread == id }.sorted { $0.order < $1.order }
    }

    func syncUploadCounts() {
        var counts = preparingUploads.filter { $0.value > 0 }
        for item in local.uploads where item.failure == nil {
            counts[item.thread, default: 0] += 1
        }
        if uploading != counts { uploading = counts }
    }

    func pruneOrphanUploads() {
        if let store = file {
            local.uploads.removeAll { item in
                !FileManager.default.fileExists(atPath: store.uploadURL(for: item.id).path)
            }
            store.pruneUploads(keeping: Set(local.uploads.map(\.id)))
        }
        uploadSequence = max(uploadSequence, (local.uploads.map(\.order).max() ?? -1) + 1)
        syncUploadCounts()
    }

    func upload(in id: String, prepare: @escaping @Sendable @MainActor () async throws -> Upload) async {
        await enqueueUploads(in: id, items: [prepare])
    }

    func enqueueUploads(in id: String, items: [@Sendable @MainActor () async throws -> Upload]) async {
        guard !id.isEmpty, !closed, status != .revoked, !items.isEmpty else { return }
        let baseOrder = uploadSequence
        uploadSequence += items.count
        preparingUploads[id, default: 0] += items.count
        syncUploadCounts()

        await withTaskGroup(of: Void.self) { group in
            var nextIndex = 0
            let limit = min(Self.maxConcurrentUploads, items.count)
            while nextIndex < limit {
                let prepare = items[nextIndex]
                let order = baseOrder + nextIndex
                nextIndex += 1
                group.addTask {
                    await self.prepareAndStageUpload(in: id, order: order, prepare: prepare)
                }
            }
            while await group.next() != nil {
                guard nextIndex < items.count else { continue }
                let prepare = items[nextIndex]
                let order = baseOrder + nextIndex
                nextIndex += 1
                group.addTask {
                    await self.prepareAndStageUpload(in: id, order: order, prepare: prepare)
                }
            }
        }
        drainUploads()
    }

    private func prepareAndStageUpload(in id: String, order: Int,
                                       prepare: @Sendable @MainActor () async throws -> Upload) async {
        defer {
            preparingUploads[id, default: 1] -= 1
            if (preparingUploads[id] ?? 0) <= 0 { preparingUploads[id] = nil }
            syncUploadCounts()
            finishBackgroundUploadsIfDone()
        }
        do {
            let prepared = try await prepare()
            try Task.checkCancellation()
            guard !closed, status != .revoked else { return }
            let existing = local.drafts[id]?.files ?? []
            let queued = local.uploads.filter { $0.thread == id }
            var budget = ImageBudget()
            if prepared.image && !budget.reserve(prepared.data.count, existing: existing, queued: queued) {
                notice = "每条消息最多添加 10 张图片，共 40 MB。"
                return
            }
            let uploadID = UUID().uuidString
            if let store = file {
                let bytes = prepared.data
                try await Task.detached(priority: .utility) {
                    try store.writeUpload(bytes, id: uploadID)
                }.value
            } else {
                stagedUploadData[uploadID] = prepared.data
            }
            try Task.checkCancellation()
            guard !closed, status != .revoked else {
                file?.removeUpload(id: uploadID)
                stagedUploadData.removeValue(forKey: uploadID)
                return
            }
            // Re-check synchronously on MainActor after disk write so concurrent prepares cannot exceed the 10-image / 40 MB cap.
            if prepared.image {
                let latestExisting = local.drafts[id]?.files ?? []
                let latestQueued = local.uploads.filter { $0.thread == id }
                var latestBudget = ImageBudget()
                if !latestBudget.reserve(prepared.data.count, existing: latestExisting, queued: latestQueued) {
                    file?.removeUpload(id: uploadID)
                    stagedUploadData.removeValue(forKey: uploadID)
                    notice = "每条消息最多添加 10 张图片，共 40 MB。"
                    return
                }
            }
            let pending = PendingUpload(id: uploadID, thread: id, name: prepared.name, mime: prepared.mime,
                                        image: prepared.image, size: prepared.data.count, order: order)
            local.uploads.append(pending)
            syncUploadCounts()
            scheduleSave()
            if !online && !backgroundUploadActive {
                notice = "当前离线，附件已暂存，重连后将自动继续上传。"
            } else {
                drainUploads()
            }
        } catch {
            report(error)
        }
    }

    func drainUploads() {
        guard !closed, status != .revoked else { return }
        guard online || backgroundUploadActive else { return }
        while uploadTasks.count < Self.maxConcurrentUploads {
            guard let next = local.uploads
                .filter({ $0.failure == nil && uploadTasks[$0.id] == nil && !uploadBackoff.contains($0.id) })
                .min(by: { $0.order < $1.order }) else { break }
            let uploadID = next.id
            uploadTasks[uploadID] = Task { [weak self] in
                await self?.runUpload(uploadID)
            }
        }
    }

    private func runUpload(_ uploadID: String) async {
        defer {
            uploadTasks[uploadID] = nil
            syncUploadCounts()
            finishBackgroundUploadsIfDone()
            drainUploads()
        }
        guard let item = local.uploads.first(where: { $0.id == uploadID }), item.failure == nil else { return }
        let data: Data
        if let memory = stagedUploadData[uploadID] {
            data = memory
        } else if let store = file {
            do {
                data = try await Task.detached(priority: .utility) { try store.readUpload(id: uploadID) }.value
            } catch {
                markUploadFailed(uploadID, message: "本地附件已失效，请重新添加。")
                return
            }
        } else {
            markUploadFailed(uploadID, message: "本地附件已失效，请重新添加。")
            return
        }

        do {
            let value = try await server.upload(data, name: item.name, mime: item.mime,
                                                image: item.image, uploadID: item.id)
            try Task.checkCancellation()
            guard !closed, status != .revoked,
                  local.uploads.contains(where: { $0.id == uploadID }) else { return }
            if value.imageFile {
                await thumbnails.originals.insert(data, for: ChatImage(file: value, thread: item.thread, message: ""))
            } else {
                do { try await documents.insert(data, for: value, in: item.thread) }
                catch { if !closed { notice = "附件已上传，本机无法存储预览。" } }
            }
            guard !closed, status != .revoked,
                  let index = local.uploads.firstIndex(where: { $0.id == uploadID }) else { return }
            local.uploads.remove(at: index)
            file?.removeUpload(id: uploadID)
            stagedUploadData.removeValue(forKey: uploadID)

            var destination = local.drafts[item.thread] ?? Draft()
            uploadedOrder[item.thread, default: [:]][value.path] = item.order
            let orderMap = uploadedOrder[item.thread] ?? [:]
            if let insertAt = destination.files.firstIndex(where: { existing in
                guard let existingOrder = orderMap[existing.path] else { return false }
                return existingOrder > item.order
            }) {
                destination.files.insert(value, at: insertAt)
            } else {
                destination.files.append(value)
            }
            setDraft(destination, in: item.thread)
        } catch {
            if Task.isCancelled || closed || (error as? URLError)?.code == .cancelled { return }
            if case ClientError.server(401, _) = error { report(error); return }
            if (error as? LinkFailure)?.requiresPairing == true { report(error); return }
            // Keep queued for automatic resume when offline or disconnected.
            if !online && !backgroundUploadActive { return }
            if isRetryableUploadError(error), let idx = local.uploads.firstIndex(where: { $0.id == uploadID }) {
                let attempt = local.uploads[idx].attempts
                if attempt < Self.uploadRetryDelays.count {
                    local.uploads[idx].attempts = attempt + 1
                    scheduleSave()
                    let delay = Self.uploadRetryDelays[attempt]
                    uploadBackoff.insert(uploadID)
                    try? await Task.sleep(for: .seconds(delay))
                    uploadBackoff.remove(uploadID)
                    return
                }
            }
            markUploadFailed(uploadID, message: error.localizedDescription)
            notice = error.localizedDescription
        }
    }

    private func isRetryableUploadError(_ error: Error) -> Bool {
        if error is URLError || error is LinkFailure { return true }
        if case ClientError.server(let code, _) = error {
            return code == 408 || code == 429 || code >= 500
        }
        return false
    }

    private func markUploadFailed(_ uploadID: String, message: String) {
        guard let idx = local.uploads.firstIndex(where: { $0.id == uploadID }) else { return }
        local.uploads[idx].failure = message
        syncUploadCounts()
        scheduleSave()
    }

    func retryUpload(_ uploadID: String) {
        guard let idx = local.uploads.firstIndex(where: { $0.id == uploadID }) else { return }
        local.uploads[idx].failure = nil
        local.uploads[idx].attempts = 0
        uploadBackoff.remove(uploadID)
        syncUploadCounts()
        scheduleSave()
        drainUploads()
    }

    func cancelUpload(_ uploadID: String) {
        uploadTasks[uploadID]?.cancel()
        uploadTasks[uploadID] = nil
        uploadBackoff.remove(uploadID)
        local.uploads.removeAll { $0.id == uploadID }
        file?.removeUpload(id: uploadID)
        stagedUploadData.removeValue(forKey: uploadID)
        syncUploadCounts()
        scheduleSave()
        finishBackgroundUploadsIfDone()
    }

    func pauseUploadTasks() {
        for task in uploadTasks.values { task.cancel() }
        uploadTasks.removeAll()
        uploadBackoff.removeAll()
        endBackgroundUploadTask()
        syncUploadCounts()
    }

    func cancelAllUploads(eraseDisk: Bool) {
        pauseUploadTasks()
        preparingUploads.removeAll()
        if eraseDisk {
            for item in local.uploads { file?.removeUpload(id: item.id) }
            local.uploads.removeAll()
            stagedUploadData.removeAll()
            uploadedOrder.removeAll()
        }
        syncUploadCounts()
    }

    func suspendUploadsForBackground() -> Bool {
        #if os(iOS)
        guard hasActiveUploads, online else { return false }
        if backgroundUploadTask == .invalid {
            backgroundUploadTask = UIApplication.shared.beginBackgroundTask(withName: "MausBotUploads") { [weak self] in
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    self.pauseUploadTasks()
                    self.save()
                    self.finishBackgroundDisconnect()
                }
            }
        }
        guard backgroundUploadTask != .invalid else { return false }
        drainUploads()
        return true
        #else
        return false
        #endif
    }

    func endBackgroundUploadTask() {
        #if os(iOS)
        guard backgroundUploadTask != .invalid else { return }
        let id = backgroundUploadTask
        backgroundUploadTask = .invalid
        UIApplication.shared.endBackgroundTask(id)
        #endif
    }

    private func finishBackgroundUploadsIfDone() {
        guard !foreground, backgroundUploadActive, !hasActiveUploads else { return }
        endBackgroundUploadTask()
        save()
        finishBackgroundDisconnect()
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
