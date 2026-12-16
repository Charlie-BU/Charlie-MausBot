import SwiftUI

struct ComposerDetails<Attachments: View>: View {
    let peer: Peer
    let hasFiles: Bool
    let detailID: String?
    @ViewBuilder var attachments: () -> Attachments
    @Environment(Workspace.self) private var model
    @State private var queuePrompt: QueueAction?

    private var title: String {
        if !hasFiles { return "排队消息" }
        return model.queue.isEmpty ? "附件" : "附件和排队消息"
    }

    var body: some View {
        VStack(spacing: 8) {
            SheetTitle(title)
            if !model.online && !model.queue.isEmpty {
                Label("重新连接后可操作排队消息", systemImage: "wifi.slash")
                    .font(.footnote).foregroundStyle(Palette.inkSecondary)
            } else if let notice = model.notice {
                Text(notice).font(.footnote).padding(.horizontal, 20)
            }
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(spacing: 14) {
                        attachments()
                        if !model.queue.isEmpty {
                            QueuedMessages(peer: peer, queuePrompt: $queuePrompt, highlightedID: detailID)
                        }
                    }.padding(.horizontal, 16).padding(.bottom, 14)
                }
                .onAppear {
                    if let detailID { proxy.scrollTo(detailID, anchor: .top) }
                }
            }
        }
        .sheetSurface().presentationDetents([.medium, .large])
        #if os(macOS)
        .frame(minWidth: 320, idealWidth: 390, minHeight: 310, idealHeight: 548)
        #endif
    }
}

struct QueuedMessages: View {
    let peer: Peer
    @Binding var queuePrompt: QueueAction?
    @State private var preview: AttachmentPreview?
    var highlightedID: String?
    var showDetails: ((QueueEntry) -> Void)?
    @Environment(Workspace.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduced

    static func rows(count: Int, group: Bool) -> Int {
        min(3, count + (count > 1 && !group ? 1 : 0))
    }

    private var batch: Bool { !peer.isGroup && model.queue.count > 1 }
    private var unavailable: Bool { !model.online || model.updating.contains("queue-" + model.thread) }

    var body: some View {
        Group {
            if let showDetails {
                VStack(spacing: 0) {
                    if batch { batchBar.padding(.trailing, 14) }
                    ScrollView {
                        LazyVStack(spacing: 0) {
                            ForEach(model.queue) { item in
                                HStack(spacing: 6) {
                                    Button { showDetails(item) } label: {
                                        HStack(spacing: 8) {
                                            if !batch { Image(systemName: "clock") }
                                            Text(verbatim: item.summary).lineLimit(1).truncationMode(.middle)
                                                .frame(maxWidth: .infinity, alignment: .leading)
                                            Image(systemName: "chevron.right").font(.system(size: 10, weight: .medium))
                                        }.frame(minHeight: 44).contentShape(Rectangle())
                                    }
                                    .accessibilityLabel("查看排队消息，\(item.displayText)")
                                    .accessibilityIdentifier("queue-open-" + item.id)
                                    actions(item)
                                }
                                .transition(reduced ? .identity : .lift)
                            }
                        }
                    }
                }
                .padding(.leading, 14)
                .frame(height: CGFloat(Self.rows(count: model.queue.count, group: peer.isGroup) * 44))
                .font(.footnote).foregroundStyle(Palette.inkSecondary).plate(15)
                .animation(reduced ? nil : MausMotion.menu, value: model.queue.map(\.id))
            } else {
                LazyVStack(spacing: 12) {
                    ForEach(Array(model.queue.enumerated()), id: \.element.id) { index, item in
                        VStack(alignment: .leading, spacing: 10) {
                            Label("第 \(index + 1) 条，共 \(model.queue.count) 条",
                                  systemImage: highlightedID == item.id ? "arrow.right.circle.fill" : "clock")
                                .font(.footnote)
                                .foregroundStyle(highlightedID == item.id ? Palette.accentText : Palette.inkSecondary)
                                .accessibilityAddTraits(highlightedID == item.id ? .isSelected : [])
                            let content = item.content
                            if let text = content.text.nonempty {
                                MarkdownView(text: text).textSelection(.enabled)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }
                            if !content.files.isEmpty {
                                AttachmentStrip<EmptyView>(files: content.files, thread: model.thread, message: "", mine: true,
                                                           badge: nil, present: { preview = $0 })
                            }
                            ForEach(content.citations) { CitationCard(citation: $0) }
                            if let why = item.why?.nonempty {
                                Text(verbatim: why).font(.footnote).foregroundStyle(Palette.inkSecondary)
                            }
                            actions(item).font(.subheadline)
                                .frame(maxWidth: .infinity, alignment: .trailing)
                        }
                        .padding(.horizontal, 16).padding(.top, 16).padding(.bottom, 4)
                        .background(Palette.panel, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                        .overlay {
                            if highlightedID == item.id {
                                RoundedRectangle(cornerRadius: 18, style: .continuous)
                                    .strokeBorder(Palette.accentText.opacity(0.45), lineWidth: 1)
                                    .allowsHitTesting(false)
                            }
                        }
                        .id(item.id)
                    }
                    if batch { batchBar.padding(.horizontal, 16) }
                }
            }
        }
        .attachmentPreview($preview)
        .onChange(of: model.queue) {
            if let queuePrompt, queuePrompt.target(in: model.queue, group: peer.isGroup) == nil {
                self.queuePrompt = nil
            }
        }
        .onChange(of: model.online) { if !model.online { queuePrompt = nil } }
        .onDisappear { queuePrompt = nil }
    }

    private var batchBar: some View {
        HStack(spacing: 8) {
            Label("\(model.queue.count) 条排队消息", systemImage: "clock")
                .font(.footnote).foregroundStyle(Palette.inkSecondary)
            Spacer(minLength: 0)
            steer
        }
    }

    private var steer: some View {
        let action = QueueAction.steer(model.queue)
        return Button { queuePrompt = action } label: {
            Text(batch ? "全部插话" : "插话").font(.subheadline).foregroundStyle(Palette.accentText)
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
        .accessibilityIdentifier("queue-steer")
        .accessibilityHint("将全部排队消息补充到正在进行的任务")
        .disabled(unavailable)
        .confirmAction(action.title, isPresented: $queuePrompt.presenting(action), message: action.explanation,
                       confirm: "确认插话", cancel: "继续排队") { Task { await model.queueAction(action) } }
    }

    private func actions(_ item: QueueEntry) -> some View {
        HStack(spacing: showDetails == nil ? 20 : 0) {
            if !peer.isGroup && !batch { steer }
            let action = QueueAction.cancel(item)
            Button { queuePrompt = action } label: {
                if showDetails == nil {
                    Text("取消排队").foregroundStyle(Palette.danger)
                        .frame(minHeight: 44).contentShape(Rectangle())
                } else {
                    Image(systemName: "xmark").font(.system(size: 13, weight: .medium))
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
            }
            .accessibilityLabel("取消排队")
            .accessibilityIdentifier((showDetails == nil ? "queue-remove-" : "queue-dismiss-") + item.id)
            .accessibilityValue(item.excerpt)
            .disabled(unavailable)
            .confirmAction(action.title, isPresented: $queuePrompt.presenting(action), message: action.explanation,
                           confirm: "取消排队", destructive: true, cancel: "继续排队") { Task { await model.queueAction(action) } }
        }
    }
}

private extension QueueAction {
    var title: String {
        switch self {
        case .cancel: return "取消这条排队消息？"
        case .steer(let entries): return "把 \(entries.count) 条排队消息补充到当前任务？"
        }
    }

    var explanation: String {
        switch self {
        case .cancel(let entry): return entry.excerpt
        case .steer: return "电脑会一并提交此对话的所有排队消息，包括刚刚加入的消息。"
        }
    }
}

private extension QueueEntry {
    var content: MessageContent { MessageContent(Message(id: id, role: "user", kind: "text", text: text, at: 0)) }
    var displayText: String {
        guard text.contains("<attached-") || text.contains(Citation.marker) else { return text.nonempty ?? "附件" }
        let body = content
        return body.text.nonempty ?? body.files.first?.filename ?? body.citations.first?.quote ?? "附件"
    }
    var summary: String { displayText.split(whereSeparator: \.isNewline).joined(separator: " ") }
    var excerpt: String {
        let value = displayText
        return value.count > 90 ? "\(value.prefix(60))…\(value.suffix(30))" : value
    }
}
