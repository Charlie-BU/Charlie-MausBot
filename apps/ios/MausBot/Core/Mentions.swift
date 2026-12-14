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

    func inserting(_ name: String, in text: String) -> (text: String, caret: String.Index) {
        let before = String(text[..<range.lowerBound]) + "@" + name + " "
        let result = before + text[range.upperBound...]
        let cursor = result.utf8.index(result.utf8.startIndex, offsetBy: before.utf8.count)
        return (result, cursor.samePosition(in: result) ?? result.endIndex)
    }
}

extension Draft {
    var pickedIDs: [String] {
        guard !mentions.isEmpty else { return [] }
        let names = Dictionary(grouping: mentions, by: { $0.value.lowercased() }).mapValues { $0.map(\.key).sorted() }
        let choices = names.keys.filter { !$0.isEmpty }.sorted { $0.utf16.count > $1.utf16.count }
        var result: [String] = []
        var seen = Set<String>()
        for i in text.indices where text[i] == "@" && MentionQuery.boundary(text, at: i) {
            let rest = text[text.index(after: i)...]
            for name in choices {
                let candidate = rest.prefix(name.count)
                guard candidate.lowercased() == name else { continue }
                if candidate.endIndex != rest.endIndex,
                   let next = rest[candidate.endIndex].unicodeScalars.first,
                   next == "_" || CharacterSet.alphanumerics.contains(next) || CharacterSet.nonBaseCharacters.contains(next) {
                    continue
                }
                if seen.insert(name).inserted { result += names[name] ?? [] }
                break
            }
        }
        return Array(result.prefix(MentionQuery.maxPicks))
    }
}
