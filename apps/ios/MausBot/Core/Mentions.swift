import Foundation

struct MentionQuery: Equatable {
    let range: Range<String.Index>
    let filter: String
    static let maxPicks = 20

    static func boundary(_ text: String, at start: String.Index) -> Bool {
        if start == text.startIndex { return true }
        let before = text[text.index(before: start)]
        return before.isWhitespace || "(*_~[{<'\"‘“〈《「『【（".contains(before)
    }

    init?(_ text: String, caret: String.Index) {
        guard caret <= text.endIndex, let caret = caret.samePosition(in: text),
              let start = text[..<caret].lastIndex(of: "@"), Self.boundary(text, at: start) else { return nil }
        let word = text[text.index(after: start)..<caret]
        guard word.utf16.count <= 24, !word.contains(where: \.isNewline), !Self.inCode(text[..<start]) else { return nil }
        range = start..<caret
        filter = String(word)
    }

    static func inCode(_ prefix: Substring) -> Bool {
        guard prefix.contains("\u{60}") || prefix.contains("~~~") || prefix.contains("\t") || prefix.contains("    ") else {
            return false
        }
        var fence: String?
        var last = ""
        for row in prefix.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline) {
            last = String(row)
            if let open = fence {
                if MarkdownBlock.closes(last, open) { fence = nil }
            } else { fence = MarkdownBlock.fence(last) }
        }
        if fence != nil || last.hasPrefix("    ") || last.hasPrefix("\t") { return true }
        var span = 0
        var run = 0
        for c in last + " " {
            if c == "\u{60}" { run += 1 }
            else if run > 0 {
                if run == span { span = 0 }
                else if span == 0 { span = run }
                run = 0
            }
        }
        return span != 0
    }

    func matches(_ members: [Peer]) -> [Peer] {
        let query = filter.trimmed
        if filter.last?.isWhitespace == true && members.contains(where: { $0.name.lowercased() == query.lowercased() }) { return [] }
        return members.filter { query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) }
    }
}

struct MentionNode: Codable, Equatable {
    let id: String
    let name: String
    var start: Int
    var range: NSRange { NSRange(location: start, length: 1 + name.utf16.count) }
}

extension Draft {
    var validNodes: [MentionNode] {
        guard let nodes else { return [] }
        let length = text.utf16.count
        var end = 0
        return nodes.filter {
            guard $0.start >= end, $0.start < length, $0.name.utf16.count < length - $0.start,
                  !$0.name.isEmpty, !$0.id.isEmpty,
                  let span = Range($0.range, in: text), text[span] == "@" + $0.name else { return false }
            end = NSMaxRange($0.range)
            return true
        }
    }

    var pickedIDs: [String] {
        var seen = Set<String>()
        return Array(validNodes.compactMap { seen.insert($0.id).inserted ? $0.id : nil }.prefix(MentionQuery.maxPicks))
    }

    @discardableResult mutating func replace(_ range: NSRange, with value: String) -> NSRange? {
        guard Range(range, in: text) != nil else { return nil }
        let tokens = validNodes
        var target = range
        for token in tokens where NSIntersectionRange(token.range, range).length > 0 ||
            (range.length == 0 && range.location > token.start && range.location < NSMaxRange(token.range)) {
            target = NSUnionRange(target, token.range)
        }
        guard let span = Range(target, in: text) else { return nil }
        text.replaceSubrange(span, with: value)
        let n = value.utf16.count
        if !tokens.isEmpty {
            let updated = tokens.compactMap { node -> MentionNode? in
                guard NSIntersectionRange(node.range, target).length == 0 else { return nil }
                var shifted = node
                if node.start >= NSMaxRange(target) { shifted.start += n - target.length }
                return shifted
            }
            nodes = updated.isEmpty ? nil : updated
        }
        return NSRange(location: target.location + n, length: 0)
    }

    mutating func pick(_ member: Peer, for query: MentionQuery) -> NSRange? {
        let existing = Set(pickedIDs)
        guard existing.count < MentionQuery.maxPicks || existing.contains(member.id),
              !member.name.isEmpty, query.range.upperBound <= text.endIndex,
              let check = MentionQuery(text, caret: query.range.upperBound), check == query else { return nil }
        let range = NSRange(check.range, in: text)
        guard let cursor = replace(range, with: "@" + member.name + " ") else { return nil }
        let node = MentionNode(id: member.id, name: member.name, start: range.location)
        nodes = ((nodes ?? []) + [node]).sorted { $0.start < $1.start }
        return cursor
    }

    var editorMode: String? {
        for prefix in ["/goal", "/learn"] where text.lowercased().hasPrefix(prefix) {
            let rest = text.dropFirst(prefix.count)
            if rest.isEmpty || rest.first?.isWhitespace == true { return prefix }
        }
        return nil
    }

    mutating func toggleMode(_ mode: String) {
        let previous = editorMode
        let prefix = previous?.utf16.count ?? 0
        let spaces = text.dropFirst(prefix).prefix { $0 == " " || $0 == "\t" }
        replace(NSRange(location: 0, length: prefix + spaces.utf16.count), with: previous == mode ? "" : mode + " ")
    }
}

struct BotMention {
    let peer: Peer
    let range: Range<AttributedString.Index>

    static func matches(in rich: AttributedString, peers: [Peer]) -> [Self] {
        guard rich.characters.contains("@") else { return [] }
        let candidates = peers.filter { !$0.isGroup && $0.hidden != true && $0.name.nonempty != nil }
            .sorted { $0.name.utf16.count > $1.name.utf16.count }
        guard !candidates.isEmpty else { return [] }
        let text = String(rich.characters)
        var result: [Self] = []
        var cursor = text.startIndex
        while let start = text[cursor...].firstIndex(of: "@") {
            cursor = text.index(after: start)
            guard MentionQuery.boundary(text, at: start) else { continue }
            for peer in candidates {
                guard let match = text.range(of: peer.name, options: [.anchored, .caseInsensitive], range: cursor..<text.endIndex),
                      !continuesName(text[match.upperBound...].unicodeScalars.first),
                      let lower = AttributedString.Index(start, within: rich),
                      let upper = AttributedString.Index(match.upperBound, within: rich) else { continue }
                let range = lower..<upper
                guard rich[range].runs.allSatisfy({ $0.link == nil && $0.inlinePresentationIntent?.contains(.code) != true }) else { break }
                result.append(Self(peer: peer, range: range))
                cursor = match.upperBound
                break
            }
        }
        return result
    }

    private static func continuesName(_ scalar: Unicode.Scalar?) -> Bool {
        guard let scalar else { return false }
        return scalar == "_" || CharacterSet.alphanumerics.contains(scalar) || CharacterSet.nonBaseCharacters.contains(scalar)
    }
}
