import SwiftUI

extension TextSelection {
    var singleRange: Range<String.Index>? {
        guard case let .selection(range) = indices else { return nil }
        return range
    }
}

struct MentionStrip: View {
    let matches: [Peer]
    let pick: (Peer) -> Void
    @Environment(\.accessibilityReduceMotion) private var reduced

    var body: some View {
        if !matches.isEmpty {
            ScrollView(.horizontal) {
                HStack(spacing: 6) {
                    ForEach(matches) { member in
                        Button { pick(member) } label: {
                            HStack(spacing: 6) {
                                Avatar(glyph: member.glyph, size: 26, animates: false)
                                Text(member.name).font(.maus(14, .medium))
                            }.frame(minHeight: 44).padding(.horizontal, 12)
                                .contentShape(Capsule())
                        }
                        .plate(interactive: true)
                        .accessibilityIdentifier("mention-" + member.id)
                        .transition(reduced ? .identity : .appear(from: .bottom))
                    }
                }
                .glassGroup()
                .animation(reduced ? nil : MausMotion.menu, value: matches.map(\.id))
            }.scrollIndicators(.hidden).scrollClipDisabled().fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct DraftFade: Animatable, ViewModifier {
    nonisolated var animatableData: Double
    let isSource: Bool

    init(visible: Bool, isSource: Bool) {
        self.animatableData = visible ? 1 : 0
        self.isSource = isSource
    }

    func body(content: Content) -> some View {
        // Source and rendered Markdown rarely share line breaks. Hand off at
        // the midpoint so two incompatible layouts don't print over each other.
        let visible = isSource ? animatableData >= 0.5 : animatableData > 0.5
        let focus = min(1, max(0, animatableData * 2 - 1))
        content.blur(radius: (1 - focus) * 1.6)
            .opacity(visible ? 0.55 + 0.45 * focus : 0)
    }
}

struct DraftEditor: View {
    let thread: String
    let peer: Peer
    let members: [Peer]
    @Binding var text: String
    @Binding var selection: TextSelection?
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Namespace private var formatSpace
    @State var previewing = false
    @FocusState private var focused: Bool
    @State private var atLimit = false

    private var current: DraftSelection {
        DraftSelection(text, selection: selection?.singleRange)
    }

    private var draft: Draft { model.local.drafts[thread] ?? Draft() }

    private func textTransition(isSource: Bool) -> AnyTransition {
        reduced ? .identity : .modifier(active: DraftFade(visible: false, isSource: isSource),
                                        identity: DraftFade(visible: true, isSource: isSource))
    }

    private var textMotion: Animation? { reduced ? nil : .easeInOut(duration: 0.19) }

    private var details: String {
        var parts = [previewing ? "Markdown 预览" : draft.editID != nil ? "编辑消息" : draft.replyID != nil ? "回复消息" : "消息草稿"]
        if !draft.files.isEmpty { parts.append("\(draft.files.count) 个附件") }
        return parts.joined(separator: " · ")
    }

    private var subtitle: some View {
        let compact = previewing ? "预览" : draft.editID != nil ? "编辑" : draft.replyID != nil ? "回复" : "草稿"
        return ViewThatFits(in: .horizontal) {
            Text(details).fixedSize()
            HStack(spacing: 5) {
                Text(compact)
                if !draft.files.isEmpty {
                    Image(systemName: "paperclip")
                    Text("\(draft.files.count)")
                }
            }.fixedSize()
            Text(draft.files.isEmpty ? compact : "\(draft.files.count) 个附件")
        }
        .font(.maus(12)).foregroundStyle(Palette.inkSecondary).lineLimit(1)
        .accessibilityElement(children: .ignore).accessibilityLabel(details)
    }

    private func pick(_ peer: Peer) {
        guard thread == model.thread, let query = current.mention else { return }
        var updated = draft
        guard let caret = updated.pick(peer, for: query) else { atLimit = true; return }
        model.setDraft(updated, in: thread)
        selection = TextSelection(insertionPoint: caret)
        focused = true
    }

    private func apply(_ style: DraftSelection.Style) {
        let change = current.applying(style)
        text = change.text
        selection = change.range.isEmpty ? TextSelection(insertionPoint: change.range.lowerBound) : TextSelection(range: change.range)
        focused = true
    }

    private func tool(_ style: DraftSelection.Style, _ symbol: String, _ label: String) -> some View {
        IconButton(symbol, label) { apply(style) }.accessibilityIdentifier("format-" + style.rawValue)
    }

    private var previewButton: some View {
        Button {
            previewing.toggle()
            focused = !previewing
        } label: {
            Label(previewing ? "继续编辑" : "预览", systemImage: previewing ? "pencil" : "eye")
                .font(.maus(14, .medium)).lineLimit(1).fixedSize()
                .padding(.horizontal, 12).frame(minWidth: 44, minHeight: 44)
                .foregroundStyle(Palette.accentText).contentShape(Capsule())
        }.accessibilityIdentifier("toggle-preview")
    }

    private func toolbar(compact: Bool) -> some View {
        HStack(spacing: 0) {
            if !members.isEmpty { tool(.mention, "at", "提及 Bot") }
            tool(.bold, "bold", "粗体")
            if !compact { tool(.heading, "textformat.size", "标题") }
            tool(.bullets, "list.bullet", "项目符号列表")
            if !compact { tool(.quote, "text.quote", "引用段落") }
            tool(.code, "chevron.left.forwardslash.chevron.right", "代码")
            if compact {
                IconMenu(symbol: "ellipsis", label: "更多格式") {
                    Button("标题", systemImage: "textformat.size") { apply(.heading) }
                    Button("引用段落", systemImage: "text.quote") { apply(.quote) }
                }
            }
            Spacer(minLength: 0)
            if compact { previewButton.labelStyle(.iconOnly) }
            else { previewButton }
        }.padding(.horizontal, 3)
    }

    @ViewBuilder private var bar: some View {
        if previewing {
            previewButton.padding(.horizontal, 5).plate(interactive: true, morph: formatSpace)
                .frame(maxWidth: .infinity, alignment: .trailing)
                .transition(reduced ? .identity : .appear(from: .trailing))
        } else {
            ViewThatFits(in: .horizontal) {
                toolbar(compact: false)
                toolbar(compact: true)
            }
            .plate(morph: formatSpace)
            .transition(reduced ? .identity : .appear(from: .trailing))
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Identity(peer: peer, size: 38, state: .idle, peers: model.peers, animated: false)
                VStack(alignment: .leading, spacing: 1) {
                    Text(peer.name).font(.maus(16, .semibold)).lineLimit(1).accessibilityAddTraits(.isHeader)
                    ZStack(alignment: .leading) {
                        subtitle.id(previewing).transition(textTransition(isSource: !previewing))
                    }.animation(textMotion, value: previewing)
                }
                Spacer(minLength: 0)
                Button("完成") { dismiss() }.fixedSize()
                    .font(.maus(15, .semibold)).foregroundStyle(Palette.accentText)
                    .frame(minWidth: 44, minHeight: 44).accessibilityIdentifier("collapse-editor")
            }.padding(.leading, 19).padding(.trailing, 13).padding(.top, 16).padding(.bottom, 9)
            Palette.hairline.frame(height: 0.5)
            ZStack(alignment: .topLeading) {
                TextEditor(text: $text, selection: $selection)
                    .font(.maus(16)).lineSpacing(6).scrollContentBackground(.hidden)
                    .focused($focused).scrollDismissesKeyboard(.interactively)
                    .autocorrectionDisabled()
                    #if os(iOS)
                    .textInputAutocapitalization(.never)
                    #endif
                    .padding(.horizontal, 14).padding(.top, 9)
                    .accessibilityLabel("消息正文").accessibilityIdentifier("draft-editor")
                    .accessibilityHidden(previewing).allowsHitTesting(!previewing)
                    .modifier(DraftFade(visible: !previewing, isSource: true))
                if text.isEmpty {
                    Text("给 \(peer.name) 发消息").font(.maus(16)).foregroundStyle(Palette.inkSecondary)
                        .padding(.top, 17).padding(.horizontal, 19).allowsHitTesting(false).accessibilityHidden(true)
                }
                if previewing {
                    ScrollView {
                        MarkdownView(text: text).equatable().frame(maxWidth: .infinity, alignment: .leading).padding(19)
                    }.accessibilityIdentifier("draft-preview")
                        .transition(textTransition(isSource: false))
                }
            }
            .animation(textMotion, value: previewing)
            if !previewing, let query = current.mention {
                MentionStrip(matches: query.matches(members), pick: pick).padding(.horizontal, 12)
                    .transition(reduced ? .identity : .lift)
            }
            bar.glassGroup().padding(.horizontal, 12).padding(.top, 7).padding(.bottom, 9)
        }
        .animation(reduced ? nil : MausMotion.menu, value: previewing)
        .animation(reduced ? nil : MausMotion.menu, value: current.mention != nil)
        .sheetSurface()
        .onAppear { focused = !previewing }
        .onChange(of: model.thread) { if model.thread != thread { dismiss() } }
        .alert("每条消息最多提及 20 个 Bot。", isPresented: $atLimit) { Button("知道了") {} }
    }
}
