import SwiftUI
import QuartzCore

struct MarkdownView: View, Equatable {
    let text: String
    var context: MessageFiles?
    var onTint = false
    var streamBegan: Double?
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var reveal: StreamReveal?
    nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.text == rhs.text && lhs.context == rhs.context && lhs.onTint == rhs.onTint && lhs.streamBegan == rhs.streamBegan
    }

    private var secondary: Color { onTint ? .white.opacity(0.92) : Palette.inkSecondary }
    private var inset: Color { onTint ? .black.opacity(0.16) : Palette.inset }
    @Environment(Navigation.self) private var navigation

    @ViewBuilder private func rich(_ value: String, _ frame: StreamReveal?, _ slot: StreamReveal.Slot) -> some View {
        if let fragment = frame?.parts[slot] {
            StreamingText(fragment: fragment)
        } else {
            Text(StreamReveal.Fragment.parse(value))
        }
    }

    var body: some View {
        let frame = StreamReveal.updating(text, previous: reveal, streamAge: streamBegan.map { (Double.nowMS - $0) / 1_000 },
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
                case let .table(rows):
                    ScrollView(.horizontal) {
                        Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 9) {
                            ForEach(rows.indices, id: \.self) { i in
                                GridRow {
                                    ForEach(rows[i].indices, id: \.self) { c in
                                        rich(rows[i][c], frame, .init(block: index, row: i, column: c)).font(i == 0 ? .subheadline.bold() : .subheadline)
                                            .frame(maxWidth: 228, alignment: .leading).fixedSize(horizontal: false, vertical: true)
                                    }
                                }
                                if i == 0 { Divider().gridCellUnsizedAxes(.horizontal) }
                            }
                        }.padding(12)
                    }.background(inset, in: RoundedRectangle(cornerRadius: 12))
                case .rule: Divider().overlay(onTint ? .white.opacity(0.45) : Palette.hairline)
                }
            }
        }
        .onChange(of: frame?.source, initial: true) { reveal = frame }
        .task(id: streamBegan == nil ? frame?.deadline : nil) {
            guard streamBegan == nil, let frame else { return }
            reveal = frame
            try? await Task.sleep(for: .seconds(max(0, frame.deadline - CACurrentMediaTime())))
            if !Task.isCancelled { reveal = nil }
        }
        .font(.body)
        .tint(onTint ? .white : Palette.accentText)
        .fixedSize(horizontal: false, vertical: true)
        .environment(\.openURL, OpenURLAction { url in
            if let context, let file = context.link(url) {
                navigation.panel = .attachment(file, context)
                return .handled
            }
            guard ["https", "http"].contains(url.scheme?.lowercased()), url.host != nil,
                  url.user == nil, url.password == nil else { return .discarded }
            return .systemAction
        })
    }
}
