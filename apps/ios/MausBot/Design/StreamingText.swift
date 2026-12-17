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

struct StreamingText: View {
    let rich: AttributedString
    let words: [StreamReveal.Word]
    let onTint: Bool
    @Environment(Workspace.self) private var model: Workspace?
    @Environment(\.colorScheme) private var scheme
    @Environment(\.displayScale) private var scale
    @ScaledMetric(relativeTo: .body) private var pointSize: CGFloat = 17

    var body: some View {
        let deadline = (words.lazy.map(\.start).max() ?? -.infinity) + StreamReveal.duration
        let now = CACurrentMediaTime()
        let mentions = rich.characters.contains("@") ? BotMention.matches(in: rich, peers: model?.peers ?? []) : []
        let finished = mentions.isEmpty ? Text(rich) : composed(mentions, at: .infinity)
        rendered(mentions, finished: finished, now: now, deadline: deadline)
            .accessibilityLabel(Text(verbatim: String(rich.characters)), isEnabled: !mentions.isEmpty)
    }

    @ViewBuilder private func rendered(_ mentions: [BotMention], finished: Text, now: TimeInterval, deadline: TimeInterval) -> some View {
        if now < deadline {
            let marked = composed(mentions, at: now)
            let origin = Date.now
            let ticks = Int(ceil((deadline - now) * 60))
            let dates = (0...ticks).lazy.map { origin.addingTimeInterval(Double($0) / 60) }
            TimelineView(.explicit(dates)) { _ in
                let time = CACurrentMediaTime()
                if time >= deadline { finished }
                else { marked.textRenderer(WordRenderer(now: time)) }
            }
        } else {
            finished
        }
    }

    private func composed(_ mentions: [BotMention], at now: TimeInterval) -> Text {
        var spans: [Text] = []
        var cursor = rich.startIndex
        var index = 0
        func append(until end: AttributedString.Index) {
            if cursor < end {
                spans.append(Text(AttributedString(rich[cursor..<end])))
                cursor = end
            }
        }
        func emit(until limit: AttributedString.Index) {
            while index < words.count, words[index].range.upperBound <= limit {
                let word = words[index]
                index += 1
                guard word.start + StreamReveal.duration > now, word.range.lowerBound >= cursor else { continue }
                append(until: word.range.lowerBound)
                var end = word.range.upperBound
                while index < words.count {
                    let next = words[index]
                    guard next.range.upperBound <= limit, next.start >= word.start, next.start - word.start < 1.0 / 240,
                          rich[end..<next.range.lowerBound].characters.allSatisfy(\.isWhitespace) else { break }
                    end = next.range.upperBound
                    index += 1
                }
                spans.append(Text(AttributedString(rich[cursor..<end])).customAttribute(WordArrival(time: word.start)))
                cursor = end
            }
            append(until: limit)
        }
        for mention in mentions {
            emit(until: mention.range.lowerBound)
            let peer = mention.peer
            let chip = MentionChip(name: peer.name, glyph: peer.glyph, fontSize: pointSize, scheme: scheme,
                                   scale: scale, onTint: onTint)
            var arrival: TimeInterval?
            while index < words.count, words[index].range.lowerBound < mention.range.upperBound {
                arrival = arrival ?? words[index].start
                index += 1
            }
            if let image = chip.image {
                let value = Image(image, scale: scale, label: Text(verbatim: "@" + peer.name)).renderingMode(.original)
                let piece = Text(value).baselineOffset(round((pointSize * 0.72 - CGFloat(image.height) / scale) / 2))
                if let arrival, arrival + StreamReveal.duration > now {
                    spans.append(piece.customAttribute(WordArrival(time: arrival)))
                } else { spans.append(piece) }
                cursor = mention.range.upperBound
            } else { append(until: mention.range.upperBound) }
        }
        emit(until: rich.endIndex)
        func join(_ values: ArraySlice<Text>) -> Text {
            guard values.count > 1 else { return values.first ?? Text(verbatim: "") }
            let middle = values.startIndex + values.count / 2
            return Text("\(join(values[..<middle]))\(join(values[middle...]))")
        }
        return join(spans[...])
    }
}

struct MentionChip: View {
    let name: String
    let glyph: Glyph
    let fontSize: CGFloat
    var maxWidth: CGFloat = 178
    let scheme: ColorScheme
    let scale: CGFloat
    var onTint = false

    var body: some View {
        let size = max(16, fontSize + 1)
        HStack(spacing: 4) {
            Avatar(glyph: glyph, size: size, animates: false)
            Text(verbatim: name).font(.system(size: size * 0.86, weight: .medium))
                .lineLimit(1).truncationMode(.tail).foregroundStyle(onTint ? .white : Palette.accentText)
        }
        .padding(.leading, 5).padding(.trailing, 8).frame(height: ceil(size + 6))
        .frame(maxWidth: maxWidth, alignment: .leading).fixedSize()
        .background(onTint ? Color.white.opacity(0.18) : Palette.accent.opacity(0.13), in: Capsule())
        .environment(\.colorScheme, scheme)
    }

    private static let cache: NSCache<NSString, CGImage> = {
        let cache = NSCache<NSString, CGImage>()
        cache.countLimit = 96
        cache.totalCostLimit = 8 * 1024 * 1024
        return cache
    }()

    var image: CGImage? {
        let key = "\(glyph.value):\(fontSize):\(maxWidth):\(scheme):\(scale):\(onTint):\(name)" as NSString
        if let cached = Self.cache.object(forKey: key) { return cached }
        let renderer = ImageRenderer(content: self)
        renderer.scale = scale
        guard let output = renderer.cgImage else { return nil }
        Self.cache.setObject(output, forKey: key, cost: output.height * output.bytesPerRow)
        return output
    }
}
