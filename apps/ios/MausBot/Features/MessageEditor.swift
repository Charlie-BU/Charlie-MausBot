import SwiftUI

@MainActor @Observable
final class EditorSession {
    var selection: NSRange?
    var composing = false
    private(set) var generation = 0
    @ObservationIgnored let undo = UndoManager()
    @ObservationIgnored private var lastTyped: Date?

    init() {
        undo.levelsOfUndo = 60
    }

    func reset() {
        generation &+= 1
        undo.removeAllActions()
        lastTyped = nil
        selection = nil
        composing = false
    }

    func caret(in draft: Draft) -> String.Index? {
        guard !composing else { return nil }
        guard let selection else { return draft.text.endIndex }
        guard selection.length == 0 else { return nil }
        let caret = Range(selection, in: draft.text)?.lowerBound ?? draft.text.endIndex
        if draft.validNodes.contains(where: { NSMaxRange($0.range) == selection.location }) { return nil }
        return caret
    }

    func change(_ draft: Draft, in model: Workspace, to caret: NSRange?, typing: Bool = false) {
        let previous = model.draft
        let thread = model.thread
        let prior = selection
        let now = Date()
        if previous != draft && (!typing || lastTyped.map({ now.timeIntervalSince($0) > 0.6 }) != false || undo.isUndoing || undo.isRedoing) {
            undo.registerUndo(withTarget: self) { [weak model] session in
                MainActor.assumeIsolated {
                    guard let model, model.thread == thread else { return }
                    var restored = model.draft
                    restored.text = previous.text
                    restored.nodes = previous.nodes
                    session.change(restored, in: model, to: prior)
                }
            }
        }
        lastTyped = typing ? now : nil
        selection = caret
        if draft != previous { model.draft = draft }
    }
}

struct MessageEditor: View {
    let thread: String
    let session: EditorSession
    let members: [Peer]
    let prompt: String
    let lines: Int?
    @Binding var focused: Bool
    @Environment(Workspace.self) private var model

    var body: some View {
        let draft = model.local.drafts[thread] ?? Draft()
        ZStack(alignment: .topLeading) {
            #if os(iOS)
            NativeEditor(thread: thread, draft: draft, generation: session.generation, session: session, model: model, members: members,
                         selection: session.selection, prompt: prompt, lines: lines, focused: $focused)
            #else
            TextEditor(text: Binding(get: { model.local.drafts[thread]?.text ?? "" }, set: {
                guard model.thread == thread else { return }
                var updated = model.draft
                updated.text = $0
                session.change(updated, in: model, to: nil, typing: true)
            }))
            .font(.body).scrollContentBackground(.hidden)
            .frame(minHeight: 44, maxHeight: lines.map { CGFloat($0) * 22 + 20 } ?? .infinity)
            .onTapGesture { focused = true }
            #endif
            if draft.text.isEmpty && !session.composing {
                Text(verbatim: prompt).font(.body).foregroundStyle(Palette.inkSecondary).lineLimit(1)
                    .padding(.top, 11).allowsHitTesting(false).accessibilityHidden(true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

#if os(iOS)
private final class EditorUndo: UndoManager {
    weak var history: UndoManager?
    override var canUndo: Bool { history?.canUndo == true }
    override var canRedo: Bool { history?.canRedo == true }
    override func undo() { history?.undo() }
    override func redo() { history?.redo() }
}

private final class DocumentView: UITextView {
    weak var session: EditorSession?
    let bridge = EditorUndo()
    override var undoManager: UndoManager? { bridge }
    var enter: (() -> Bool)?
    var selectedSource: (() -> String?)?
    var softBreak: (() -> Void)?
    var erase: ((NSRange) -> Void)?
    var committed: (() -> Void)?
    var wantsFocus: (() -> Bool)?
    private var focusScheduled = false
    private var needsCaret = false
    private var caretScheduled = false
    private var lastReveal: CGPoint?

    func cancelCaretReveal() {
        needsCaret = false
        lastReveal = nil
    }

    func revealCaret() {
        needsCaret = true
        lastReveal = nil
        setNeedsLayout()
        guard !caretScheduled else { return }
        caretScheduled = true
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            caretScheduled = false
            guard !isTracking && !isDragging && !isDecelerating && isFirstResponder else { return }
            // SwiftUI can resize the text view in a second layout pass. A user
            // scroll between the two passes takes precedence over following the caret.
            guard needsCaret || lastReveal == contentOffset else { return }
            needsCaret = true
            layoutIfNeeded()
            updateCaret()
        }
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        reconcileFocus()
    }

    func reconcileFocus() {
        guard window != nil, !focusScheduled else { return }
        // UIKit can call the text delegate synchronously. Finish the SwiftUI
        // layout pass before transferring focus between the two editors.
        focusScheduled = true
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            focusScheduled = false
            guard window != nil, let wantsFocus else { return }
            if wantsFocus() {
                if !isFirstResponder, becomeFirstResponder() { revealCaret() }
            } else if isFirstResponder {
                resignFirstResponder()
            }
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        updateCaret()
    }

    private func updateCaret() {
        guard needsCaret, window != nil, bounds.height > 1 else { return }
        needsCaret = false
        guard !isTracking, !isDragging, !isDecelerating, markedTextRange == nil, let selection = selectedTextRange else { return }
        if isScrollAnimating { stopScrollingAndZooming() }
        let target = caretRect(for: selection.end).insetBy(dx: 0, dy: -6)
        let top = max(0, target.minY)
        let bottom = min(contentSize.height, target.maxY)
        let y = max(0, min(top, max(bounds.minY, bottom - bounds.height)))
        if abs(y - bounds.minY) > 0.5 {
            UIView.performWithoutAnimation { setContentOffset(CGPoint(x: contentOffset.x, y: y), animated: false) }
        }
        lastReveal = contentOffset
    }

    override func copy(_ sender: Any?) {
        if let value = selectedSource?() { UIPasteboard.general.string = value }
        else { super.copy(sender) }
    }

    override func unmarkText() {
        super.unmarkText()
        if session?.composing == true { committed?() }
    }

    override func insertText(_ text: String) {
        if text == "\n" && markedTextRange == nil && enter?() == true { return }
        super.insertText(text)
    }

    override func deleteBackward() {
        let cursor = selectedRange
        if markedTextRange == nil, cursor.length == 0, cursor.location > 0, cursor.location <= textStorage.length,
           (text as NSString).character(at: cursor.location - 1) == 0xfffc {
            erase?(NSRange(location: cursor.location - 1, length: 1))
        } else { super.deleteBackward() }
    }

    override func cut(_ sender: Any?) {
        guard selectedRange.length > 0 else { return }
        copy(sender)
        erase?(selectedRange)
    }

    override func paste(_ sender: Any?) {
        if let value = UIPasteboard.general.string { insertText(value.replacingOccurrences(of: "\u{fffc}", with: "")) }
        else { super.paste(sender) }
    }

    override var keyCommands: [UIKeyCommand]? {
        [UIKeyCommand(input: "\r", modifierFlags: .shift, action: #selector(lineBreak))]
    }

    @objc private func lineBreak() { softBreak?() }
}

private struct NativeEditor: UIViewRepresentable {
    let thread: String
    let draft: Draft
    let generation: Int
    let session: EditorSession
    let model: Workspace
    let members: [Peer]
    let selection: NSRange?
    let prompt: String
    let lines: Int?
    @Binding var focused: Bool
    @Environment(\.dynamicTypeSize) var type
    @Environment(\.colorScheme) var scheme

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> DocumentView {
        let view = DocumentView(frame: .zero, textContainer: nil)
        view.session = session
        view.bridge.history = session.undo
        view.bridge.disableUndoRegistration()
        view.delegate = context.coordinator
        view.wantsFocus = { [weak coordinator = context.coordinator] in coordinator?.parent.focused == true }
        view.backgroundColor = .clear
        view.textContainer.lineFragmentPadding = 0
        view.textContainerInset = UIEdgeInsets(top: 11, left: 0, bottom: 11, right: 0)
        view.contentInsetAdjustmentBehavior = .never
        view.keyboardDismissMode = lines == nil ? .interactive : .none
        view.isScrollEnabled = true
        view.alwaysBounceVertical = lines == nil
        view.autocorrectionType = .no
        view.autocapitalizationType = .none
        view.smartQuotesType = .no
        view.smartDashesType = .no
        view.allowsEditingTextAttributes = false
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.accessibilityIdentifier = lines == nil ? "draft-editor" : "composer"
        view.selectedSource = { [weak view, weak coordinator = context.coordinator] in
            guard let view, let coordinator, view.selectedRange.length > 0 else { return nil }
            let layout = coordinator.layout
            let range = layout.rawRange(view.selectedRange)
            return (layout.source as NSString).substring(with: range)
        }
        view.enter = { [weak view, weak coordinator = context.coordinator] in
            guard let view, let coordinator, view.selectedRange.length == 0 else { return false }
            return coordinator.continueList(in: view, at: view.selectedRange)
        }
        view.erase = { [weak view, weak coordinator = context.coordinator] range in
            guard let view else { return }
            coordinator?.replace(in: view, visible: range, with: "", typing: false)
        }
        view.committed = { [weak view, weak coordinator = context.coordinator] in
            if let view { coordinator?.textViewDidChange(view) }
        }
        view.softBreak = { [weak view, weak coordinator = context.coordinator] in
            guard let view else { return }
            coordinator?.replace(in: view, visible: view.selectedRange, with: "\n", typing: false)
        }
        return view
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: DocumentView, context: Context) -> CGSize? {
        guard let width = proposal.width, width > 1, width.isFinite else { return nil }
        if let lines {
            let cap = ceil(UIFont.preferredFont(forTextStyle: .body).lineHeight * CGFloat(lines)) + 24
            let h = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height
            return CGSize(width: width, height: max(44, min(h, cap)))
        }
        return CGSize(width: width, height: max(44, proposal.height ?? 240))
    }

    func updateUIView(_ view: DocumentView, context: Context) {
        let coordinator = context.coordinator
        let prior = coordinator.parent
        let changed = prior.type != type || prior.scheme != scheme || generation != prior.generation
        coordinator.parent = self
        view.accessibilityLabel = prompt
        if view.markedTextRange == nil && !session.composing {
            coordinator.render(view, force: changed)
        }
        if focused != view.isFirstResponder { view.reconcileFocus() }
    }

    static func dismantleUIView(_ view: DocumentView, coordinator: Coordinator) {
        view.delegate = nil
        view.wantsFocus = nil
        view.session = nil
    }

    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: NativeEditor
        var layout = DraftLayout(Draft())
        private var rendered: [MentionNode]?
        private var editing = false
        private var expected: (NSRange, String)?
        private var reveal: Int?
        private var lastSelection: NSRange?
        private var chips: [String: UIImage] = [:]

        init(_ parent: NativeEditor) { self.parent = parent }

        func textViewShouldBeginEditing(_ view: UITextView) -> Bool {
            !parent.model.listVisible && parent.model.thread == parent.thread
        }

        func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
            (scrollView as? DocumentView)?.cancelCaretReveal()
        }

        func textViewDidBeginEditing(_ view: UITextView) {
            if !parent.focused { parent.focused = true }
        }

        func textViewDidEndEditing(_ view: UITextView) {
            if parent.session.composing { textViewDidChange(view) }
            if parent.focused { parent.focused = false }
        }

        func textViewDidChangeSelection(_ view: UITextView) {
            guard !editing, let view = view as? DocumentView, view.markedTextRange == nil,
                  view.text == layout.text, parent.thread == parent.model.thread, view.isFirstResponder else { return }
            let selection = layout.rawRange(view.selectedRange)
            if parent.session.selection != selection { parent.session.selection = selection }
            if parent.session.composing {
                Task { @MainActor [weak self, weak view] in
                    guard let self, let view, view.markedTextRange == nil, parent.session.composing else { return }
                    textViewDidChange(view)
                }
            }
        }

        func continueList(in view: DocumentView, at range: NSRange) -> Bool {
            guard !parent.session.composing, let (source, value) = layout.continuing(at: layout.rawRange(range).location) else { return false }
            change(view, source: source, value: value, typing: false)
            return true
        }

        func textView(_ view: UITextView, shouldChangeTextIn range: NSRange, replacementText string: String) -> Bool {
            guard !editing, parent.model.thread == parent.thread, let view = view as? DocumentView else { return false }
            guard view.markedTextRange == nil && !parent.session.composing else { expected = nil; return true }
            if string == "\n", range.length == 0, continueList(in: view, at: range) { return false }
            expected = (range, string)
            return true
        }

        func textViewDidChange(_ view: UITextView) {
            guard !editing, let view = view as? DocumentView, parent.thread == parent.model.thread else { return }
            if view.markedTextRange != nil { parent.session.composing = true; expected = nil; return }
            parent.session.composing = false
            let latest = view.text ?? ""
            defer { expected = nil }
            if let (range, value) = expected, let span = Range(range, in: layout.text),
               layout.text.replacingCharacters(in: span, with: value) == latest {
                replace(in: view, visible: range, with: value, typing: value.count <= 1)
            } else if layout.text != latest {
                let previous = layout.text
                var before = previous.startIndex, after = latest.startIndex
                while before < previous.endIndex && after < latest.endIndex && previous[before] == latest[after] {
                    before = previous.index(after: before)
                    after = latest.index(after: after)
                }
                var oldEnd = previous.endIndex, newEnd = latest.endIndex
                while oldEnd > before && newEnd > after && previous[previous.index(before: oldEnd)] == latest[latest.index(before: newEnd)] {
                    oldEnd = previous.index(before: oldEnd)
                    newEnd = latest.index(before: newEnd)
                }
                replace(in: view, visible: NSRange(before..<oldEnd, in: previous), with: String(latest[after..<newEnd]), typing: false)
            }
        }

        func replace(in view: DocumentView, visible: NSRange, with value: String, typing: Bool) {
            change(view, source: layout.rawRange(visible, editing: true), value: value, typing: typing)
        }

        private func change(_ view: DocumentView, source: NSRange, value: String, typing: Bool) {
            var draft = parent.model.draft
            let target = draft.text == layout.source ? source : NSRange(location: draft.text.utf16.count, length: 0)
            guard let next = draft.replace(target, with: value.replacingOccurrences(of: "\u{fffc}", with: "")) else {
                render(view, draft: draft, force: true)
                return
            }
            parent.session.change(draft, in: parent.model, to: next, typing: typing && source.length <= 1)
            render(view, draft: draft, selection: next)
            if value.utf16.count > 160, let manager = view.textLayoutManager, let document = manager.textContentManager?.documentRange {
                manager.ensureLayout(for: document)
            }
            view.invalidateIntrinsicContentSize()
            view.revealCaret()
        }

        func render(_ view: DocumentView, draft: Draft? = nil, selection: NSRange? = nil, force: Bool = false) {
            guard !editing, view.markedTextRange == nil else { return }
            let draft = draft ?? parent.draft
            let target = selection ?? parent.selection ?? NSRange(location: draft.text.utf16.count, length: 0)
            guard force || lastSelection != target || layout.source != draft.text || rendered != draft.nodes else { return }
            editing = true
            defer { editing = false }
            if force { chips.removeAll() }
            let active = target.length == 0 && target.location < draft.text.utf16.count ? target.location : nil
            let styleChanged = force || lastSelection == nil || rendered != draft.nodes
            let sourceChanged = layout.source != draft.text
            if sourceChanged || styleChanged || reveal != active {
                let prior = layout
                layout = DraftLayout(draft, revealing: active)
                reveal = active
                rendered = draft.nodes
                if styleChanged || view.text != layout.text || (sourceChanged && (!layout.runs.isEmpty || !prior.runs.isEmpty)) {
                    let body = UIFont.preferredFont(forTextStyle: .body)
                    let base: [NSAttributedString.Key: Any] = [.font: body, .foregroundColor: UIColor(Palette.ink)]
                    let result = NSMutableAttributedString(string: layout.text, attributes: base)
                    for run in layout.runs {
                        let range = layout.displayed(run.content)
                        guard range.length > 0 && NSMaxRange(range) <= result.length else { continue }
                        result.addAttributes(attributes(for: run.style, body: body, view: view), range: range)
                        switch run.style {
                        case .quote, .list:
                            let paragraph = NSMutableParagraphStyle()
                            paragraph.headIndent = 18
                            paragraph.paragraphSpacing = 2
                            result.addAttribute(.paragraphStyle, value: paragraph, range: layout.displayed(run.source))
                        default: break
                        }
                    }
                    view.textStorage.setAttributedString(result)
                    view.typingAttributes = base
                    view.invalidateIntrinsicContentSize()
                }
                view.accessibilityValue = draft.nodes?.isEmpty == false ? draft.text : nil
            }
            let display = layout.displayed(target)
            if view.selectedRange != display { UIView.performWithoutAnimation { view.selectedRange = display } }
            if lastSelection == nil || sourceChanged {
                view.revealCaret()
            }
            lastSelection = target
        }

        private func attributes(for style: DraftLayout.Style, body: UIFont, view: DocumentView) -> [NSAttributedString.Key: Any] {
            let ink = UIColor(Palette.accentText)
            switch style {
            case .heading(let depth): return [.font: UIFont.systemFont(ofSize: body.pointSize + max(1, 9 - CGFloat(depth * 2)), weight: .semibold)]
            case .bold: return [.font: UIFont.boldSystemFont(ofSize: body.pointSize)]
            case .italic: return [.font: UIFont.italicSystemFont(ofSize: body.pointSize)]
            case .code, .codeBlock:
                return [.font: UIFont.monospacedSystemFont(ofSize: body.pointSize * 0.91, weight: .regular),
                        .backgroundColor: UIColor(Palette.inset)]
            case .fence: return [.font: UIFont.preferredFont(forTextStyle: .caption1), .foregroundColor: UIColor.secondaryLabel]
            case .quote: return [.foregroundColor: UIColor(Palette.inkSecondary)]
            case .strike: return [.strikethroughStyle: NSUnderlineStyle.single.rawValue]
            case .link: return [.foregroundColor: ink, .underlineStyle: NSUnderlineStyle.single.rawValue]
            case .list: return [:]
            case .mode: return [.foregroundColor: ink, .font: UIFont.systemFont(ofSize: body.pointSize, weight: .medium)]
            case .mention(let node):
                let image = chip(node, font: body, view: view)
                let token = NSTextAttachment()
                token.image = image
                token.accessibilityLabel = "@" + node.name
                token.bounds = CGRect(origin: CGPoint(x: 0, y: round((body.capHeight - image.size.height) / 2)), size: image.size)
                return [.attachment: token]
            }
        }

        private func chip(_ node: MentionNode, font: UIFont, view: DocumentView) -> UIImage {
            let width = min(178, max(106, view.bounds.width - 14))
            let key = node.id + node.name + String(Int(width))
            if let previous = chips[key] { return previous }
            let glyph = parent.members.first(where: { $0.id == node.id })?.glyph ?? .placeholder
            let size = max(17, font.pointSize + 1)
            let content = HStack(spacing: 4) {
                Avatar(glyph: glyph, size: size, animates: false)
                Text(verbatim: node.name).font(.system(size: size * 0.86, weight: .medium))
                    .lineLimit(1).truncationMode(.tail).foregroundStyle(Palette.accentText)
            }
            .padding(.leading, 5).padding(.trailing, 8).frame(height: ceil(size + 6))
            .frame(maxWidth: width, alignment: .leading).fixedSize(horizontal: true, vertical: true)
            .background(Palette.accent.opacity(0.13), in: Capsule())
            .environment(\.colorScheme, parent.scheme)
            let renderer = ImageRenderer(content: content)
            renderer.scale = max(2, view.traitCollection.displayScale)
            let output = renderer.uiImage ?? UIImage()
            if chips.count > 60 { chips.removeAll() }
            chips[key] = output
            return output
        }
    }
}
#endif
