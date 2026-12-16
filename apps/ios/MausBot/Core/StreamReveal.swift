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

        init(_ source: String, previous: Fragment?, now: TimeInterval) {
            self.source = source
            let rich = Self.parse(source)
            self.rich = rich
            var result: [Word] = []
            let string = String(rich.characters)
            visible = string
            let common = previous.map {
                string.utf8.starts(with: $0.visible.utf8) ? $0.visible.utf8.count :
                    string.commonPrefix(with: $0.visible, options: .literal).utf8.count
            } ?? 0
            let active = previous?.words.first { $0.start + StreamReveal.duration > now }?.offset ?? common
            let scanFrom = Self.scanStart(in: string, before: min(active, common))
            typealias Attributes = AttributeScopes.FoundationAttributes
            for run in rich.runs where run[Attributes.LinkAttribute.self] == nil &&
                run[Attributes.InlinePresentationIntentAttribute.self]?.contains(.code) != true {
                guard let runSpan = Range(run.range, in: string), runSpan.upperBound > scanFrom else { continue }
                let span = max(runSpan.lowerBound, scanFrom)..<runSpan.upperBound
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
                var prefix = 0
                var index = 0
                while prefix < result.count, result[prefix].offset < common {
                    let offset = result[prefix].offset
                    while index + 1 < old.count && old[index + 1].offset <= offset { index += 1 }
                    if index < old.count, offset >= old[index].offset, offset < old[index].offset + old[index].value.utf8.count {
                        result[prefix].start = old[index].start
                    } else {
                        result[prefix].start = now - StreamReveal.duration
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

        private static func scanStart(in text: String, before offset: Int) -> String.Index {
            let anchor = text.utf8.index(text.startIndex, offsetBy: offset)
            guard let position = anchor.samePosition(in: text) else { return text.startIndex }
            return text.index(position, offsetBy: -24, limitedBy: text.startIndex) ?? text.startIndex
        }

        // CommonMark treats a closing delimiter after CJK punctuation as literal before the next sentence.
        private static let cjkStrong = try! NSRegularExpression(
            pattern: #"(?<!\*)\*\*(?![\s*])([^*\r\n]*[。！？；：，、」』）》】])(?:[ \t]+\*\*(?!\*)|\*\*(?=[\p{Han}\p{Hiragana}\p{Katakana}\p{Hangul}]))"#
        )

        static func parse(_ value: String) -> AttributedString {
            let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace,
                                                                  failurePolicy: .returnPartiallyParsedIfPossible)
            guard let parsed = try? AttributedString(markdown: value, options: options) else { return AttributedString(value) }
            guard value.contains("**"), !value.contains("\\*") else { return parsed }
            var repaired = AttributedString()
            var start = parsed.startIndex
            for run in parsed.runs where run.inlinePresentationIntent == nil && run.link == nil {
                let part = String(parsed[run.range].characters)
                let matches = cjkStrong.matches(in: part, range: NSRange(part.startIndex..., in: part))
                guard !matches.isEmpty else { continue }
                repaired.append(AttributedString(parsed[start..<run.range.lowerBound]))
                var cursor = part.startIndex
                for match in matches {
                    guard let span = Range(match.range, in: part), let content = Range(match.range(at: 1), in: part) else { continue }
                    repaired.append(AttributedString(part[cursor..<span.lowerBound], attributes: run.attributes))
                    var strong = AttributedString(part[content], attributes: run.attributes)
                    strong.inlinePresentationIntent = .stronglyEmphasized
                    repaired.append(strong)
                    cursor = span.upperBound
                }
                repaired.append(AttributedString(part[cursor...], attributes: run.attributes))
                start = run.range.upperBound
            }
            guard start != parsed.startIndex else { return parsed }
            repaired.append(AttributedString(parsed[start...]))
            return repaired
        }
    }

    final class Playback {
        private var previous: StreamReveal?

        func frame(_ text: String, streamAge: TimeInterval?, now: TimeInterval, reduced: Bool) -> StreamReveal? {
            if streamAge == nil { discardFinished(at: now) }
            previous = StreamReveal.updating(text, previous: previous, streamAge: streamAge, now: now, reduced: reduced)
            return previous
        }

        func discardFinished(at now: TimeInterval) {
            if let previous, !previous.streaming, previous.deadline <= now { self.previous = nil }
        }
    }

    static let duration = 0.300
    private static let stagger = 0.016
    private static let horizon = 0.096

    let source: String
    private let streaming: Bool
    let blocks: [MarkdownBlock]
    private(set) var parts: [Slot: Fragment]
    private(set) var lastStart: TimeInterval
    var deadline: TimeInterval { lastStart + Self.duration }

    static func updating(_ text: String, previous: Self?, streamAge: TimeInterval?, now: TimeInterval,
                         reduced: Bool) -> Self? {
        guard !reduced else { return nil }
        if let previous, previous.source == text, previous.streaming == (streamAge != nil) { return previous }
        guard streamAge != nil || previous != nil else { return nil }
        let elapsed = previous == nil ? max(0, streamAge ?? 0) : 0
        return Self(text, previous: previous, now: now - elapsed, streaming: streamAge != nil)
    }

    init(_ text: String, previous: Self?, now: TimeInterval, streaming: Bool = true) {
        source = text
        self.streaming = streaming
        let parsed = MarkdownBlock.parse(text, streaming: streaming)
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
            let fragment = Fragment(value, previous: old, now: now)
            fragments[slot] = fragment
            changed.append(slot)
            fresh += fragment.words.count(where: { $0.start.isInfinite })
        }
        for (index, block) in parsed.enumerated() {
            switch block {
            case .text(let value), .quote(let value), .heading(let value, _):
                record(value, Slot(block: index))
            case .table(let rows, _):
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
