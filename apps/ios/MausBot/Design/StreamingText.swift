import SwiftUI
import QuartzCore

private struct WordArrival: TextAttribute {
    let time: TimeInterval
}

private struct WordRenderer: TextRenderer {
    let now: TimeInterval

    func draw(layout: Text.Layout, in context: inout GraphicsContext) {
        for line in layout {
            for run in line {
                guard let arrival = run[WordArrival.self] else {
                    context.draw(run)
                    continue
                }
                var layer = context
                layer.opacity *= StreamReveal.opacity(age: now - arrival.time)
                layer.draw(run)
            }
        }
    }
}

private extension StreamReveal.Fragment {
    func markedText(at now: TimeInterval) -> Text {
        var spans: [Text] = []
        var cursor = rich.startIndex
        var start: TimeInterval?
        var end = cursor
        func flush() {
            guard let start else { return }
            spans.append(Text(AttributedString(rich[cursor..<end])).customAttribute(WordArrival(time: start)))
            cursor = end
        }
        for word in words where word.start + StreamReveal.duration > now {
            if let start, word.start >= start, word.start - start < 1.0 / 240,
               end == word.range.lowerBound || rich[end..<word.range.lowerBound].characters.allSatisfy(\.isWhitespace) {
                end = word.range.upperBound
                continue
            }
            flush()
            if cursor < word.range.lowerBound {
                spans.append(Text(AttributedString(rich[cursor..<word.range.lowerBound])))
            }
            cursor = word.range.lowerBound
            end = word.range.upperBound
            start = word.start
        }
        flush()
        if cursor < rich.endIndex { spans.append(Text(AttributedString(rich[cursor...]))) }
        func join(_ values: ArraySlice<Text>) -> Text {
            guard values.count > 1 else { return values.first ?? Text(verbatim: "") }
            let middle = values.startIndex + values.count / 2
            return Text("\(join(values[..<middle]))\(join(values[middle...]))")
        }
        return join(spans[...])
    }
}

struct StreamingText: View {
    let fragment: StreamReveal.Fragment

    var body: some View {
        let last = fragment.words.lazy.map(\.start).max() ?? -.infinity
        let deadline = last + StreamReveal.duration
        let now = CACurrentMediaTime()
        if now < deadline {
            let marked = fragment.markedText(at: now)
            let origin = Date.now
            let ticks = Int(ceil((deadline - now) * 60))
            let dates = (0...ticks).lazy.map { origin.addingTimeInterval(Double($0) / 60) }
            TimelineView(.explicit(dates)) { _ in
                let time = CACurrentMediaTime()
                if time >= deadline {
                    Text(fragment.rich)
                } else {
                    marked.textRenderer(WordRenderer(now: time))
                }
            }
        } else {
            Text(fragment.rich)
        }
    }
}
