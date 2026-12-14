import Foundation

struct StreamReveal {
    struct Slot: Hashable {
        let block: Int
        var row: Int = 0
        var column: Int = 0
    }

    struct Word {
        let value: String
        let offset: Int
        let range: Range<AttributedString.Index>
        var start: TimeInterval
    }

    struct Fragment {
        let source: String
        let rich: AttributedString
        private let visible: String
        var words: [Word]

        init(_ source: String, previous: Fragment?) {
            self.source = source
            let rich = Self.parse(source)
            self.rich = rich
            var result: [Word] = []
            let string = String(rich.characters)
            visible = string
            for run in rich.runs where run.link == nil && run.inlinePresentationIntent?.contains(.code) != true {
                guard let span = Range(run.range, in: string) else { continue }
                var cursor = span.lowerBound
                func append(_ range: Range<String.Index>) {
                    guard !range.isEmpty, !string[range].allSatisfy(\.isWhitespace),
                          let lower = AttributedString.Index(range.lowerBound, within: rich),
                          let upper = AttributedString.Index(range.upperBound, within: rich),
                          lower >= (result.last?.range.upperBound ?? rich.startIndex) else { return }
                    let offset = string.utf8.distance(from: string.startIndex, to: range.lowerBound)
                    result.append(Word(value: String(string[range]), offset: offset, range: lower..<upper, start: .infinity))
                }
                func symbols(until end: String.Index) {
                    while cursor < end {
                        let next = string.index(after: cursor)
                        if !string[cursor].isWhitespace { append(cursor..<next) }
                        cursor = next
                    }
                }
                string.enumerateSubstrings(in: span, options: [.byWords, .substringNotRequired]) { _, range, _, _ in
                    symbols(until: range.lowerBound)
                    append(range)
                    cursor = range.upperBound
                }
                symbols(until: span.upperBound)
            }
            if let previous {
                // Foundation can change CJK word boundaries when more characters arrive.
                let old = previous.words
                let common = string.utf8.starts(with: previous.visible.utf8) ? previous.visible.utf8.count :
                    string.commonPrefix(with: previous.visible, options: .literal).utf8.count
                var prefix = 0
                var index = 0
                while prefix < result.count, result[prefix].offset < common, index < old.count {
                    let offset = result[prefix].offset
                    while index + 1 < old.count && old[index + 1].offset <= offset { index += 1 }
                    if offset >= old[index].offset && offset < old[index].offset + old[index].value.utf8.count {
                        result[prefix].start = old[index].start
                    }
                    prefix += 1
                }
                var suffix = 0
                while suffix + prefix < result.count, suffix < old.count,
                      old[old.count - suffix - 1].offset >= common,
                      result[result.count - suffix - 1].value == old[old.count - suffix - 1].value {
                    result[result.count - suffix - 1].start = old[old.count - suffix - 1].start
                    suffix += 1
                }
            }
            words = result
        }

        static func parse(_ value: String) -> AttributedString {
            let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace,
                                                                  failurePolicy: .returnPartiallyParsedIfPossible)
            return (try? AttributedString(markdown: value, options: options)) ?? AttributedString(value)
        }
    }

    static let duration = 0.300
    private static let stagger = 0.016
    private static let horizon = 0.096

    let source: String
    let blocks: [MarkdownBlock]
    private(set) var parts: [Slot: Fragment]
    private(set) var lastStart: TimeInterval
    var deadline: TimeInterval { lastStart + Self.duration }

    static func updating(_ text: String, previous: Self?, streamAge: TimeInterval?, now: TimeInterval,
                         reduced: Bool) -> Self? {
        guard !reduced else { return nil }
        if let previous, previous.source == text { return previous }
        guard streamAge != nil || previous != nil else { return nil }
        let elapsed = previous == nil ? max(0, streamAge ?? 0) : 0
        return Self(text, previous: previous, now: now - elapsed)
    }

    init(_ text: String, previous: Self?, now: TimeInterval) {
        source = text
        let parsed = MarkdownBlock.parse(text)
        blocks = parsed
        var fragments: [Slot: Fragment] = [:]
        var changed: [Slot] = []
        var fresh = 0
        func record(_ value: String, _ slot: Slot) {
            let old = previous?.parts[slot]
            if let old, old.source == value {
                fragments[slot] = old
                return
            }
            let fragment = Fragment(value, previous: old)
            fragments[slot] = fragment
            changed.append(slot)
            fresh += fragment.words.count(where: { $0.start.isInfinite })
        }
        for (index, block) in parsed.enumerated() {
            switch block {
            case .text(let value), .quote(let value), .heading(let value, _):
                record(value, Slot(block: index))
            case .table(let rows):
                for (r, row) in rows.enumerated() {
                    for (c, value) in row.enumerated() { record(value, Slot(block: index, row: r, column: c)) }
                }
            case .code, .rule: break
            }
        }
        let previousStart = previous?.lastStart ?? -.infinity
        let base = max(now, previousStart)
        let interval = min(Self.stagger, max(0, now + Self.horizon - base) / Double(max(1, fresh - 1)))
        var offset = 0
        for slot in changed {
            guard var fragment = fragments.removeValue(forKey: slot) else { continue }
            for index in fragment.words.indices where fragment.words[index].start.isInfinite {
                fragment.words[index].start = base + Double(offset) * interval
                offset += 1
            }
            fragments[slot] = fragment
        }
        lastStart = fresh > 0 ? base + Double(fresh - 1) * interval : previousStart
        parts = fragments
    }

    static func opacity(age: TimeInterval) -> Double {
        if age <= 0 { return 0 }
        if age >= duration { return 1 }
        let x = age / duration
        // CSS ease-in-out has Bezier controls (0.42, 0) and (0.58, 1).
        var t = x
        for _ in 0..<3 {
            let estimate = t * (1.26 + t * (-0.78 + t * 0.52))
            t -= (estimate - x) / (1.26 + t * (-1.56 + t * 1.56))
        }
        return t * t * (3 - 2 * t)
    }
}
