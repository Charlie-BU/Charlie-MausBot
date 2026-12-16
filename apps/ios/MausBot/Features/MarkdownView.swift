import SwiftUI
import QuartzCore

struct MarkdownView: View, Equatable {
    let text: String
    var context: MessageFiles?
    var onTint = false
    var darkText = false
    var streamBegan: Double?
    var style: Font.TextStyle = .body
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var playback = StreamReveal.Playback()
    nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.text == rhs.text && lhs.context == rhs.context && lhs.onTint == rhs.onTint && lhs.darkText == rhs.darkText
            && lhs.streamBegan == rhs.streamBegan && lhs.style == rhs.style
    }

    private var bubbleInk: Color { darkText ? .black : .white }
    private var secondary: Color { onTint ? (darkText ? .black : .white.opacity(0.92)) : Palette.inkSecondary }
    private var inset: Color { onTint ? (darkText ? Color.white : Color.black).opacity(0.16) : Palette.inset }
    @Environment(Navigation.self) private var navigation

    @ViewBuilder private func rich(_ value: String, _ frame: StreamReveal?, _ slot: StreamReveal.Slot) -> some View {
        if let fragment = frame?.parts[slot] {
            StreamingText(fragment: fragment)
        } else {
            Text(StreamReveal.Fragment.parse(value))
        }
    }

    var body: some View {
        let frame = playback.frame(text, streamAge: streamBegan.map { (Double.nowMS - $0) / 1_000 },
                                   now: CACurrentMediaTime(), reduced: reduced)
        let blocks = frame?.blocks ?? MarkdownBlock.parse(text, streaming: streamBegan != nil)
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { index, block in
                let slot = StreamReveal.Slot(block: index)
                switch block {
                case let .text(value):
                    rich(value, frame, slot)
                case let .heading(value, level):
                    rich(value, frame, slot).font(level == 1 ? .title2.bold() : level == 2 ? .title3.bold() : .headline).accessibilityAddTraits(.isHeader)
                case let .quote(value):
                    HStack(spacing: 10) {
                        Capsule().fill(onTint ? bubbleInk.opacity(0.55) : Palette.hairline).frame(width: 3)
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
                case .rule: Divider().overlay(onTint ? bubbleInk.opacity(0.45) : Palette.hairline)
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
        .tint(onTint ? bubbleInk : Palette.accentText)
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

private struct MarkdownTable<Cell: View>: View {
    let rows: [[String]]
    let align: [MarkdownBlock.Column]
    let inset: Color
    @ViewBuilder let cell: (Int, Int) -> Cell
    @ScaledMetric(relativeTo: .subheadline) private var unit: CGFloat = 15
    @State private var available: CGFloat = 308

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

    var body: some View {
        let sizes = widths
        ScrollView(.horizontal) {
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
            }.frame(width: sizes.reduce(0, +) + CGFloat(sizes.count) * 20)
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .onGeometryChange(for: CGFloat.self) { floor($0.size.width) } action: { if $0 > 0 { available = $0 } }
        .background(inset.opacity(0.38), in: RoundedRectangle(cornerRadius: 12))
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.hairline, lineWidth: 0.5))
    }
}
