import SwiftUI
import QuartzCore

@MainActor enum MarkdownCache {
    private final class Box<Value> {
        let value: Value
        init(_ value: Value) { self.value = value }
    }

    private struct Document {
        let blocks: [MarkdownBlock]
        let slices: [Range<Int>]
    }

    private static let documentStore: NSCache<NSString, Box<Document>> = {
        let cache = NSCache<NSString, Box<Document>>()
        cache.totalCostLimit = 4 * 1024 * 1024
        return cache
    }()

    private static let richStore: NSCache<NSString, Box<AttributedString>> = {
        let cache = NSCache<NSString, Box<AttributedString>>()
        cache.totalCostLimit = 4 * 1024 * 1024
        cache.countLimit = 2048
        return cache
    }()

    private static func document(_ text: String) -> Document {
        let key = text as NSString
        if let cached = documentStore.object(forKey: key) { return cached.value }
        let blocks = MarkdownBlock.parse(text)
        let doc = Document(blocks: blocks, slices: makeSlices(blocks))
        documentStore.setObject(Box(doc), forKey: key, cost: max(128, text.utf8.count))
        return doc
    }

    private static func makeSlices(_ list: [MarkdownBlock]) -> [Range<Int>] {
        guard list.count > 12 else { return [] }
        var result: [Range<Int>] = []
        var start = 0
        for (i, block) in list.enumerated() {
            let standalone: Bool
            switch block {
            case .table, .code: standalone = true
            default: standalone = false
            }
            if standalone {
                if i > start { result.append(start..<i) }
                result.append(i..<(i + 1))
                start = i + 1
            } else if (i - start + 1) >= 3 || i == list.count - 1 {
                result.append(start..<(i + 1))
                start = i + 1
            }
        }
        return result
    }

    static func blocks(_ text: String) -> [MarkdownBlock] {
        document(text).blocks
    }

    static func slices(_ text: String) -> [Range<Int>] {
        document(text).slices
    }

    static func rich(_ value: String) -> AttributedString {
        let key = value as NSString
        if let cached = richStore.object(forKey: key) { return cached.value }
        let parsed = StreamReveal.Fragment.parse(value)
        richStore.setObject(Box(parsed), forKey: key, cost: max(128, value.utf8.count))
        return parsed
    }
}

struct MarkdownView: View, Equatable {
    let text: String
    var context: MessageFiles?
    var onTint = false
    var streamBegan: Double?
    var style: Font.TextStyle = .body
    var range: Range<Int>? = nil
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var playback = StreamReveal.Playback()
    nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.text == rhs.text && lhs.context == rhs.context && lhs.onTint == rhs.onTint &&
            lhs.streamBegan == rhs.streamBegan && lhs.style == rhs.style && lhs.range == rhs.range
    }

    private var secondary: Color { onTint ? .white.opacity(0.92) : Palette.inkSecondary }
    private var inset: Color { onTint ? .black.opacity(0.16) : Palette.inset }
    @Environment(Navigation.self) private var navigation

    @ViewBuilder private func rich(_ value: String, _ frame: StreamReveal?, _ slot: StreamReveal.Slot) -> some View {
        if let fragment = frame?.parts[slot] {
            StreamingText(rich: fragment.rich, words: fragment.words, onTint: onTint)
        } else {
            let parsed = streamBegan == nil ? MarkdownCache.rich(value) : StreamReveal.Fragment.parse(value)
            if value.contains("@") {
                StreamingText(rich: parsed, words: [], onTint: onTint)
            } else {
                Text(parsed)
            }
        }
    }

    var body: some View {
        let frame = playback.frame(text, streamAge: streamBegan.map { (Double.nowMS - $0) / 1_000 },
                                   now: CACurrentMediaTime(), reduced: reduced)
        let blocks = frame?.blocks ?? (streamBegan == nil ? MarkdownCache.blocks(text) : MarkdownBlock.parse(text, streaming: true))
        let visible: Range<Int> = range.map { r in
            let lower = min(max(0, r.lowerBound), blocks.count)
            return lower..<min(max(lower, r.upperBound), blocks.count)
        } ?? blocks.indices
        VStack(alignment: .leading, spacing: 8) {
            ForEach(visible, id: \.self) { index in
                let block = blocks[index]
                let slot = StreamReveal.Slot(block: index)
                switch block {
                case let .text(value):
                    rich(value, frame, slot)
                case let .heading(value, level):
                    rich(value, frame, slot).font(level == 1 ? .title2.bold() : level == 2 ? .title3.bold() : .headline).accessibilityAddTraits(.isHeader)
                case let .quote(value):
                    HStack(spacing: 10) {
                        Capsule().fill(onTint ? .white.opacity(0.55) : Palette.hairline).frame(width: 3)
                        rich(value, frame, slot).foregroundStyle(secondary)
                    }.fixedSize(horizontal: false, vertical: true)
                case let .code(language, source):
                    VStack(alignment: .leading, spacing: 0) {
                        HStack {
                            Text(language.nonempty ?? "代码").lineLimit(1).font(.system(.subheadline, design: .monospaced))
                            Spacer()
                            IconButton("doc.on.doc", "复制代码", size: 14) {
                                copyText(source)
                                navigation.banner = "已复制代码"
                            }
                        }.padding(.leading, 12).foregroundStyle(secondary)
                        ScrollView(.horizontal) {
                            Text(verbatim: source).font(.system(.subheadline, design: .monospaced)).fixedSize()
                                .textSelection(.enabled).padding(.horizontal, 12).padding(.bottom, 12)
                        }
                    }.background(inset, in: RoundedRectangle(cornerRadius: 12))
                case let .table(rows, align):
                    MarkdownTable(rows: rows, align: align, inset: inset) { row, column in
                        rich(rows[row][column], frame, .init(block: index, row: row, column: column))
                    }
                    .padding(.bottom, index + 1 < blocks.count ? 4 : 0)
                case .rule: Divider().overlay(onTint ? .white.opacity(0.45) : Palette.hairline)
                }
            }
        }
        .task(id: streamBegan == nil && frame != nil) {
            guard streamBegan == nil, let frame else { return }
            let delay = max(0, frame.deadline - CACurrentMediaTime())
            if delay > 0 {
                do { try await Task.sleep(for: .seconds(delay)) } catch { return }
            }
            playback.discardFinished(at: CACurrentMediaTime())
        }
        .font(.system(style))
        .multilineTextAlignment(.leading)
        .tint(onTint ? .white : Palette.accentText)
        .fixedSize(horizontal: false, vertical: true)
        .environment(\.openURL, OpenURLAction { url in
            if let context, let file = context.link(url) {
                navigation.preview(file, in: context)
                return .handled
            }
            guard ["https", "http"].contains(url.scheme?.lowercased()), url.host != nil,
                  url.user == nil, url.password == nil else { return .discarded }
            return .systemAction
        })
    }
}

extension EnvironmentValues {
    @Entry var tableWidth: CGFloat = 308
}

private struct MarkdownTable<Cell: View>: View {
    let rows: [[String]]
    let align: [MarkdownBlock.Column]
    let inset: Color
    @ViewBuilder let cell: (Int, Int) -> Cell
    @ScaledMetric(relativeTo: .subheadline) private var unit: CGFloat = 15
    @Environment(\.tableWidth) private var hintedWidth
    @State private var measuredWidth: CGFloat?
    private var available: CGFloat { measuredWidth ?? hintedWidth }

    private var widths: [CGFloat] {
        let budget = max(128, available - CGFloat(align.count) * 20)
        var widths = align.indices.map { column in
            var longest: CGFloat = 0
            for row in rows.prefix(24) {
                let width = row[column].prefix(40).reduce(CGFloat.zero) { $0 + ($1.isASCII ? 0.56 : 1) }
                longest = max(longest, width)
            }
            return ceil(min(16, max(3.6, longest + 0.55)) * unit)
        }
        let total = widths.reduce(0, +)
        if total < budget, !widths.isEmpty {
            for i in widths.indices { widths[i] += floor((budget - total) / CGFloat(widths.count)) }
        } else if total > budget && widths.count <= 3 {
            let minimum = unit * 4
            let flexible = widths.reduce(0) { $0 + max(0, $1 - minimum) }
            let portion = min(1, (total - budget) / max(1, flexible))
            for i in widths.indices { widths[i] -= ceil(portion * max(0, widths[i] - minimum)) }
        }
        return widths
    }

    private func grid(_ sizes: [CGFloat], width: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(rows.indices, id: \.self) { row in
                if row != 0 { Divider() }
                HStack(alignment: .top, spacing: 0) {
                    ForEach(align.indices, id: \.self) { column in
                        let side = align[column]
                        cell(row, column)
                            .font(row == 0 ? .subheadline.weight(.semibold) : .subheadline)
                            .multilineTextAlignment(side == .right ? .trailing : side == .center ? .center : .leading)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(width: sizes[column], alignment: side == .right ? .trailing : side == .center ? .center : .leading)
                            .padding(.horizontal, 10).padding(.vertical, 9)
                    }
                }
                .background(row == 0 ? inset : Color.clear)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(row == 0 ? .isHeader : [])
                .accessibilityIdentifier("table-row-\(row)")
            }
        }.frame(width: width)
    }

    var body: some View {
        let sizes = widths
        let content = sizes.reduce(0, +) + CGFloat(sizes.count) * 20
        Group {
            if content > available + 1 {
                ScrollView(.horizontal) { grid(sizes, width: content) }
                    .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
            } else {
                grid(sizes, width: content)
            }
        }
        .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
        .onGeometryChange(for: CGFloat.self) { floor($0.size.width) } action: { width in
            guard width > 0, width != available else { return }
            measuredWidth = width
        }
        .background(inset.opacity(0.38), in: RoundedRectangle(cornerRadius: 12))
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.hairline, lineWidth: 0.5))
    }
}
