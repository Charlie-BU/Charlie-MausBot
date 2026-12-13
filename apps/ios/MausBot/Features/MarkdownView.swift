import SwiftUI

struct MarkdownView: View, Equatable {
    let text: String
    var context: MessageFiles?
    var onTint = false
    nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.text == rhs.text && lhs.context == rhs.context && lhs.onTint == rhs.onTint
    }

    private var secondary: Color { onTint ? .white.opacity(0.92) : Palette.inkSecondary }
    private var inset: Color { onTint ? .black.opacity(0.16) : Palette.inset }
    @Environment(Navigation.self) private var navigation

    private func rich(_ value: String) -> Text {
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace,
                                                               failurePolicy: .returnPartiallyParsedIfPossible)
        guard let result = try? AttributedString(markdown: value, options: options) else { return Text(verbatim: value) }
        return Text(result)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(MarkdownBlock.parse(text).enumerated()), id: \.offset) { _, block in
                switch block {
                case let .text(value):
                    rich(value).lineSpacing(5)
                case let .heading(value, level):
                    rich(value).font(.maus([19, 17, 16][min(level, 3) - 1], .semibold)).accessibilityAddTraits(.isHeader)
                case let .quote(value):
                    HStack(spacing: 10) {
                        Capsule().fill(onTint ? .white.opacity(0.55) : Palette.hairline).frame(width: 3)
                        rich(value).lineSpacing(4).foregroundStyle(secondary)
                    }.fixedSize(horizontal: false, vertical: true)
                case let .code(language, source):
                    VStack(alignment: .leading, spacing: 0) {
                        HStack {
                            Text(language.nonempty ?? "代码").lineLimit(1).font(.code)
                            Spacer()
                            IconButton("doc.on.doc", "复制代码", size: 14) {
                                copyText(source)
                                navigation.banner = "已复制代码"
                            }
                        }.padding(.leading, 12).foregroundStyle(secondary)
                        ScrollView(.horizontal) {
                            Text(verbatim: source).font(.code).lineSpacing(4).fixedSize()
                                .textSelection(.enabled).padding(.horizontal, 12).padding(.bottom, 12)
                        }
                    }.background(inset, in: RoundedRectangle(cornerRadius: 12))
                case let .table(rows):
                    ScrollView(.horizontal) {
                        Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 9) {
                            ForEach(rows.indices, id: \.self) { i in
                                GridRow {
                                    ForEach(rows[i].indices, id: \.self) { c in
                                        rich(rows[i][c]).font(.maus(14, i == 0 ? .semibold : .regular))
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
        .font(.maus(15))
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
