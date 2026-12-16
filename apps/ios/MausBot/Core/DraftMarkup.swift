import Foundation

struct DraftLayout {
    enum Style: Equatable {
        case heading(Int), quote, list, bold, italic, strike, code, codeBlock, fence, link, mention(MentionNode), mode
    }

    struct Run: Equatable {
        let style: Style
        let source: NSRange
        let content: NSRange
    }

    private struct Substitution {
        let source: NSRange
        let display: NSRange
    }

    private static let line = try! NSRegularExpression(pattern: #"^([ \t]*)(#{1,6}|>|[-+*]|\d{1,9}[.)])([ \t]+)"#)
    private static let inline = try! NSRegularExpression(pattern:
        #"(?<!\\)(?:\u0060([^\u0060\n]+)\u0060|\[([^\[\]\n]+)\]\([^\s()\n]+\)|\*\*([^*\n]+)\*\*|(?<!\w)__([^_\n]+)__(?!\w)|~~([^~\n]+)~~|(?<!\*)\*([^*\n]+)\*(?!\*)|(?<!\w)_([^_\n]+)_(?!\w))"#)
    private(set) var runs: [Run] = []
    private var replacements: [Substitution] = []
    private(set) var text = ""
    let source: String

    init(_ draft: Draft, revealing caret: Int? = nil) {
        source = draft.text
        let raw = source as NSString
        guard raw.length > 0 else { return }
        let nodes = draft.validNodes
        var edits: [(NSRange, String)] = []
        if let mode = draft.editorMode {
            let range = NSRange(location: 0, length: mode.utf16.count)
            runs.append(Run(style: .mode, source: range, content: range))
        }
        var offset = 0
        var opening: String?
        var nodeIndex = 0
        while offset < raw.length {
            var end = 0, next = 0
            raw.getLineStart(nil, end: &next, contentsEnd: &end, for: NSRange(location: offset, length: 0))
            let row = NSRange(location: offset, length: end - offset)
            offset = next
            guard row.length > 0 else { continue }
            let value = raw.substring(with: row)
            if let fence = opening {
                let close = MarkdownBlock.closes(value, fence)
                if close { opening = nil }
                runs.append(Run(style: close ? .fence : .codeBlock, source: row, content: row))
                continue
            } else if let fence = MarkdownBlock.fence(value) {
                opening = fence
                runs.append(Run(style: .fence, source: row, content: row))
                continue
            }
            if let prefix = Self.line.firstMatch(in: source, options: [], range: row) {
                let marker = prefix.range(at: 2)
                let symbol = raw.substring(with: marker)
                let tail = NSMaxRange(prefix.range)
                let content = NSRange(location: tail, length: end - tail)
                let style: Style
                switch symbol.first {
                case "#":
                    style = .heading(marker.length)
                    if content.length > 0 && caret != tail { edits.append((prefix.range, "")) }
                case ">":
                    style = .quote
                    edits.append((marker, "▏"))
                default:
                    style = .list
                    if marker.length == 1 { edits.append((marker, "•")) }
                }
                runs.append(Run(style: style, source: row, content: content))
            }
            guard value.contains(where: { "*_~[\u{60}".contains($0) }) else { continue }
            let styles: [Style] = [.code, .link, .bold, .bold, .strike, .italic, .italic]
            for match in Self.inline.matches(in: source, range: row) {
                guard let i = (1..<match.numberOfRanges).first(where: { match.range(at: $0).location != NSNotFound }) else { continue }
                let content = match.range(at: i)
                while nodeIndex < nodes.count && NSMaxRange(nodes[nodeIndex].range) <= match.range.location { nodeIndex += 1 }
                if nodeIndex < nodes.count, nodes[nodeIndex].start < NSMaxRange(match.range),
                   !NSEqualRanges(NSIntersectionRange(content, nodes[nodeIndex].range), nodes[nodeIndex].range) { continue }
                runs.append(Run(style: styles[i - 1], source: match.range, content: content))
                if let caret, caret > match.range.location && caret < NSMaxRange(match.range) { continue }
                edits.append((NSRange(location: match.range.location, length: content.location - match.range.location), ""))
                edits.append((NSRange(location: NSMaxRange(content), length: NSMaxRange(match.range) - NSMaxRange(content)), ""))
            }
        }
        for node in nodes {
            runs.append(Run(style: .mention(node), source: node.range, content: node.range))
            edits.append((node.range, "\u{fffc}"))
        }
        guard !edits.isEmpty else { text = source; return }
        var previous = 0
        let output = NSMutableString(capacity: raw.length)
        for (range, replacement) in edits.sorted(by: { $0.0.location < $1.0.location }) where range.location >= previous {
            output.append(raw.substring(with: NSRange(location: previous, length: range.location - previous)))
            let displayed = NSRange(location: output.length, length: replacement.utf16.count)
            replacements.append(Substitution(source: range, display: displayed))
            output.append(replacement)
            previous = NSMaxRange(range)
        }
        output.append(raw.substring(from: previous))
        text = output as String
    }

    private func project(_ index: Int, fromSource: Bool, forward: Bool) -> Int {
        var low = 0, high = replacements.count
        while low < high {
            let mid = (low + high) / 2
            let r = fromSource ? replacements[mid].source : replacements[mid].display
            if r.location < index || (forward && r.location == index) { low = mid + 1 }
            else { high = mid }
        }
        guard low > 0 else { return index }
        let edit = replacements[low - 1]
        let from = fromSource ? edit.source : edit.display
        let to = fromSource ? edit.display : edit.source
        if index == from.location && from.length > 0 { return to.location }
        return NSMaxRange(to) + max(0, index - NSMaxRange(from))
    }

    func displayed(_ raw: NSRange) -> NSRange {
        guard raw.location <= source.utf16.count, raw.length <= source.utf16.count - raw.location else {
            return NSRange(location: text.utf16.count, length: 0)
        }
        let start = project(raw.location, fromSource: true, forward: true)
        let end = project(NSMaxRange(raw), fromSource: true, forward: true)
        return NSRange(location: start, length: max(0, end - start))
    }

    func rawRange(_ visible: NSRange, editing: Bool = false) -> NSRange {
        let length = text.utf16.count
        guard visible.location <= length, visible.length <= length - visible.location else {
            return NSRange(location: source.utf16.count, length: 0)
        }
        let start = project(visible.location, fromSource: false, forward: true)
        if visible.length == 0 { return NSRange(location: start, length: 0) }
        let end = project(NSMaxRange(visible), fromSource: false, forward: false)
        var result = NSRange(location: start, length: max(0, end - start))
        if editing {
            for run in runs where run.content.length > 0 && run.content.location >= start && NSMaxRange(run.content) <= end {
                result = NSUnionRange(result, run.source)
            }
        }
        return result
    }

    func continuing(at caret: Int) -> (NSRange, String)? {
        let raw = source as NSString
        guard caret > 0 && caret <= raw.length, !runs.contains(where: {
            ($0.style == .codeBlock || $0.style == .fence) && $0.source.location < caret && caret <= NSMaxRange($0.source)
        }) else { return nil }
        var start = 0, end = 0
        raw.getLineStart(&start, end: nil, contentsEnd: &end, for: NSRange(location: caret, length: 0))
        let range = NSRange(location: start, length: caret - start)
        guard let match = Self.line.firstMatch(in: source, range: range) else { return nil }
        var marker = raw.substring(with: match.range(at: 2))
        guard !marker.hasPrefix("#") else { return nil }
        if NSMaxRange(match.range) == end { return (range, "") }
        if let number = Int(marker.dropLast()), let suffix = marker.last {
            marker = String(number + 1) + String(suffix)
        }
        return (NSRange(location: caret, length: 0), "\n" + raw.substring(with: match.range(at: 1)) + marker + " ")
    }
}
