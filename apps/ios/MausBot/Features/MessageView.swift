import SwiftUI

private struct ReactionBadge: View {
    let items: [Message.Reaction]
    let react: (String) -> Void
    @Environment(\.accessibilityReduceMotion) private var reduced

    var body: some View {
        let groups = Dictionary(grouping: items, by: \.emoji)
        let symbols = groups.keys.sorted()
        Group {
            if let emoji = symbols.first, symbols.count == 1 {
                Button { react(emoji) } label: { face([emoji]) }
                    .accessibilityLabel("\(emoji)，\(items.count) 个回应")
                    .accessibilityAddTraits(items.contains { $0.by == "user" } ? .isSelected : [])
            } else {
                Menu {
                    ForEach(symbols, id: \.self) { emoji in
                        Button { react(emoji) } label: {
                            let title = "\(emoji)  \(groups[emoji]?.count ?? 0)"
                            if groups[emoji]?.contains(where: { $0.by == "user" }) == true {
                                Label(title, systemImage: "checkmark")
                            } else { Text(title) }
                        }
                    }
                } label: { face(symbols) }
                .menuIndicator(.hidden)
                .accessibilityLabel("\(items.count) 个回应，查看表情")
            }
        }
        .buttonStyle(TouchStyle())
    }

    private func face(_ symbols: [String]) -> some View {
        HStack(spacing: 3) {
            Text(symbols.prefix(2).joined()).font(.system(size: 14))
                .contentTransition(reduced ? .identity : .opacity)
            if items.count > 1 {
                Text(items.count > 99 ? "99+" : String(items.count)).font(.caption).dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    .monospacedDigit().foregroundStyle(Palette.inkSecondary)
                    .contentTransition(reduced ? .identity : .numericText())
            }
        }
        .padding(.horizontal, 5).frame(minWidth: 28, minHeight: 26)
        .background(Palette.composer, in: Capsule())
        .overlay(Capsule().strokeBorder(Palette.hairline.opacity(0.48), lineWidth: 1))
        .shadow(color: .black.opacity(0.05), radius: 2, y: 1)
        .padding(8).frame(minWidth: 44, minHeight: 44)
        .fixedSize().contentShape(Capsule())
    }
}

struct MessageSlice: Equatable {
    let blocks: Range<Int>
    let index: Int
    let count: Int
    var first: Bool { index == 0 }
    var last: Bool { index + 1 == count }
}

struct MessageView: View {
    let message: Message
    let peer: Peer
    let expanded: Bool
    var compactRequest = false
    var highlighted = false
    var slice: MessageSlice? = nil
    @Binding var showSource: Bool
    let action: () -> Void
    @Environment(Workspace.self) private var model
    @Environment(Navigation.self) private var navigation
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var delayed = false
    @State private var arrived = false
    private var isFirstSlice: Bool { slice?.first ?? true }
    private var isLastSlice: Bool { slice?.last ?? true }
    private var selectedPassage: (text: String, initial: NSRange)? {
        guard let selected = navigation.selectedPassage, selected.id == message.id else { return nil }
        return (selected.text, selected.initial)
    }
    private var passage: String? { selectedPassage?.text }
    @State private var parsed = MessageContent.Cache()
    @State private var selection: NSRange?
    private var mine: Bool { message.isMine }
    private var streamBegan: Double? { !mine && message.id.hasPrefix("stream-") ? message.at : nil }
    private var author: Peer? { model.peers.first { $0.id == message.from?.botId } }
    private var pending: Outgoing? { model.pending.first { $0.id == message.sendId } }

    var body: some View {
        let content = parsed.content(for: message)
        VStack(alignment: mine ? .trailing : .leading, spacing: 5) {
            if isFirstSlice, let from = message.from, !mine && (peer.isGroup || from.botId != peer.id) {
                HStack(spacing: 6) {
                    if let author { Avatar(glyph: author.glyph, size: 23, animates: false) }
                    Text(from.name).font(.footnote).foregroundStyle(Palette.inkSecondary)
                }.padding(.horizontal, 4)
            }
            if isFirstSlice, let origin = message.origin(hidden: model.oneShots, lastUserAt: message.automation?.needsYou == true ?
                                          model.displayed.latestUserAt : nil) {
                if let line = message.automation, origin.symbol == "clock" {
                    Button {
                        navigation.panel = .routine(ChatRoutine(line, owner: author?.id ?? peer.id, text: message.text), peer)
                    } label: {
                        originLabel(origin, linked: true).frame(minHeight: 44).contentShape(Rectangle())
                    }.buttonStyle(TouchStyle()).accessibilityIdentifier("routine-badge-" + message.id)
                } else {
                    originLabel(origin, linked: false)
                }
            }
            if mine && !content.files.isEmpty { attachments(content) }
            ForEach(Array(content.citations.enumerated()), id: \.offset) { _, citation in
                CitationCard(citation: citation)
            }
            Group {
                if message.kind == "call" || message.call != nil {
                    Button { navigation.panel = .callHistory(message, model.thread) } label: {
                        HStack(spacing: 9) {
                            Image(systemName: "waveform").foregroundStyle(Palette.accentText)
                            if let call = message.call {
                                Text(call.title?.nonempty ?? ("与 " + peer.name + " 通话")).lineLimit(2)
                                Text(WorkTime.clock(call.seconds)).monospacedDigit().foregroundStyle(Palette.inkSecondary)
                            } else { Text(message.text?.nonempty ?? "通话记录") }
                            Image(systemName: "chevron.forward").font(.caption).foregroundStyle(Palette.inkSecondary)
                        }
                        .font(.subheadline.weight(.medium)).multilineTextAlignment(.leading).padding(.horizontal, 14).frame(minHeight: 50)
                        .background(Palette.panel, in: RoundedRectangle(cornerRadius: 18))
                    }.accessibilityIdentifier("call-" + message.id)
                } else if let receipt = message.routineRun {
                    routineCard(ChatRoutine(receipt, owner: author?.id ?? peer.id))
                } else if let run = message.goalRun {
                    goalCard(run)
                } else if let failure = message.failure {
                    Label {
                        Text(verbatim: failure).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                    } icon: {
                        Image(systemName: "exclamationmark.circle")
                    }.font(.subheadline).foregroundStyle(Palette.danger).padding(.horizontal, 8)
                } else if let link = message.chatLink {
                    Button {
                        navigation.endComposerEditing()
                        Task { await model.follow(link) }
                    } label: {
                        HStack(spacing: 8) {
                            Image(systemName: "bubble.left.and.bubble.right")
                            Text(verbatim: link.title).lineLimit(2).multilineTextAlignment(.leading)
                            Image(systemName: "chevron.forward").font(.caption.weight(.semibold))
                                .foregroundStyle(Palette.inkSecondary)
                        }
                        .font(.subheadline.weight(.medium))
                        .padding(.horizontal, 12).frame(minHeight: 44)
                        .background(Palette.panel, in: RoundedRectangle(cornerRadius: 16))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(TouchStyle())
                    .accessibilityLabel("打开对话 " + link.title)
                    .accessibilityIdentifier("thread-link-" + message.id)
                } else if message.kind == "activity" {
                    WorkStep(message: message, thread: model.thread)
                } else if message.kind == "compaction" {
                    ContextNotice(message: message)
                } else if message.helperIntro == true {
                    introduction
                } else if let card = message.card {
                    cardView(card)
                        .animation(reduced ? nil : MausMotion.menu, value: compactRequest)
                } else if let text = content.text.nonempty ?? (content.files.isEmpty && content.citations.isEmpty ? fallback : nil) {
                    bubble(showSource ? content.text : text, files: content.files)
                } else if let reply = message.replyToId {
                    quotation(reply, onTint: false)
                }
            }
            .overlay(alignment: .bottomTrailing) {
                if isLastSlice && message.kind != "compaction" && (content.files.isEmpty || content.text.nonempty != nil) { reactions }
            }
            if isLastSlice && !mine && !content.files.isEmpty { attachments(content) }
            if isLastSlice && message.requestCancelled == true {
                Text("已停止").font(.caption).foregroundStyle(Palette.inkSecondary)
            }
            if let item = pending { sendStatus(item) }
        }
        .overlay {
            if highlighted {
                if slice != nil {
                    UnevenRoundedRectangle(topLeadingRadius: isFirstSlice ? 8 : 0,
                                           bottomLeadingRadius: isLastSlice ? 17 : 0,
                                           bottomTrailingRadius: isLastSlice ? 17 : 0,
                                           topTrailingRadius: isFirstSlice ? 17 : 0)
                        .fill(Palette.accent.opacity(0.13))
                        .allowsHitTesting(false)
                } else {
                    RoundedRectangle(cornerRadius: 18)
                        .strokeBorder(mine ? Color.white.opacity(0.62) : Palette.accent.opacity(0.58), lineWidth: 1)
                        .background(RoundedRectangle(cornerRadius: 18).fill(Palette.accent.opacity(0.13)))
                        .padding(-2).allowsHitTesting(false)
                }
            }
        }
        .anchorPreference(key: BubbleActionKey.self, value: .bounds) { bounds in
            expanded ? BubbleActionKey.Menu(anchor: bounds, trailing: mine, content: AnyView(actions(content))) : nil
        }
        .onChange(of: model.focus?.id, initial: true) {
            guard isFirstSlice, let citation = navigation.cited, citation.source.messageId == message.id,
                  model.focus?.source == message.id else { return }
            navigation.cited = nil
            let value = content.text.selectableBody
            if let selected = citation.range(in: value) {
                selection = selected
                navigation.selectedPassage = (message.id, value, selected)
            }
            else { navigation.banner = "已定位原消息，引用的文字可能已修改。" }
        }
        .onChange(of: passage == nil) { if passage == nil { selection = nil } }
        .onDisappear { if slice == nil && passage != nil { selection = nil; navigation.selectedPassage = nil } }
        .animation(reduced ? nil : MausMotion.fade, value: passage != nil)
        .animation(reduced ? nil : MausMotion.message, value: showSource)
        .animation(reduced ? nil : MausMotion.message, value: message.reactions)
        .padding(mine ? .leading : .trailing, mine ? 32 : 0)
        .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
    }

    private var fallback: String {
        switch message.kind {
        case "signin": "请在电脑上完成登录"
        case "secret": "请在电脑上提供所需凭据"
        case "connector": "请在电脑上连接应用"
        case "routine.run": "例行任务"
        default: "在电脑上查看这条消息"
        }
    }

    private func attachments(_ content: MessageContent) -> some View {
        let showBadge = content.text.nonempty == nil && message.reactions?.isEmpty == false
        return AttachmentStrip(files: content.files, thread: model.thread, message: message.id, mine: mine,
                               badge: showBadge ? reactions : nil)
            .simultaneousGesture(LongPressGesture(minimumDuration: 0.45).onEnded { _ in action() })
            .accessibilityAction(named: "消息操作", action)
    }

    @ViewBuilder private var reactions: some View {
        if let items = message.reactions, !items.isEmpty {
            ReactionBadge(items: items) { emoji in
                Task { await model.react(to: message, emoji: emoji) }
            }
            .disabled(!model.online || model.updating.contains("react-" + message.id))
            .accessibilityIdentifier("reactions-" + message.id)
            .offset(x: 14, y: 15)
            .transition(reduced ? .identity : .scale(scale: 0.64, anchor: .center).combined(with: .opacity))
        }
    }

    private var badgeClearance: CGFloat {
        message.reactions?.isEmpty == false ? 8 : 0
    }

    private var bubbleMinimum: CGFloat? {
        (message.reactions?.count ?? 0) > 1 ? 76 : nil
    }

    private func quotation(_ reply: String, onTint: Bool) -> some View {
        let source = model.displayed.messages.last { $0.id == reply } ?? model.history.messages.last { $0.id == reply }
        return Button { model.reload(message: reply) } label: {
            HStack(spacing: 6) {
                Image(systemName: "arrowshape.turn.up.left")
                if let source {
                    Text(source.isMine ? "你" : source.from?.name ?? peer.name).font(.caption).lineLimit(1)
                    Text(verbatim: source.replyExcerpt).lineLimit(1)
                } else {
                    Text("查看原消息")
                }
            }.font(.caption).foregroundStyle(onTint ? Color.white : Palette.inkSecondary)
                .padding(.horizontal, 9).padding(.vertical, 6)
                .background(onTint ? Color.black.opacity(0.17) : Palette.inset, in: RoundedRectangle(cornerRadius: 11))
        }.accessibilityHint("跳转到原消息")
    }

    @ViewBuilder private func formatted(_ text: String, files: [Attachment]) -> some View {
        if let selected = selectedPassage {
            #if os(iOS)
            let current = selection ?? selected.initial
            let binding = Binding(get: { selection ?? selected.initial }, set: { selection = $0 })
            VStack(alignment: .leading, spacing: 4) {
                SelectablePassage(text: selected.text, mine: mine, selection: binding, perform: cite)
                    .accessibilityIdentifier("selected-passage")
                    .id(selected.text)
                Divider()
                HStack(spacing: 4) {
                    Button("引用") { cite(current, false) }.textButton().disabled(current.length == 0)
                    Button("添加评论") { cite(current, true) }.textButton().disabled(current.length == 0)
                    Spacer(minLength: 8)
                    Button("完成") { navigation.selectedPassage = nil }.textButton()
                }
                .font(.subheadline.weight(.medium)).foregroundStyle(mine ? .white : Palette.accentText)
                .accessibilityElement(children: .contain).accessibilityIdentifier("selection-actions")
            }
            .transition(reduced ? .identity : .opacity)
            #else
            Text(verbatim: selected.text).textSelection(.enabled)
            #endif
        } else if showSource {
            Text(verbatim: text).font(.system(.subheadline, design: .monospaced)).textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("source-" + message.id)
        } else {
            MarkdownView(text: text, context: MessageFiles(thread: model.thread, message: message.id, files: files, ownUpload: mine),
                         onTint: mine, streamBegan: streamBegan, range: slice?.blocks)
                .equatable()
                .accessibilityIdentifier((mine ? "user-" : "reply-") + message.id)
        }
    }

    @ViewBuilder private func bubble(_ text: String, files: [Attachment]) -> some View {
        if mine {
            VStack(alignment: .leading, spacing: 7) {
                if message.channelMode == "goal" {
                    Label("目标", systemImage: "flag.fill").font(.caption).foregroundStyle(.white.opacity(0.88))
                }
                if let reply = message.replyToId { quotation(reply, onTint: true) }
                formatted(text, files: files).foregroundStyle(.white)
                    .onTapGesture { if passage == nil { action() } }
            }
            .padding(.horizontal, 16).padding(.vertical, 13)
            .padding(.bottom, badgeClearance)
            .frame(minWidth: bubbleMinimum, alignment: .leading)
            .background { OutgoingSurface(colors: peer.outgoingColors).allowsHitTesting(false) }
            .contentShape(.rect)
            .simultaneousGesture(LongPressGesture(minimumDuration: 0.45).onEnded { _ in select(text) }, isEnabled: passage == nil)
            .accessibilityAction(named: "消息操作", action)
        } else {
            VStack(alignment: .leading, spacing: 7) {
                if isFirstSlice, let reply = message.replyToId { quotation(reply, onTint: false) }
                formatted(text, files: files).onTapGesture { if passage == nil { action() } }
            }
            .padding(.horizontal, 16)
            .padding(.top, isFirstSlice ? 12 : 0)
            .padding(.bottom, isLastSlice ? 12 + badgeClearance : 8)
            .frame(minWidth: slice == nil ? bubbleMinimum : nil, maxWidth: slice == nil ? nil : .infinity, alignment: .leading)
            .background { replySurface }
            .simultaneousGesture(LongPressGesture(minimumDuration: 0.45).onEnded { _ in select(text) }, isEnabled: passage == nil)
            .accessibilityAction(named: "消息操作", action)
        }
    }

    private var replySurface: some View {
        let appearing = slice == nil && !reduced && !arrived && streamBegan.map { Double.nowMS - $0 < 180 } == true
        let topLeading: CGFloat = isFirstSlice ? 8 : 0
        let topTrailing: CGFloat = isFirstSlice ? 17 : 0
        let bottom: CGFloat = isLastSlice ? 17 : 0
        return UnevenRoundedRectangle(topLeadingRadius: topLeading, bottomLeadingRadius: bottom,
                                      bottomTrailingRadius: bottom, topTrailingRadius: topTrailing)
            .fill(Palette.panel)
            .opacity(appearing ? 0 : 1)
            .scaleEffect(appearing ? 0.96 : 1, anchor: .topLeading)
            .onAppear {
                if appearing { withAnimation(MausMotion.message) { arrived = true } }
            }
    }

    private func goalCard(_ run: GoalRun) -> some View {
        let current = model.history.messages.contains { $0.id == message.id && $0.goalRun?.running == true }
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Image(systemName: run.running ? "flag.fill" : (run.status == "completed" ? "checkmark.circle.fill" : "flag"))
                Text(run.label).font(.subheadline)
                Spacer()
                Text(run.progress).font(.footnote).monospacedDigit()
            }.foregroundStyle(run.running ? Palette.accentText : Palette.inkSecondary)
            Text(verbatim: run.goal).font(.headline).lineLimit(4)
            if let detail = run.detail?.nonempty {
                Text(verbatim: detail).lineLimit(4).foregroundStyle(Palette.inkSecondary)
            }
            HStack(spacing: 5) {
                Text(run.coordinatorName).lineLimit(1)
                Spacer()
                if current && run.running && !model.browsing {
                    Button("停止目标") {
                        Task {
                            guard model.history.messages.contains(where: { $0.goalRun?.runId == run.runId && $0.goalRun?.running == true }) else { return }
                            await model.stop()
                        }
                    }
                    .foregroundStyle(Palette.accentText).textButton()
                    .disabled(!model.online || model.updating.contains("stop-" + model.thread))
                    .accessibilityIdentifier("stop-goal")
                }
            }.foregroundStyle(Palette.inkSecondary)
        }
        .font(.footnote).padding(14).background(Palette.panel, in: RoundedRectangle(cornerRadius: 18))
    }

    private var introduction: some View {
        let answered = message.card?.dismissed == true || message.card?.answered != nil ||
            model.displayed.messages.contains { $0.isMine && $0.at >= message.at }
        return VStack(alignment: .leading, spacing: 9) {
            VStack(alignment: .leading, spacing: 6) {
                Text("你好，我是 \(peer.name)，这里一切事务的助手。").font(.callout)
                Text("我可以帮你设置新的机器人、应用和例行任务，也能告诉你各个机器人在忙什么。")
                if peer.chiefOfStaff == true {
                    Text("作为你的总协调机器人，我还会关注你的一天，并给你发一份简短摘要。")
                }
                if !answered { Text("试试下面这些，或者直接说你需要什么。").foregroundStyle(Palette.inkSecondary) }
            }
            .font(.body).fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 16).padding(.vertical, 12)
            .background(Palette.card, in: RoundedRectangle(cornerRadius: 16))
            .frame(maxWidth: 312, alignment: .leading)
            if !answered {
                ForEach(["我的机器人在忙什么？", "给我做一个早间例行任务", "怎么连接我的邮箱？"], id: \.self) { option in
                    Button(option) {
                        guard !model.draft.ready else { model.notice = "请先处理输入框里的草稿。"; return }
                        model.draft.text = option
                        navigation.focusedComposer = model.thread
                    }
                    .font(.subheadline).padding(.horizontal, 13).frame(minHeight: 44)
                    .overlay(Capsule().strokeBorder(Palette.hairline.opacity(0.6)))
                }
            }
        }
    }

    private func originLabel(_ origin: MessageOrigin, linked: Bool) -> some View {
        HStack(spacing: 6) {
            Image(systemName: origin.symbol)
            Text(verbatim: origin.name).lineLimit(1)
            Text(verbatim: MessageStamp.string(origin.at.date)).monospacedDigit().foregroundStyle(Palette.inkSecondary)
            if let status = origin.status { Text(status).foregroundStyle(origin.failed ? Palette.danger : Palette.warning) }
            if linked { Image(systemName: "chevron.forward").font(.caption2) }
        }.font(.caption.weight(.medium)).foregroundStyle(Palette.accentText).padding(.horizontal, 12)
    }

    private func routineCard(_ link: ChatRoutine) -> some View {
        Button { navigation.panel = .routine(link, peer) } label: {
            VStack(alignment: .leading, spacing: 7) {
                HStack {
                    Label("定时任务", systemImage: "clock").foregroundStyle(Palette.accentText)
                    Spacer(minLength: 8)
                    if let status = link.status { Text(status).foregroundStyle(Palette.inkSecondary) }
                    Image(systemName: "chevron.forward").foregroundStyle(Palette.inkSecondary)
                }.font(.footnote.weight(.medium))
                Text(verbatim: link.name).font(.headline).lineLimit(3)
                if let schedule = link.schedule {
                    Text(verbatim: schedule).font(.subheadline).foregroundStyle(Palette.inkSecondary)
                }
            }
            .multilineTextAlignment(.leading).padding(14)
            .background(Palette.card, in: RoundedRectangle(cornerRadius: 17)).contentShape(Rectangle())
        }.buttonStyle(TouchStyle()).accessibilityIdentifier("routine-card-" + message.id)
    }

    @ViewBuilder private func cardView(_ card: Card) -> some View {
        if !card.isOpen, let link = ChatRoutine(card) {
            routineCard(link)
        } else if compactRequest {
            Button { navigation.panel = .approval(message) } label: {
                VStack(alignment: .leading, spacing: 5) {
                    Text(verbatim: card.title).font(.body).lineLimit(1)
                    HStack(spacing: 4) {
                        Text(card.permission ? "查看权限请求" : "查看并回复")
                        Image(systemName: "chevron.right").font(.caption2)
                    }
                    .font(.subheadline).foregroundStyle(Palette.accentText)
                }
                .padding(.horizontal, 14).padding(.vertical, 10)
                .background(Palette.card, in: RoundedRectangle(cornerRadius: 17))
                .contentShape(Rectangle())
            }
            .buttonStyle(TouchStyle())
        } else {
            fullCard(card)
        }
    }

    private func fullCard(_ card: Card) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            MarkdownView(text: card.title)
            if let detail = card.subtitle?.nonempty, detail != card.title {
                MarkdownView(text: detail, style: .subheadline).foregroundStyle(Palette.inkSecondary).lineLimit(5)
            }
            if card.isOpen {
                Button(card.permission ? "查看权限请求" : "查看并回复") { navigation.panel = .approval(message) }
                    .buttonStyle(InkButton())
            } else if let answer = card.answeredText ?? card.answered {
                Label(answer, systemImage: "checkmark.circle").font(.footnote).foregroundStyle(Palette.inkSecondary)
            } else if card.expired == true || card.stopped == true {
                Text(card.expired == true ? "已过期" : "已停止").font(.footnote).foregroundStyle(Palette.inkSecondary)
            }
        }
        .padding(14).background(Palette.card, in: RoundedRectangle(cornerRadius: 17))
    }

    @ViewBuilder private func sendStatus(_ item: Outgoing) -> some View {
        if model.sending.contains(item.id) {
            Group {
                if delayed { Text("发送中…").font(.caption).foregroundStyle(Palette.inkSecondary) }
                else { Color.clear.frame(width: 1, height: 0) }
            }.task(id: item.id) {
                delayed = false
                try? await Task.sleep(for: .seconds(2))
                if !Task.isCancelled { delayed = true }
            }
        } else {
            let status = Text("未确认送达").foregroundStyle(Palette.danger)
            let recovery = HStack(spacing: 12) {
                Button { model.deliver(item) } label: {
                    Text("重试").frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }.disabled(!model.online)
                Button { model.recover(item); navigation.focusedComposer = model.thread } label: {
                    Text("放回草稿").frame(minHeight: 44).contentShape(Rectangle())
                }
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) { status; recovery }.fixedSize(horizontal: true, vertical: false)
                VStack(alignment: .trailing, spacing: 0) { status; recovery }
            }.font(.footnote)
        }
    }

    private func select(_ text: String) {
        guard !message.id.hasPrefix("local-"), streamBegan == nil else { return }
        if expanded { action() }
        let value = showSource ? text : text.selectableBody
        guard !value.isEmpty else { return }
        navigation.endComposerEditing()
        let range = NSRange(value.startIndex..., in: value)
        selection = range
        navigation.selectedPassage = (message.id, value, range)
    }

    private func cite(_ selected: NSRange, _ commenting: Bool) {
        guard let passage, let item = Citation(peer: peer, thread: model.thread, message: message.id, text: passage, selected: selected) else {
            model.notice = "请选择 1 至 12,000 个字符。"
            return
        }
        navigation.selectedPassage = nil
        if commenting {
            navigation.panel = .comment(item)
        } else {
            model.addCitation(item)
            navigation.focusedComposer = model.thread
        }
    }

    private var sourceIcon: String { showSource ? "eye" : "chevron.left.forwardslash.chevron.right" }
    private var sourceTitle: String { showSource ? "查看排版" : "查看原文" }

    private func toggleSource() {
        showSource.toggle()
        action()
    }

    private func actions(_ content: MessageContent) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                ForEach(["👍", "👎", "❤️", "😂", "🎉", "👀"], id: \.self) { emoji in
                    Button {
                        action()
                        Task { await model.react(to: message, emoji: emoji) }
                    } label: {
                        Text(emoji).font(.system(size: 21)).frame(maxWidth: 44, minHeight: 44)
                    }.accessibilityIdentifier("react-" + message.id + "-" + emoji)
                }
            }
            HStack(spacing: 0) {
                IconButton("arrowshape.turn.up.left", "引用回复") {
                    model.reply(to: message)
                    navigation.focusedComposer = model.thread
                    action()
                }
                if content.text.nonempty != nil {
                    IconButton("doc.on.doc", "复制") {
                        copyText(content.text)
                        navigation.banner = "已复制"
                        action()
                    }
                }
                if !mine, let text = content.text.nonempty {
                    let speaking = navigation.reader.message == message.id
                    IconButton(speaking ? "stop.fill" : "speaker.wave.2", speaking ? "停止朗读" : "朗读这条") {
                        action()
                        if speaking { navigation.reader.stop() }
                        else { navigation.reader.read(text, message: message.id) }
                    }
                    .accessibilityIdentifier("read-" + message.id)
                }
                if mine && !peer.isGroup && message.channelMode != "goal" {
                    IconButton("pencil", "编辑并重新发送") { model.edit(message); navigation.focusedComposer = model.thread; action() }
                }
                if model.canPinMessages && message.kind == "text" {
                    let pinned = model.pinnedMessages.contains(message.id)
                    let thread = model.thread
                    IconButton(pinned ? "pin.slash" : "pin", pinned ? "取消置顶" : "置顶消息") {
                        action()
                        Task { await model.setPin(message.id, pinned: !pinned, in: thread) }
                    }
                    .accessibilityIdentifier("message-pin-" + message.id)
                    .disabled(!model.online || model.updating.contains("pin-" + message.id))
                }
                if content.text.nonempty != nil {
                    ShareLink(item: content.text) {
                        Image(systemName: "square.and.arrow.up").frame(width: 44, height: 44)
                    }.accessibilityLabel("分享文本")
                }
                if !mine && content.text.nonempty != nil {
                    IconButton(sourceIcon, sourceTitle, action: toggleSource)
                        .accessibilityIdentifier("toggle-source-" + message.id)
                }
            }
            if let text = content.text.nonempty {
                Button { select(text) } label: {
                    Label("选取文字", systemImage: "text.cursor")
                        .font(.subheadline).frame(maxWidth: .infinity, minHeight: 44)
                }.accessibilityIdentifier("select-" + message.id)
            }
            if mine {
                HStack(spacing: 0) {
                    if content.text.nonempty != nil {
                        Button(action: toggleSource) {
                            Label(sourceTitle, systemImage: sourceIcon)
                                .frame(maxWidth: .infinity, minHeight: 44)
                        }.accessibilityIdentifier("toggle-source-" + message.id)
                    }
                    if !peer.isGroup {
                        Button {
                            action()
                            navigation.panel = .versions(Branch(peer: peer, thread: model.thread, current: message, target: message.id))
                        } label: {
                            Label("消息版本", systemImage: "clock.arrow.circlepath")
                                .frame(maxWidth: .infinity, minHeight: 44)
                        }
                    }
                }.font(.footnote).foregroundStyle(Palette.inkSecondary)
            }
        }
        .frame(maxWidth: 264).padding(.horizontal, 5).plate(19)
        .accessibilityElement(children: .contain).accessibilityIdentifier("bubble-actions")
        .transition(reduced ? .identity : .appear(from: mine ? .topTrailing : .topLeading))
    }
}

private struct ContextNotice: View {
    let message: Message
    @Environment(Navigation.self) private var navigation
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var expanded = false

    var body: some View {
        if message.compaction?.fresh == true {
            HStack(spacing: 12) {
                LinearGradient(colors: [.clear, Palette.hairline], startPoint: .leading, endPoint: .trailing).frame(height: 0.5)
                Text("已重新开始").font(.caption.weight(.medium)).fixedSize().foregroundStyle(Palette.inkSecondary)
                LinearGradient(colors: [Palette.hairline, .clear], startPoint: .leading, endPoint: .trailing).frame(height: 0.5)
            }
            .padding(.vertical, 6)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("context-notice-" + message.id)
        } else if let compaction = message.compaction, let summary = compaction.displaySummary {
            let excerpt = compaction.isExcerpt
            let title = excerpt ? "较早的上下文已缩减为近期摘录" : "较早的上下文摘要"
            let hint = excerpt
                ? "没有可用的书面摘要，因此智能体会根据这些摘录和最近的消息继续。较早的细节可能不在其上下文中。完整对话仍会保留。"
                : "完整对话仍然保留。智能体在继续时会使用这份摘要和最近的消息。"
            VStack(alignment: .leading, spacing: 0) {
                Button {
                    navigation.workDisclosureChanged()
                    withAnimation(reduced ? nil : MausMotion.menu) { expanded.toggle() }
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "rectangle.compress.vertical")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Palette.inkSecondary)
                            .accessibilityHidden(true)
                        Text(title)
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Palette.ink)
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 8)
                        Image(systemName: "chevron.right")
                            .font(.caption2.bold())
                            .foregroundStyle(Palette.inkSecondary)
                            .rotationEffect(.degrees(expanded ? 90 : 0))
                            .accessibilityHidden(true)
                    }
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .accessibilityIdentifier("context-notice-" + message.id)
                .accessibilityValue(expanded ? "已展开" : "已收起")
                if expanded {
                    VStack(alignment: .leading, spacing: 8) {
                        Divider().overlay(Palette.hairline)
                        Text(hint)
                            .font(.footnote)
                            .foregroundStyle(Palette.inkSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                        if !summary.isEmpty {
                            Text(verbatim: summary)
                                .font(.footnote)
                                .foregroundStyle(Palette.ink)
                                .fixedSize(horizontal: false, vertical: true)
                                .textSelection(.enabled)
                        }
                    }
                    .padding(.top, 4)
                    .padding(.bottom, 10)
                    .transition(reduced ? .identity : .opacity)
                }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 15)
            .padding(.vertical, 4)
            .background(Palette.panel, in: RoundedRectangle(cornerRadius: 19, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 19, style: .continuous).strokeBorder(Palette.hairline, lineWidth: 0.5))
        } else {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    Image(systemName: "rectangle.compress.vertical")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Palette.inkSecondary)
                        .accessibilityHidden(true)
                    Text("对话已整理成摘要")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Palette.ink)
                }
                Text("AI 已将较早的消息整理成摘要以腾出空间。完整对话仍会保留，但智能体可能无法准确记住较早的细节。")
                    .font(.footnote)
                    .foregroundStyle(Palette.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .toolCard()
            .overlay(RoundedRectangle(cornerRadius: 19, style: .continuous).strokeBorder(Palette.hairline, lineWidth: 0.5))
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("context-notice-" + message.id)
        }
    }
}
