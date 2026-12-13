import Foundation

extension Attachment {
    var linked: Bool { kind == "linked" }
    var imageFile: Bool {
        if visual { return true }
        let ext = (filename as NSString).pathExtension.lowercased()
        return ["avif", "bmp", "gif", "heic", "heif", "jpeg", "jpg", "png", "tiff", "tif", "webp"].contains(ext)
    }

    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        kind = try fields.decodeIfPresent(String.self, forKey: .kind) ?? "image"
        path = try fields.decode(String.self, forKey: .path)
        name = try fields.decodeIfPresent(String.self, forKey: .name)
        mime = try fields.decodeIfPresent(String.self, forKey: .mime)
        size = try fields.decodeIfPresent(Int.self, forKey: .size)
    }

    // Keep the encoded link spelling for the server's exact-message file check.
    static func links(in text: String, excluding files: [Attachment]) -> [Attachment] {
        guard text.contains("]"), text.utf8.count < 1_000_000,
              let markdown = try? AttributedString(markdown: text) else { return [] }
        var paths = Set(files.map(\.path))
        var links: [Attachment] = []
        typealias Field = AttributeScopes.FoundationAttributes
        for run in markdown.runs {
            guard let url = run[Field.ImageURLAttribute.self] ?? run[Field.LinkAttribute.self],
                  url.user == nil, url.password == nil, url.port == nil else { continue }
            let path = url.absoluteString
            guard (url.scheme == nil || url.isFileURL), (url.host ?? "").isEmpty || url.host == "localhost",
                  !path.hasPrefix("//"), !path.hasPrefix("#"), !path.hasPrefix("?"),
                  !url.hasDirectoryPath, !url.path.isEmpty, path.utf8.count <= 8192,
                  let name = url.lastPathComponent.safeFilename, paths.insert(path).inserted else { continue }
            links.append(Attachment(kind: "linked", path: path, name: name))
        }
        return links
    }
}

struct MessageFiles: Equatable {
    let thread: String
    let message: String
    let files: [Attachment]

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
