import Foundation

struct DraftSelection: Equatable {
    let text: String
    let range: Range<String.Index>

    init(_ text: String, selection: Range<String.Index>?) {
        self.text = text
        if let selection, selection.upperBound <= text.endIndex,
           let start = selection.lowerBound.samePosition(in: text),
           let end = selection.upperBound.samePosition(in: text) {
            range = start..<end
        } else {
            range = text.endIndex..<text.endIndex
        }
    }

    var mention: MentionQuery? {
        range.isEmpty ? MentionQuery(text, caret: range.lowerBound) : nil
    }

    enum Style: String { case bold, code, bullets, quote, heading, mention }

    func applying(_ style: Style) -> DraftSelection {
        switch style {
        case .bold: return wrap("**")
        case .code:
            let content = text[range]
            let span = content.split(whereSeparator: { $0 != "`" }).map(\.count).max() ?? 0
            if content.contains(where: \.isNewline) {
                let marker = String(repeating: "`", count: max(3, span + 1))
                let before = text[..<range.lowerBound]
                let after = text[range.upperBound...]
                if before.hasSuffix(marker + "\n") && after.hasPrefix("\n" + marker) {
                    let prefix = before.dropLast(marker.count + 1)
                    let suffix = after.dropFirst(marker.count + 1)
                    if (prefix.isEmpty || prefix.last?.isNewline == true) && (suffix.isEmpty || suffix.first?.isNewline == true) {
                        return Self.join(String(prefix), String(content), String(suffix))
                    }
                }
                let start = before.isEmpty || before.last?.isNewline == true ? "" : "\n"
                let end = after.isEmpty || after.first?.isNewline == true ? "" : "\n"
                return Self.join(String(before) + start + marker + "\n", String(content), "\n" + marker + end + after)
            }
            let space = content.first == "`" || content.last == "`" ? " " : ""
            return wrap(String(repeating: "`", count: span + 1), space: space)
        case .bullets: return prefix("- ")
        case .quote: return prefix("> ")
        case .heading: return prefix("## ")
        case .mention:
            let position = range.lowerBound
            let lead = MentionQuery.boundary(text, at: position) ? "@" : " @"
            return Self.join(String(text[..<position]) + lead, "", String(text[position...]))
        }
    }

    private func wrap(_ marker: String, space: String = "") -> DraftSelection {
        let before = text[..<range.lowerBound]
        let after = text[range.upperBound...]
        let selected = String(text[range])
        if before.hasSuffix(marker + space) && after.hasPrefix(space + marker) {
            return Self.join(String(before.dropLast(marker.count + space.count)), selected,
                             String(after.dropFirst(marker.count + space.count)))
        }
        return Self.join(String(before) + marker + space, selected, space + marker + after)
    }

    private func prefix(_ marker: String) -> DraftSelection {
        let head = text[..<range.lowerBound].lastIndex(where: \.isNewline).map { text.index(after: $0) } ?? text.startIndex
        let tail = !range.isEmpty && text[range].last?.isNewline == true
            ? text.index(before: range.upperBound)
            : text[range.upperBound...].firstIndex(where: \.isNewline) ?? text.endIndex
        let lines = text[head..<tail].split(omittingEmptySubsequences: false, whereSeparator: \.isNewline)
        let remove = lines.allSatisfy { $0.hasPrefix(marker) }
        let body = lines.map { remove ? String($0.dropFirst(marker.count)) : marker + String($0) }.joined(separator: "\n")
        if range.isEmpty {
            let distance = text.distance(from: head, to: range.lowerBound)
            let offset = max(0, distance + (remove ? -marker.count : marker.count))
            return Self.join(String(text[..<head]) + body.prefix(offset), "", String(body.dropFirst(offset)) + text[tail...])
        }
        return Self.join(String(text[..<head]), body, String(text[tail...]))
    }

    private static func join(_ prefix: String, _ selection: String, _ suffix: String) -> DraftSelection {
        let text = prefix + selection + suffix
        let bytes = text.utf8
        let start = bytes.index(bytes.startIndex, offsetBy: prefix.utf8.count)
        let end = bytes.index(start, offsetBy: selection.utf8.count)
        guard let lower = start.samePosition(in: text), let upper = end.samePosition(in: text) else {
            return DraftSelection(text, selection: nil)
        }
        return DraftSelection(text, selection: lower..<upper)
    }
}

extension Draft {
    mutating func pick(_ member: Peer, for query: MentionQuery) -> String.Index? {
        let existing = Set(pickedIDs)
        guard existing.count < MentionQuery.maxPicks || existing.contains(member.id) else { return nil }
        mentions = mentions.filter { existing.contains($0.key) }
        let result = query.inserting(member.name, in: text)
        mentions[member.id] = member.name
        text = result.text
        return result.caret
    }
}
