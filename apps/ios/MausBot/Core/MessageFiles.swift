import Foundation

extension Attachment {
    var linked: Bool { kind == "linked" }
    var videoFile: Bool {
        guard !visual, kind != "audio" else { return false }
        let ext = (filename as NSString).pathExtension.lowercased()
        if ["mp4", "m4v", "mov", "webm"].contains(ext) { return true }
        return ext.isEmpty && ["video/mp4", "video/x-m4v", "video/quicktime", "video/webm"].contains(mime?.lowercased() ?? "")
    }

    var hasThumbnail: Bool { imageFile || videoFile }

    var imageFile: Bool {
        if visual { return true }
        let ext = (filename as NSString).pathExtension.lowercased()
        return ["avif", "bmp", "gif", "heic", "heif", "jpeg", "jpg", "png", "tiff", "tif", "webp"].contains(ext)
    }

    // Keep the encoded link spelling for the server's exact-message file check.
    static func links(in text: String, excluding files: [Attachment]) -> [Attachment] {
        guard text.contains("]"), text.utf8.count < 1_000_000 else { return [] }
        // Foundation locates the image's alt text, but an empty alt has no source
        // position. Give it a space for parsing and translate offsets back below.
        let empty = text.contains("![]") ? emptyAlt.matches(in: text, range: NSRange(text.startIndex..., in: text)) : []
        let source = empty.isEmpty ? text : emptyAlt.stringByReplacingMatches(
            in: text, range: NSRange(text.startIndex..., in: text), withTemplate: "![ ]")
        var inserted = 0
        let options = AttributedString.MarkdownParsingOptions(appliesSourcePositionAttributes: source.contains("!["))
        guard let markdown = try? AttributedString(markdown: source, options: options) else { return [] }
        let original = text as NSString
        var paths = Set(files.map(\.path))
        var links: [Attachment] = []
        typealias Field = AttributeScopes.FoundationAttributes
        for run in markdown.runs {
            guard let url = run[Field.ImageURLAttribute.self] ?? run[Field.LinkAttribute.self],
                  url.user == nil, url.password == nil, url.port == nil else { continue }
            let path = url.absoluteString
            if run[Field.ImageURLAttribute.self] != nil, ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
               path.utf8.count <= 8192, let position = run[Field.MarkdownSourcePositionAttribute.self],
               let start = NSRange(position, in: source)?.location, start >= 2 {
                // The server expects the '!' in the original message, in UTF-16.
                while inserted < empty.count && empty[inserted].range.location < start - 2 - inserted { inserted += 1 }
                let offset = start - 2 - inserted
                guard offset >= 0, offset + 2 <= original.length,
                      original.substring(with: NSRange(location: offset, length: 2)) == "![",
                      paths.insert(path).inserted else { continue }
                links.append(Attachment(kind: "remoteImage", path: path, name: url.lastPathComponent.safeFilename ?? "图片",
                                        imageReference: offset))
                continue
            }
            guard (url.scheme == nil || url.isFileURL), (url.host ?? "").isEmpty || url.host == "localhost",
                  !path.hasPrefix("//"), !path.hasPrefix("#"), !path.hasPrefix("?"),
                  !url.hasDirectoryPath, !url.path.isEmpty, path.utf8.count <= 8192,
                  let name = url.lastPathComponent.safeFilename, paths.insert(path).inserted else { continue }
            links.append(Attachment(kind: "linked", path: path, name: name))
        }
        return links
    }

    private static let emptyAlt = try! NSRegularExpression(pattern: #"!\[\](?=\(|\[)"#)
}

struct MessageFiles: Equatable {
    let thread: String
    let message: String
    let files: [Attachment]
    var ownUpload = false

    func link(_ url: URL) -> Attachment? {
        files.first { $0.path == url.absoluteString }
    }

    func gallery(for file: Attachment) -> [Attachment] {
        guard file.imageFile, files.contains(file) else { return [file] }
        var seen = Set<String>()
        let images = files.filter { $0.imageFile && seen.insert($0.path).inserted }
        return images.contains(file) ? images : [file]
    }
}

struct ImageInventory: Sendable {
    let thread: String
    private(set) var images: [ChatImage] = []
    private var locations = [String: Int]()
    private var groups = [Int: [ChatImage]]()

    init(thread: String, messages: [Message]) {
        self.thread = thread
        for (index, message) in messages.enumerated() {
            if Task.isCancelled { break }
            locations[message.id] = index
            guard message.kind == "screen" || message.attachments?.isEmpty == false || message.png != nil ||
                    message.text?.contains("]") == true || message.text?.contains("<attached-") == true else { continue }
            let files = MessageContent(message).files
            var seen = Set<String>()
            for file in files where file.imageFile && seen.insert(file.path).inserted {
                let item = ChatImage(file: file, thread: thread, message: message.id)
                images.append(item)
                groups[index, default: []].append(item)
            }
        }
    }

    func near(_ message: String) -> [ChatImage] {
        guard let index = locations[message] else { return [] }
        return near(index...index)
    }

    func nearVisible(_ ids: Set<String>) -> [ChatImage] {
        guard !groups.isEmpty else { return [] }
        let positions = ids.compactMap { locations[$0] }
        guard let first = positions.min(), let last = positions.max() else { return [] }
        return near(first...last)
    }

    private func near(_ visible: ClosedRange<Int>) -> [ChatImage] {
        guard !groups.isEmpty else { return [] }
        var result = [ChatImage]()
        for distance in 1...7 {
            if let before = groups[visible.lowerBound - distance] { result += before.reversed() }
            if let after = groups[visible.upperBound + distance] { result += after }
            if result.count >= 6 { break }
        }
        return result
    }

    func gallery(file: Attachment, context: MessageFiles) -> [ChatImage] {
        if context.thread == thread && images.contains(where: { $0.message == context.message && $0.file == file }) {
            return images
        }
        return context.gallery(for: file).map { ChatImage(file: $0, thread: context.thread, message: context.message) }
    }
}
