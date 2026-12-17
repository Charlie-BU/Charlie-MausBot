import SwiftUI

private struct ReferenceCard: View {
    let quote: String
    var comment: String?
    var reply = false
    let action: () -> Void
    var remove: (() -> Void)?

    var body: some View {
        HStack(spacing: 5) {
            Button(action: action) {
                HStack(spacing: 9) {
                    Capsule().fill(Palette.accent).frame(width: 3)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(verbatim: quote)
                            .lineLimit(remove == nil ? 3 : 1).foregroundStyle(Palette.inkSecondary).font(.footnote)
                        if let comment {
                            Text(verbatim: comment).font(.subheadline).lineLimit(remove == nil ? nil : 1)
                        } else if remove != nil {
                            Label(reply ? "回复" : "添加评论", systemImage: reply ? "arrowshape.turn.up.left" : "text.bubble")
                                .font(.caption).foregroundStyle(Palette.accentText)
                        }
                    }.multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                }.fixedSize(horizontal: false, vertical: true)
                .padding(.leading, 10).padding(.trailing, remove == nil ? 12 : 0)
                .padding(.vertical, 8).frame(minHeight: 44).contentShape(Rectangle())
            }
            .accessibilityLabel((reply ? "定位回复原文 " : remove == nil ? "定位引用 " : "编辑引用 ") + quote)
            .accessibilityIdentifier(reply ? "reply-preview" : "citation-preview")
            if let remove {
                IconButton("xmark", reply ? "取消回复" : "移除引用", size: 13, action: remove)
                    .accessibilityIdentifier(reply ? "cancel-reference" : "remove-citation")
            }
        }
        .frame(maxWidth: remove == nil ? 300 : 230)
        .background(Palette.panel, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.hairline, lineWidth: 0.5))
    }
}

struct ReplyCard: View {
    let id: String
    var locate: (() -> Void)?
    @Environment(Workspace.self) private var model

    var body: some View {
        let source = model.displayed.messages.last { $0.id == id } ?? model.history.messages.last { $0.id == id }
        ReferenceCard(quote: source?.replyExcerpt ?? model.draft.replyPreview ?? "查看原消息", reply: true,
                      action: locate ?? { model.reload(message: id) }, remove: {
            var draft = model.draft
            draft.replyID = nil
            draft.replyPreview = nil
            model.draft = draft
        })
    }
}

struct CitationCard: View {
    let citation: Citation
    var draft = false
    @Environment(Workspace.self) private var model
    @Environment(Navigation.self) private var navigation

    var body: some View {
        ReferenceCard(quote: citation.quote, comment: citation.comment, action: {
            if draft { navigation.panel = .comment(citation) }
            else if citation.source.ownerId == model.selectedID && citation.source.threadId == model.thread {
                navigation.cited = citation
                model.reload(message: citation.source.messageId)
            } else { model.notice = "引用来自另一段对话，可在收件箱中查看原消息。" }
        }, remove: draft ? { model.removeCitation(citation) } : nil)
    }
}

struct CitationCommentView: View {
    let citation: Citation
    @State private var text: String
    @FocusState private var typing: Bool
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss

    init(citation: Citation) {
        self.citation = citation
        _text = State(initialValue: citation.comment ?? "")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SheetTitle(citation.comment == nil ? "添加评论" : "编辑评论")
            ScrollView {
                Text(verbatim: citation.quote).font(.callout).foregroundStyle(Palette.inkSecondary)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20)
            }.frame(maxHeight: 104)
            TextField("写下评论…", text: $text, axis: .vertical)
                .lineLimit(3...8).textFieldStyle(.plain).focused($typing).padding(.vertical, 12).fieldSurface()
                .padding(.horizontal, 18).accessibilityIdentifier("citation-comment")
            HStack {
                let count = text.trimmed.utf16.count
                Text("\(count) / \(Citation.commentLimit)").font(.caption).monospacedDigit()
                    .foregroundStyle(count > Citation.commentLimit ? Palette.danger : Palette.inkSecondary)
                Spacer()
                Button("加入草稿") {
                    if let updated = citation.annotated(text) {
                        model.addCitation(updated)
                        dismiss()
                    }
                }.buttonStyle(InkButton()).disabled(count > Citation.commentLimit)
            }.padding(.horizontal, 20)
            Spacer(minLength: 0)
        }.sheetSurface().onAppear { typing = true }
    }
}

extension String {
    var selectableBody: String {
        MarkdownBlock.parse(self).map { block in
            switch block {
            case .text(let value), .quote(let value), .heading(let value, _):
                return String(StreamReveal.Fragment.parse(value).characters)
            case .code(_, let code): return code
            case .rule: return ""
            case .table(let rows, _):
                return rows.map { row in row.map { String(StreamReveal.Fragment.parse($0).characters) }.joined(separator: "\t") }.joined(separator: "\n")
            }
        }.joined(separator: "\n")
    }
}

#if os(iOS)
struct SelectablePassage: UIViewRepresentable {
    let text: String
    let mine: Bool
    @Binding var selection: NSRange
    var perform: (NSRange, Bool) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }
    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: SelectablePassage
        init(_ value: SelectablePassage) { parent = value }
        func textViewDidChangeSelection(_ textView: UITextView) {
            if parent.selection != textView.selectedRange { parent.selection = textView.selectedRange }
        }

        func textView(_ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
            guard range.length > 0 else { return nil }
            let quote = UIAction(title: "引用", image: UIImage(systemName: "quote.opening")) { [weak self] _ in
                self?.parent.perform(range, false)
            }
            let comment = UIAction(title: "添加评论", image: UIImage(systemName: "text.bubble")) { [weak self] _ in
                self?.parent.perform(range, true)
            }
            return UIMenu(children: [quote, comment] + suggestedActions)
        }
    }

    func makeUIView(context: Context) -> UITextView {
        let view = UITextView(usingTextLayoutManager: true)
        view.backgroundColor = .clear
        view.isEditable = false
        view.isScrollEnabled = false
        view.isSelectable = true
        view.adjustsFontForContentSizeCategory = true
        view.textContainer.lineFragmentPadding = 0
        view.textContainerInset = .zero
        view.text = text
        view.textColor = mine ? .white : UIColor(Palette.ink)
        view.tintColor = mine ? .white : UIColor(Palette.accentText)
        view.font = .preferredFont(forTextStyle: .body)
        view.selectedRange = selection
        view.delegate = context.coordinator
        view.accessibilityIdentifier = "selected-passage"
        DispatchQueue.main.async { [weak view] in
            guard let view, view.window != nil else { return }
            let range = view.selectedRange
            view.becomeFirstResponder()
            view.selectedRange = range
        }
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        context.coordinator.parent = self
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextView, context: Context) -> CGSize? {
        guard let width = proposal.width, width > 0 else { return nil }
        return CGSize(width: width, height: ceil(uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height))
    }
}
#endif
