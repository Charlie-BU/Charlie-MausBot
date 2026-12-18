import CoreGraphics
import Foundation
import ImageIO
import Photos
import UniformTypeIdentifiers

struct PhonePhotoAlbumSnapshot: Equatable, Sendable {
    let id: String
    let title: String
    let kind: String
    let writable: Bool
    let count: Int

    func toJSON() -> PhoneJSON {
        .object([
            "id": .string(id),
            "title": .string(title),
            "kind": .string(kind),
            "writable": .bool(writable),
            "count": .int(count),
        ])
    }
}

struct PhonePhotoItemSnapshot: Equatable, Sendable {
    let id: String
    let mediaType: String
    let subtypes: [String]
    let createdAt: Date?
    let width: Int
    let height: Int
    let durationSeconds: Double?
    let isFavorite: Bool
    let latitude: Double?
    let longitude: Double?

    func toJSON() -> PhoneJSON {
        var fields: [String: PhoneJSON] = [
            "id": .string(id),
            "mediaType": .string(mediaType),
            "subtypes": .array(subtypes.map(PhoneJSON.string)),
            "width": .int(width),
            "height": .int(height),
            "isFavorite": .bool(isFavorite),
        ]
        if let createdAt {
            fields["createdAt"] = .string(PhoneCalendarExecutor.formatISO(createdAt))
        }
        if let durationSeconds, durationSeconds > 0 {
            fields["durationSeconds"] = .double((durationSeconds * 10).rounded() / 10)
        }
        if let latitude, let longitude {
            fields["location"] = .object([
                "latitude": .double(latitude),
                "longitude": .double(longitude),
            ])
        }
        return .object(fields)
    }
}

enum PhonePhotoError: LocalizedError, Equatable {
    case denied(String)
    case notFound(String)
    case invalidInput(String)
    case failed(String)

    var errorDescription: String? {
        switch self {
        case .denied(let msg), .notFound(let msg), .invalidInput(let msg), .failed(let msg):
            return msg
        }
    }
}

struct PhonePhotoListQuery: Equatable, Sendable {
    var from: Date?
    var to: Date?
    var albumId: String?
    var albumTitle: String?
    var mediaType: String
    var subtype: String?
    var limit: Int
    var oldestFirst: Bool
}

@MainActor
protocol PhonePhotoBackend {
    func permissionState() -> PhonePermissionState
    func requestAccess() async -> Bool
    func listAlbums() throws -> [PhonePhotoAlbumSnapshot]
    func listPhotos(_ query: PhonePhotoListQuery) throws -> (items: [PhonePhotoItemSnapshot], totalMatched: Int)
    func exportPhotoJPEG(id: String, maxDimension: Int) async throws -> (item: PhonePhotoItemSnapshot, jpeg: Data)
    func savePhoto(data: Data, albumTitle: String?) async throws -> (id: String, album: String?)
    func updatePhoto(id: String, favorite: Bool?, addToAlbum: String?) async throws -> PhonePhotoItemSnapshot
    func deletePhotos(ids: [String]) async throws -> [String]
}

private final class OnceResumeBox<T: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var continuation: CheckedContinuation<T, Never>?

    init(_ continuation: CheckedContinuation<T, Never>) {
        self.continuation = continuation
    }

    func resume(_ value: T) {
        lock.lock()
        let waiter = continuation
        continuation = nil
        lock.unlock()
        waiter?.resume(returning: value)
    }
}

@MainActor
struct SystemPhotoBackend: PhonePhotoBackend {
    private static let recentlyDeletedRawValue = 1_000_000_201

    func permissionState() -> PhonePermissionState {
        switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
        case .authorized:
            return .authorized(grant: "full")
        case .limited:
            return .authorized(grant: "limited", degradedNote: "当前仅允许访问你选中的部分照片。")
        case .notDetermined:
            return .notDetermined
        case .denied, .restricted:
            return .denied
        @unknown default:
            return .denied
        }
    }

    func requestAccess() async -> Bool {
        let status = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        return status == .authorized || status == .limited
    }

    private static func isExcludedCollection(_ collection: PHAssetCollection) -> Bool {
        let sub = collection.assetCollectionSubtype
        return sub == .smartAlbumAllHidden || sub.rawValue == recentlyDeletedRawValue
    }

    private static func baseFetchOptions() -> PHFetchOptions {
        let options = PHFetchOptions()
        options.includeHiddenAssets = false
        return options
    }

    func listAlbums() throws -> [PhonePhotoAlbumSnapshot] {
        var output: [PhonePhotoAlbumSnapshot] = []
        let smart = PHAssetCollection.fetchAssetCollections(with: .smartAlbum, subtype: .any, options: nil)
        smart.enumerateObjects { collection, _, _ in
            guard !Self.isExcludedCollection(collection) else { return }
            let count = PHAsset.fetchAssets(in: collection, options: Self.baseFetchOptions()).count
            guard count > 0 else { return }
            output.append(PhonePhotoAlbumSnapshot(
                id: collection.localIdentifier,
                title: collection.localizedTitle ?? "相簿",
                kind: "smart",
                writable: false,
                count: count
            ))
        }
        let user = PHAssetCollection.fetchAssetCollections(with: .album, subtype: .any, options: nil)
        user.enumerateObjects { collection, _, _ in
            guard !Self.isExcludedCollection(collection) else { return }
            let count = PHAsset.fetchAssets(in: collection, options: Self.baseFetchOptions()).count
            output.append(PhonePhotoAlbumSnapshot(
                id: collection.localIdentifier,
                title: collection.localizedTitle ?? "相簿",
                kind: "user",
                writable: collection.canPerform(.addContent),
                count: count
            ))
        }
        return output
    }

    private func resolveAlbum(id: String?, title: String?) throws -> PHAssetCollection? {
        if let id = id?.nonempty {
            let found = PHAssetCollection.fetchAssetCollections(withLocalIdentifiers: [id], options: nil).firstObject
            guard let found, !Self.isExcludedCollection(found) else {
                throw PhonePhotoError.notFound("Album `\(id)` was not found.")
            }
            return found
        }
        if let title = title?.nonempty {
            let wanted = title.trimmed
            for type: PHAssetCollectionType in [.album, .smartAlbum] {
                var matched: PHAssetCollection?
                PHAssetCollection.fetchAssetCollections(with: type, subtype: .any, options: nil).enumerateObjects { col, _, stop in
                    guard !Self.isExcludedCollection(col),
                          let name = col.localizedTitle,
                          name.compare(wanted, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame else { return }
                    matched = col
                    stop.pointee = true
                }
                if let matched { return matched }
            }
            throw PhonePhotoError.notFound("Album `\(wanted)` was not found.")
        }
        return nil
    }

    func listPhotos(_ query: PhonePhotoListQuery) throws -> (items: [PhonePhotoItemSnapshot], totalMatched: Int) {
        var collection = try resolveAlbum(id: query.albumId, title: query.albumTitle)
        let options = Self.baseFetchOptions()
        options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: query.oldestFirst)]

        var predicates: [NSPredicate] = []
        if let from = query.from {
            predicates.append(NSPredicate(format: "creationDate >= %@", from as NSDate))
        }
        if let to = query.to {
            predicates.append(NSPredicate(format: "creationDate <= %@", to as NSDate))
        }
        if query.mediaType == "photo" {
            predicates.append(NSPredicate(format: "mediaType == %d", PHAssetMediaType.image.rawValue))
        } else if query.mediaType == "video" {
            predicates.append(NSPredicate(format: "mediaType == %d", PHAssetMediaType.video.rawValue))
        } else {
            predicates.append(NSPredicate(
                format: "mediaType == %d OR mediaType == %d",
                PHAssetMediaType.image.rawValue,
                PHAssetMediaType.video.rawValue
            ))
        }
        switch query.subtype {
        case "screenshot":
            predicates.append(NSPredicate(format: "(mediaSubtypes & %d) != 0", PHAssetMediaSubtype.photoScreenshot.rawValue))
        case "favorite":
            predicates.append(NSPredicate(format: "isFavorite == YES"))
        case "live_photo":
            predicates.append(NSPredicate(format: "(mediaSubtypes & %d) != 0", PHAssetMediaSubtype.photoLive.rawValue))
        case "portrait":
            predicates.append(NSPredicate(format: "(mediaSubtypes & %d) != 0", PHAssetMediaSubtype.photoDepthEffect.rawValue))
        case "selfie":
            guard let selfies = PHAssetCollection.fetchAssetCollections(
                with: .smartAlbum,
                subtype: .smartAlbumSelfPortraits,
                options: nil
            ).firstObject else {
                return ([], 0)
            }
            if collection == nil {
                collection = selfies
            } else {
                let selfieAssets = PHAsset.fetchAssets(in: selfies, options: Self.baseFetchOptions())
                guard selfieAssets.count > 0 else { return ([], 0) }
                var selfieIDs: [String] = []
                selfieIDs.reserveCapacity(selfieAssets.count)
                selfieAssets.enumerateObjects { asset, _, _ in
                    selfieIDs.append(asset.localIdentifier)
                }
                predicates.append(NSPredicate(format: "localIdentifier IN %@", selfieIDs))
            }
        default:
            break
        }
        if !predicates.isEmpty {
            options.predicate = NSCompoundPredicate(andPredicateWithSubpredicates: predicates)
        }

        let fetched = if let collection {
            PHAsset.fetchAssets(in: collection, options: options)
        } else {
            PHAsset.fetchAssets(with: options)
        }
        let total = fetched.count
        let count = min(total, query.limit)
        var items: [PhonePhotoItemSnapshot] = []
        items.reserveCapacity(count)
        for index in 0..<count {
            items.append(Self.snapshot(fetched.object(at: index)))
        }
        return (items, total)
    }

    func exportPhotoJPEG(id: String, maxDimension: Int) async throws -> (item: PhonePhotoItemSnapshot, jpeg: Data) {
        guard let asset = fetchVisibleAsset(id: id) else {
            throw PhonePhotoError.notFound("Photo `\(id)` was not found.")
        }
        let item = Self.snapshot(asset)
        if asset.mediaType == .image {
            let rawData: Data? = await withCheckedContinuation { continuation in
                let box = OnceResumeBox<Data?>(continuation)
                let options = PHImageRequestOptions()
                options.isNetworkAccessAllowed = true
                options.deliveryMode = .highQualityFormat
                options.version = .current
                PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, _, _, info in
                    if (info?[PHImageCancelledKey] as? Bool) == true {
                        box.resume(nil)
                        return
                    }
                    if (info?[PHImageResultIsDegradedKey] as? Bool) == true { return }
                    box.resume(data)
                }
            }
            guard let rawData,
                  let jpeg = PhonePhotosExecutor.downsampleJPEG(data: rawData, maxDimension: maxDimension) else {
                throw PhonePhotoError.failed("Could not decode or resize photo `\(id)`.")
            }
            return (item, jpeg)
        } else if asset.mediaType == .video {
            let cgImage: CGImage? = await withCheckedContinuation { continuation in
                let box = OnceResumeBox<CGImage?>(continuation)
                let options = PHVideoRequestOptions()
                options.isNetworkAccessAllowed = true
                options.deliveryMode = .mediumQualityFormat
                PHImageManager.default().requestAVAsset(forVideo: asset, options: options) { avAsset, _, _ in
                    guard let avAsset else {
                        box.resume(nil)
                        return
                    }
                    let generator = AVAssetImageGenerator(asset: avAsset)
                    generator.appliesPreferredTrackTransform = true
                    generator.maximumSize = CGSize(width: maxDimension, height: maxDimension)
                    generator.generateCGImageAsynchronously(for: .zero) { frame, _, _ in
                        box.resume(frame)
                    }
                }
            }
            guard let cgImage,
                  let jpeg = PhonePhotosExecutor.encodeJPEG(cgImage: cgImage) else {
                throw PhonePhotoError.failed("Could not extract preview frame from video `\(id)`.")
            }
            return (item, jpeg)
        }
        throw PhonePhotoError.invalidInput("Unsupported asset media type.")
    }

    func savePhoto(data: Data, albumTitle: String?) async throws -> (id: String, album: String?) {
        let wantedAlbum = albumTitle?.nonempty
        let existingAlbum = wantedAlbum.flatMap { findWritableUserAlbum(named: $0) }
        var createdID: String?
        try await PHPhotoLibrary.shared().performChanges {
            let creation = PHAssetCreationRequest.forAsset()
            creation.addResource(with: .photo, data: data, options: nil)
            guard let placeholder = creation.placeholderForCreatedAsset else { return }
            createdID = placeholder.localIdentifier
            let assets = [placeholder] as NSArray
            if let existingAlbum {
                PHAssetCollectionChangeRequest(for: existingAlbum)?.addAssets(assets)
            } else if let wantedAlbum {
                let albumReq = PHAssetCollectionChangeRequest.creationRequestForAssetCollection(withTitle: wantedAlbum)
                albumReq.addAssets(assets)
            }
        }
        guard let createdID else {
            throw PhonePhotoError.failed("Photo library did not return a saved asset identifier.")
        }
        return (createdID, wantedAlbum)
    }

    func updatePhoto(id: String, favorite: Bool?, addToAlbum: String?) async throws -> PhonePhotoItemSnapshot {
        guard let asset = fetchVisibleAsset(id: id) else {
            throw PhonePhotoError.notFound("Photo `\(id)` was not found.")
        }
        let wantedAlbum = addToAlbum?.nonempty
        let existingAlbum = wantedAlbum.flatMap { findWritableUserAlbum(named: $0) }
        try await PHPhotoLibrary.shared().performChanges {
            if let favorite {
                let req = PHAssetChangeRequest(for: asset)
                req.isFavorite = favorite
            }
            if let existingAlbum {
                PHAssetCollectionChangeRequest(for: existingAlbum)?.addAssets([asset] as NSArray)
            } else if let wantedAlbum {
                let albumReq = PHAssetCollectionChangeRequest.creationRequestForAssetCollection(withTitle: wantedAlbum)
                albumReq.addAssets([asset] as NSArray)
            }
        }
        return fetchVisibleAsset(id: id).map(Self.snapshot) ?? Self.snapshot(asset)
    }

    func deletePhotos(ids: [String]) async throws -> [String] {
        let options = Self.baseFetchOptions()
        let fetched = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: options)
        var assets: [PHAsset] = []
        var matchedIDs: [String] = []
        fetched.enumerateObjects { asset, _, _ in
            assets.append(asset)
            matchedIDs.append(asset.localIdentifier)
        }
        guard !assets.isEmpty else {
            throw PhonePhotoError.notFound("None of the requested photos were found.")
        }
        do {
            try await PHPhotoLibrary.shared().performChanges {
                PHAssetChangeRequest.deleteAssets(assets as NSArray)
            }
            return matchedIDs
        } catch let error as PHPhotosError where error.code == .userCancelled || error.code == .accessUserDenied {
            throw PhonePhotoError.denied("The user cancelled deleting photos on their iPhone.")
        } catch {
            throw PhonePhotoError.failed("Could not delete photos: \(error.localizedDescription)")
        }
    }

    private func fetchVisibleAsset(id: String) -> PHAsset? {
        PHAsset.fetchAssets(withLocalIdentifiers: [id], options: Self.baseFetchOptions()).firstObject
    }

    private func findWritableUserAlbum(named title: String) -> PHAssetCollection? {
        let wanted = title.trimmed
        var found: PHAssetCollection?
        PHAssetCollection.fetchAssetCollections(with: .album, subtype: .any, options: nil).enumerateObjects { col, _, stop in
            guard col.canPerform(.addContent),
                  let name = col.localizedTitle,
                  name.compare(wanted, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame else { return }
            found = col
            stop.pointee = true
        }
        return found
    }

    private static func snapshot(_ asset: PHAsset) -> PhonePhotoItemSnapshot {
        let mediaType: String = switch asset.mediaType {
        case .video: "video"
        case .audio: "audio"
        default: "photo"
        }
        var subtypes: [String] = []
        if asset.mediaSubtypes.contains(.photoScreenshot) { subtypes.append("screenshot") }
        if asset.mediaSubtypes.contains(.photoLive) { subtypes.append("live_photo") }
        if asset.mediaSubtypes.contains(.photoDepthEffect) { subtypes.append("portrait") }
        if asset.mediaSubtypes.contains(.photoPanorama) { subtypes.append("panorama") }
        if asset.mediaSubtypes.contains(.videoHighFrameRate) { subtypes.append("slo_mo") }
        if asset.mediaSubtypes.contains(.videoTimelapse) { subtypes.append("timelapse") }
        let coord = asset.location?.coordinate
        let validCoord = coord.flatMap { CLLocationCoordinate2DIsValid($0) ? $0 : nil }
        return PhonePhotoItemSnapshot(
            id: asset.localIdentifier,
            mediaType: mediaType,
            subtypes: subtypes,
            createdAt: asset.creationDate,
            width: asset.pixelWidth,
            height: asset.pixelHeight,
            durationSeconds: asset.mediaType == .video ? asset.duration : nil,
            isFavorite: asset.isFavorite,
            latitude: validCoord?.latitude,
            longitude: validCoord?.longitude
        )
    }
}

@MainActor
final class PhonePhotosExecutor {
    private let backend: any PhonePhotoBackend

    init(backend: (any PhonePhotoBackend)? = nil) {
        self.backend = backend ?? SystemPhotoBackend()
    }

    func permissionState() -> PhonePermissionState {
        backend.permissionState()
    }

    func requestAccess() async -> Bool {
        await backend.requestAccess()
    }

    func execute(
        tool: String,
        arguments: [String: PhoneJSON],
        foreground: Bool,
        uploadMedia: (@MainActor (String, Data, String) async throws -> Void)? = nil,
        downloadMedia: (@MainActor (String) async throws -> Data)? = nil
    ) async -> PhoneJobReply {
        switch tool {
        case "PHONE_LIST_ALBUMS":
            guard case .authorized = permissionState() else { return Self.deniedReply() }
            return mapResult {
                let albums = try backend.listAlbums()
                return .object(["albums": .array(albums.map { $0.toJSON() })])
            }

        case "PHONE_LIST_PHOTOS":
            return listPhotos(arguments)

        case "PHONE_GET_PHOTO":
            return await getPhoto(arguments, uploadMedia: uploadMedia)

        case "PHONE_SAVE_PHOTO":
            return await savePhoto(arguments, downloadMedia: downloadMedia)

        case "PHONE_UPDATE_PHOTO":
            return await updatePhoto(arguments)

        case "PHONE_DELETE_PHOTOS":
            return await deletePhotos(arguments, foreground: foreground)

        default:
            return .failure("Unsupported photos tool: \(tool)", code: "unsupported")
        }
    }

    private func listPhotos(_ arguments: [String: PhoneJSON]) -> PhoneJobReply {
        var fromDate: Date?
        if let rawFrom = arguments.string("from")?.nonempty {
            guard let parsed = PhoneCalendarExecutor.parseISODate(rawFrom) else {
                return .failure("`from` is not a valid ISO-8601 timestamp.")
            }
            fromDate = parsed
        }
        var toDate: Date?
        if let rawTo = arguments.string("to")?.nonempty {
            guard let parsed = PhoneCalendarExecutor.parseISODate(rawTo) else {
                return .failure("`to` is not a valid ISO-8601 timestamp.")
            }
            toDate = parsed
        }
        if let s = fromDate, let e = toDate, e < s {
            return .failure("`to` must not be earlier than `from`.")
        }
        let mediaType = arguments.string("mediaType") ?? "all"
        guard ["photo", "video", "all"].contains(mediaType) else {
            return .failure("`mediaType` must be `photo`, `video` or `all`.")
        }
        let subtype = arguments.string("subtype")?.nonempty
        if let subtype, !["screenshot", "favorite", "live_photo", "selfie", "portrait"].contains(subtype) {
            return .failure("Unsupported `subtype`: \(subtype).")
        }
        if arguments["limit"] != nil && arguments.int("limit") == nil {
            return .failure("`limit` must be an integer between 1 and 50.")
        }
        let limit = min(50, max(1, arguments.int("limit") ?? 20))
        let sort = arguments.string("sort") ?? "newest"
        guard ["newest", "oldest"].contains(sort) else {
            return .failure("`sort` must be `newest` or `oldest`.")
        }
        guard case .authorized = permissionState() else { return Self.deniedReply() }
        return mapResult {
            let query = PhonePhotoListQuery(
                from: fromDate,
                to: toDate,
                albumId: arguments.string("albumId"),
                albumTitle: arguments.string("album"),
                mediaType: mediaType,
                subtype: subtype,
                limit: limit,
                oldestFirst: sort == "oldest"
            )
            let result = try backend.listPhotos(query)
            return .object([
                "items": .array(result.items.map { $0.toJSON() }),
                "totalMatched": .int(result.totalMatched),
                "truncated": .bool(result.totalMatched > result.items.count),
            ])
        }
    }

    private func getPhoto(
        _ arguments: [String: PhoneJSON],
        uploadMedia: (@MainActor (String, Data, String) async throws -> Void)?
    ) async -> PhoneJobReply {
        guard let id = arguments.string("id")?.nonempty else {
            return .failure("Provide `id`.")
        }
        if arguments["maxDimension"] != nil && arguments.int("maxDimension") == nil {
            return .failure("`maxDimension` must be an integer between 256 and 2048.")
        }
        let maxDimension = min(2048, max(256, arguments.int("maxDimension") ?? 1280))
        guard case .authorized = permissionState() else { return Self.deniedReply() }
        guard let uploadPath = arguments.string("uploadPath")?.nonempty, let uploadMedia else {
            return .failure("Missing server media upload channel.")
        }
        do {
            let exported = try await backend.exportPhotoJPEG(id: id, maxDimension: maxDimension)
            try await uploadMedia(uploadPath, exported.jpeg, "image/jpeg")
            return .success(.object([
                "photo": exported.item.toJSON(),
                "bytes": .int(exported.jpeg.count),
                "mimeType": .string("image/jpeg"),
            ]))
        } catch let error as PhonePhotoError {
            return Self.errorReply(error)
        } catch {
            return .failure("Could not upload photo: \(error.localizedDescription)")
        }
    }

    private func savePhoto(
        _ arguments: [String: PhoneJSON],
        downloadMedia: (@MainActor (String) async throws -> Data)?
    ) async -> PhoneJobReply {
        let album = arguments.string("album")?.nonempty
        let assetPath = arguments.string("assetPath")?.nonempty
        if assetPath == nil && arguments.string("path")?.nonempty == nil {
            return .failure("Provide `path`.")
        }
        guard case .authorized = permissionState() else { return Self.deniedReply() }
        guard let assetPath, let downloadMedia else {
            return .failure("Missing server media download channel.")
        }
        do {
            let data = try await downloadMedia(assetPath)
            guard Self.isValidImageData(data) else {
                return .failure("Downloaded bytes are not a valid image.")
            }
            let saved = try await backend.savePhoto(data: data, albumTitle: album)
            var fields: [String: PhoneJSON] = [
                "saved": .bool(true),
                "id": .string(saved.id),
            ]
            if let albumName = saved.album {
                fields["album"] = .string(albumName)
            }
            return .success(.object(fields))
        } catch let error as PhonePhotoError {
            return Self.errorReply(error)
        } catch {
            return .failure("Could not save photo: \(error.localizedDescription)")
        }
    }

    private func updatePhoto(_ arguments: [String: PhoneJSON]) async -> PhoneJobReply {
        guard let id = arguments.string("id")?.nonempty else {
            return .failure("Provide `id`.")
        }
        let favorite = arguments.bool("favorite")
        let addToAlbum = arguments.string("addToAlbum")?.nonempty
        guard favorite != nil || addToAlbum != nil else {
            return .failure("Provide `favorite` or `addToAlbum`.")
        }
        guard case .authorized = permissionState() else { return Self.deniedReply() }
        do {
            let updated = try await backend.updatePhoto(id: id, favorite: favorite, addToAlbum: addToAlbum)
            return .success(.object(["photo": updated.toJSON()]))
        } catch let error as PhonePhotoError {
            return Self.errorReply(error)
        } catch {
            return .failure("Could not update photo: \(error.localizedDescription)")
        }
    }

    private func deletePhotos(_ arguments: [String: PhoneJSON], foreground: Bool) async -> PhoneJobReply {
        guard let rawIDs = arguments.strings("ids") else {
            return .failure("Provide non-empty `ids`.")
        }
        let ids = Array(NSOrderedSet(array: rawIDs.compactMap(\.nonempty))) as? [String] ?? []
        guard !ids.isEmpty && ids.count <= 20 else {
            return .failure("Provide 1 to 20 photo `ids`.")
        }
        guard foreground else {
            return .failure("Open MausBot on the iPhone to confirm moving photos to Recently Deleted.", code: "foreground_required")
        }
        guard case .authorized = permissionState() else { return Self.deniedReply() }
        do {
            let deleted = try await backend.deletePhotos(ids: ids)
            return .success(.object([
                "deletedCount": .int(deleted.count),
                "ids": .array(deleted.map(PhoneJSON.string)),
            ]))
        } catch let error as PhonePhotoError {
            return Self.errorReply(error)
        } catch {
            return .failure("Could not delete photos: \(error.localizedDescription)")
        }
    }

    private func mapResult(_ body: () throws -> PhoneJSON) -> PhoneJobReply {
        do {
            return .success(try body())
        } catch let error as PhonePhotoError {
            return Self.errorReply(error)
        } catch {
            return .failure(error.localizedDescription)
        }
    }

    private static func deniedReply() -> PhoneJobReply {
        .failure("Photo library access is not enabled on this iPhone.", code: "denied")
    }

    private static func errorReply(_ error: PhonePhotoError) -> PhoneJobReply {
        switch error {
        case .denied(let msg): return .failure(msg, code: "denied")
        case .notFound(let msg): return .failure(msg, code: "not_found")
        case .invalidInput(let msg): return .failure(msg)
        case .failed(let msg): return .failure(msg)
        }
    }

    nonisolated static func isValidImageData(_ data: Data) -> Bool {
        guard !data.isEmpty,
              let source = CGImageSourceCreateWithData(data as CFData, nil) else { return false }
        return CGImageSourceGetCount(source) > 0
    }

    nonisolated static func downsampleJPEG(data: Data, maxDimension: Int, maxBytes: Int = 3_800_000) -> Data? {
        let sourceOptions: [CFString: Any] = [kCGImageSourceShouldCache: false]
        guard let source = CGImageSourceCreateWithData(data as CFData, sourceOptions as CFDictionary) else {
            return nil
        }
        let clampedEdge = min(2048, max(64, maxDimension))
        let thumbOptions: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: clampedEdge,
        ]
        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbOptions as CFDictionary) else {
            return nil
        }
        return encodeJPEG(cgImage: cgImage, maxBytes: maxBytes)
    }

    nonisolated static func encodeJPEG(cgImage: CGImage, maxBytes: Int = 3_800_000) -> Data? {
        for quality in [0.80, 0.62, 0.45] {
            let output = NSMutableData()
            guard let destination = CGImageDestinationCreateWithData(
                output as CFMutableData,
                UTType.jpeg.identifier as CFString,
                1,
                nil
            ) else { return nil }
            let props: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: quality]
            CGImageDestinationAddImage(destination, cgImage, props as CFDictionary)
            if CGImageDestinationFinalize(destination), output.length > 0, output.length <= maxBytes {
                return output as Data
            }
        }
        return nil
    }
}
