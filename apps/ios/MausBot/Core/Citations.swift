import Foundation

struct Citation: Codable, Identifiable, Equatable {
    struct Source: Codable, Equatable {
        let ownerType: String
        let ownerId: String
        let threadId: String
        let messageId: String
        let start: Int
        let end: Int
        let prefix: String
        let suffix: String
    }

    static let quoteLimit = 12_000
    static let commentLimit = 4_000
    static let marker = "<!--omb-citation-v1:"
    private static let expression = try! NSRegularExpression(pattern: #"<!--omb-citation-v1:([A-Za-z0-9_-]{1,100000})-->"#)
    let kind: String
    let version: Int
    let id: String
    let quote: String
    let source: Source
    private(set) var comment: String?
    private(set) var size: Int

    private static let spaces = try! NSRegularExpression(pattern: #"[\s\uFEFF]+"#)

    private static func normalized(_ value: String) -> String {
        spaces.stringByReplacingMatches(in: value, range: NSRange(value.startIndex..., in: value), withTemplate: " ")
    }

    init?(peer: Peer, thread: String, message: String, text: String, selected: NSRange) {
        guard selected.location != NSNotFound, selected.length > 0, selected.length <= Self.quoteLimit,
              let range = Range(selected, in: text) else { return nil }
        let raw = String(text[range])
        guard raw.nonempty != nil else { return nil }
        let before = Self.normalized(String(text[..<range.lowerBound]))
        let after = Self.normalized(String(text[range.upperBound...]))
        let start = before.utf16.count - (before.last == " " && raw.first?.isWhitespace == true ? 1 : 0)
        let end = Self.normalized(String(text[..<range.upperBound])).utf16.count
        func clipped(_ value: String, prefix: Bool) -> String {
            if value.utf16.count <= 64 { return value }
            var bytes = prefix ? Array(value.utf16.prefix(64)) : Array(value.utf16.suffix(64))
            if let last = bytes.last, (0xd800...0xdbff).contains(last) { bytes.removeLast() }
            if let first = bytes.first, (0xdc00...0xdfff).contains(first) { bytes.removeFirst() }
            return String(decoding: bytes, as: UTF16.self)
        }
        let preceding = before.utf16.count == start ? before : String(before.dropLast())
        let following = after.first == " " && raw.last?.isWhitespace == true ? String(after.dropFirst()) : after
        source = Source(ownerType: peer.isGroup ? "group" : "bot", ownerId: peer.id, threadId: thread,
                        messageId: message, start: start, end: end,
                        prefix: clipped(preceding, prefix: false), suffix: clipped(following, prefix: true))
        kind = "citation"
        version = 1
        id = UUID().uuidString.lowercased()
        quote = raw
        size = raw.utf8.count
    }

    func annotated(_ value: String) -> Citation? {
        let note = value.trimmed
        guard note.utf16.count <= Self.commentLimit else { return nil }
        var copy = self
        copy.comment = note.nonempty
        copy.size = quote.utf8.count + note.utf8.count
        return copy
    }

    private var valid: Bool {
        kind == "citation" && version == 1 && size >= 0 &&
        ["bot", "group"].contains(source.ownerType) &&
        [id, source.ownerId, source.messageId, source.threadId].allSatisfy { (1...200).contains($0.utf16.count) } &&
        (1...Self.quoteLimit).contains(quote.utf16.count) && (comment?.utf16.count ?? 0) <= Self.commentLimit &&
        source.start >= 0 && source.end >= source.start && source.prefix.utf16.count <= 64 && source.suffix.utf16.count <= 64
    }

    var fallback: String {
        let body = quote.components(separatedBy: "\n").map { "> " + $0 }.joined(separator: "\n")
        return "> Quoted message:\n" + body + (comment?.nonempty.map { "\n\nComment:\n" + $0 } ?? "")
    }

    var markup: String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.withoutEscapingSlashes, .sortedKeys]
        guard let bytes = try? encoder.encode(self) else { return fallback }
        return Self.marker + bytes.base64URL + "-->\n" + fallback
    }

    static func split(_ text: String) -> (display: String, citations: [Citation]) {
        guard text.contains(marker) else { return (text, []) }
        var cursor = text.startIndex
        var display = ""
        var citations: [Citation] = []
        for match in expression.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard let token = Range(match.range(at: 1), in: text), let range = Range(match.range, in: text),
                  range.lowerBound >= cursor, let bytes = try? Data(base64URL: String(text[token])),
                  let item = try? JSONDecoder().decode(Self.self, from: bytes), item.valid else { continue }
            let fallback = "\n" + item.fallback
            guard text[range.upperBound...].hasPrefix(fallback) else { continue }
            display.append(contentsOf: text[cursor..<range.lowerBound])
            cursor = text.index(range.upperBound, offsetBy: fallback.count)
            citations.append(item)
        }
        display.append(contentsOf: text[cursor...])
        return (display.trimmed, citations)
    }
}

extension Workspace {
    func addCitation(_ citation: Citation) {
        guard citation.source.threadId == thread, citation.source.ownerId == selectedID else { return }
        var value = draft
        var citations = value.citations ?? []
        if let index = citations.firstIndex(where: { $0.id == citation.id }) { citations[index] = citation }
        else { citations.append(citation) }
        value.citations = citations
        draft = value
    }

    func removeCitation(_ citation: Citation) {
        let remaining = draft.citations?.filter { $0.id != citation.id } ?? []
        draft.citations = remaining.isEmpty ? nil : remaining
    }
}

extension Citation {
    func range(in text: String) -> NSRange? {
        let needle = Self.normalized(quote)
        guard needle.nonempty != nil else { return nil }
        let prefix = Self.normalized(source.prefix) as NSString
        let suffix = Self.normalized(source.suffix) as NSString
        let string = Self.normalized(text) as NSString
        var result: NSRange?
        var only: NSRange?
        var start = 0
        var count = 0
        while start < string.length {
            let match = string.range(of: needle, options: .literal, range: NSRange(location: start, length: string.length - start))
            guard match.location != NSNotFound else { break }
            start = match.location + 1
            count += 1
            only = match
            let end = NSMaxRange(match)
            if match.location >= prefix.length, end + suffix.length <= string.length,
               string.substring(with: NSRange(location: match.location - prefix.length, length: prefix.length)) == prefix as String,
               string.substring(with: NSRange(location: end, length: suffix.length)) == suffix as String {
                if result != nil { return nil }
                result = match
            }
        }
        guard let range = result ?? (count == 1 ? only : nil) else { return nil }
        let length = text.utf16.count
        guard length != string.length else { return range }
        var location = range.location
        var end = NSMaxRange(range)
        for run in Self.spaces.matches(in: text, range: NSRange(location: 0, length: length)) {
            if run.range.location >= end { break }
            if run.range.location < location { location += run.range.length - 1 }
            end += run.range.length - 1
        }
        return NSRange(location: location, length: end - location)
    }
}
