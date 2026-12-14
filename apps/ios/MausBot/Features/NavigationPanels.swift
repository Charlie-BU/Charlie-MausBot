import SwiftUI

struct PanelFilter: View {
    let title: String
    @Binding var value: String
    var focus = false
    @FocusState private var typing: Bool
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.dynamicTypeSize) private var typeSize
    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "magnifyingglass").dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .foregroundStyle(Palette.inkSecondary).accessibilityHidden(true)
            TextField(title, text: $value, prompt: typeSize.isAccessibilitySize ? Text("搜索") : nil)
                .textFieldStyle(.plain).focused($typing)
                .accessibilityIdentifier("filter")
                .transaction { $0.animation = nil }
            if !value.isEmpty {
                IconButton("xmark.circle.fill", "清空", size: 15) { value = "" }
                    .transition(reduced ? .identity : .appear(from: .trailing))
            }
        }
        .padding(.leading, 14).padding(.trailing, value.isEmpty ? 14 : 0)
        .frame(minHeight: 46).plate(23)
        .animation(reduced ? nil : MausMotion.message, value: value.isEmpty)
        .padding(.horizontal, 16).onAppear { if focus { typing = true } }
    }
}

struct PanelRow<Trailing: View>: View {
    var peer: Peer?
    var symbol: String?
    var title: String
    var detail: String?
    var unread = false
    var highlight: String = ""
    @ViewBuilder var trailing: () -> Trailing
    @Environment(Workspace.self) private var model
    @Environment(\.dynamicTypeSize) private var typeSize

    private func marked(_ value: String) -> Text {
        guard !highlight.isEmpty,
              let range = value.range(of: highlight, options: [.caseInsensitive, .diacriticInsensitive],
                                      locale: .current) else { return Text(verbatim: value) }
        let match = Text(verbatim: String(value[range])).foregroundStyle(Palette.accentText).bold()
        return Text("\(value[..<range.lowerBound])\(match)\(value[range.upperBound...])")
    }

    var body: some View {
        HStack(spacing: 11) {
            if let peer {
                Identity(peer: peer, size: 38, state: .idle, peers: model.peers, animated: false)
            } else if let symbol {
                Image(systemName: symbol).foregroundStyle(Palette.inkSecondary).frame(width: 27)
            }
            VStack(alignment: .leading, spacing: 4) {
                marked(title).font(unread ? .headline : .body).lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                if let detail = detail?.nonempty {
                    marked(detail).font(.footnote).foregroundStyle(Palette.inkSecondary).lineLimit(3)
                }
            }
            Spacer(minLength: 3)
            if unread { Circle().fill(Palette.accent).frame(width: 8, height: 8) }
            trailing()
        }
        .multilineTextAlignment(.leading).padding(.horizontal, 10).padding(.vertical, 9)
        .frame(minHeight: 54).contentShape(Rectangle())
    }
}

struct SearchView: View {
    var thread: String?
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var hits: [ResultPage.Hit] = []
    @State private var earlier: ResultPage.Hit?
    @State private var fetching = false
    @State private var failure: String?

    init(thread: String?, query: String = "") {
        self.thread = thread
        _query = State(initialValue: query)
    }

    private var scope: SearchScope { SearchScope(query: query.trimmed, thread: thread, online: model.hasLiveServer) }

    private var matches: [Peer] {
        guard thread == nil else { return [] }
        return model.peers.filter { $0.sidebarHidden != true && (query.trimmed.isEmpty || $0.name.localizedCaseInsensitiveContains(query.trimmed)) }
    }

    var body: some View {
        let titles = scope.titles(in: model.peers)
        let drafts = scope.drafts(in: model.peers, local: model.local, sending: model.sending)
        VStack(spacing: 10) {
            SheetTitle(thread == nil ? "搜索" : "查找消息")
            PanelFilter(title: thread == nil ? "搜索 Bot、对话、草稿和消息" : "搜索当前对话", value: $query, focus: true)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 2) {
                    if !scope.online && !scope.query.isEmpty {
                        Label("仅搜索本机已有的列表和消息", systemImage: "iphone")
                            .font(.footnote).foregroundStyle(Palette.inkSecondary).padding(10)
                    }
                    if !drafts.isEmpty { HomeLabel("草稿和未确认发送") }
                    ForEach(drafts) { item in
                        Button {
                            guard model.open(item.peer, thread: item.thread) else { return }
                            if model.browsing { model.showLatest() }
                            dismiss()
                        } label: {
                            PanelRow(peer: item.peer, title: item.title, detail: item.detail, highlight: scope.query) {
                                ViewThatFits(in: .horizontal) {
                                    Text(item.pendingID == nil ? "草稿" : "未确认送达")
                                        .fixedSize(horizontal: true, vertical: false)
                                    Text(item.pendingID == nil ? "草稿" : "未确认")
                                }
                                .font(.caption).frame(maxWidth: 70, alignment: .trailing)
                                .foregroundStyle(item.pendingID == nil ? Palette.accentText : Palette.danger)
                                .accessibilityLabel(item.pendingID == nil ? "草稿" : "未确认送达")
                            }
                        }.accessibilityIdentifier("draft-" + item.id)
                    }
                    if !matches.isEmpty { HomeLabel("Bot 和群聊") }
                    ForEach(matches) { peer in
                        Button { if model.open(peer) { dismiss() } } label: {
                            PanelRow(peer: peer, title: peer.name, detail: peer.description, highlight: scope.query) { EmptyView() }
                        }
                    }
                    if !titles.isEmpty { HomeLabel("对话") }
                    ForEach(titles) { item in
                        Button { if model.open(item.peer, thread: item.task.id) { dismiss() } } label: {
                            PanelRow(peer: item.peer, title: item.task.label, detail: item.peer.name,
                                     unread: item.unread, highlight: scope.query) { EmptyView() }
                        }.accessibilityIdentifier("result-" + item.task.id)
                    }
                    if fetching { ProgressView().padding().frame(maxWidth: .infinity) }
                    if let failure { Text(failure).font(.subheadline).foregroundStyle(Palette.danger).padding() }
                    if !hits.isEmpty { HomeLabel("消息") }
                    ForEach(hits) { hit in
                        Button {
                            if hit.onActivePath == false, hit.botId != nil { earlier = hit }
                            else if model.jump(owner: hit.groupId ?? hit.botId, thread: hit.threadId, message: hit.messageId) { dismiss() }
                        } label: {
                            PanelRow(peer: model.peers.first { $0.id == (hit.groupId ?? hit.botId) },
                                     symbol: "bubble.left", title: [hit.name, hit.task].compactMap { $0 }.joined(separator: " · "),
                                     detail: hit.snippet.previewLine, highlight: scope.query) {
                                if hit.onActivePath == false { Text("旧版本").font(.caption).foregroundStyle(Palette.inkTertiary) }
                            }
                        }.disabled(hit.onActivePath == false && hit.botId == nil)
                    }
                    if !fetching && failure == nil && hits.isEmpty && matches.isEmpty && titles.isEmpty && drafts.isEmpty && !scope.query.isEmpty {
                        BlankSlate(symbol: "magnifyingglass", title: "没有找到相关内容", hint: "试试其他关键词。")
                    }
                }.padding(.horizontal, 10)
            }.scrollDismissesKeyboard(.interactively)
        }
        .sheetSurface()
        .sheet(item: $earlier) { hit in
            if let owner = model.peers.first(where: { $0.id == hit.botId }) {
                VersionsView(branch: Branch(peer: owner, thread: hit.threadId, current: nil, target: hit.messageId),
                             selected: { dismiss() })
                    #if os(macOS)
                    .frame(width: 365, height: 530)
                    #endif
                    .environment(model)
            } else { BlankSlate(symbol: "magnifyingglass", title: "未找到对应的 Bot") }
        }
        .task(id: scope) {
            let request = scope
            let term = request.query
            hits = []
            failure = nil
            fetching = !term.isEmpty && request.online
            guard !term.isEmpty else { return }
            guard request.online else {
                hits = model.localHits(for: request)
                return
            }
            do {
                try await Task.sleep(for: .milliseconds(240))
                var fields = ["q": term, "limit": "60"]
                fields["threadId"] = thread
                let result: ResultPage = try await model.server.get("search", fields)
                try Task.checkCancellation()
                hits = result.hits
            } catch {
                if !Task.isCancelled { failure = error.localizedDescription }
            }
            if !Task.isCancelled { fetching = false }
        }
    }
}

struct ThreadsView: View {
    let peer: Peer
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var archived = false
    @State private var renaming: Conversation?
    @State private var title = ""

    private var owner: Peer { model.peers.first { $0.id == peer.id } ?? peer }
    private var conversations: [Conversation] {
        let source = archived ? (owner.tasks ?? []).filter { $0.archivedAt != nil } : owner.threads
        return source.filter { query.trimmed.isEmpty || $0.label.localizedCaseInsensitiveContains(query.trimmed) }
    }

    var body: some View {
        VStack(spacing: 8) {
            SheetTitle(peer.name)
            PanelFilter(title: "搜索对话", value: $query)
            HStack {
                Button { archived.toggle() } label: {
                    Label(archived ? "返回对话" : "已归档", systemImage: archived ? "arrow.left" : "archivebox")
                }.frame(minHeight: 44)
                Spacer()
                Button {
                    Task {
                        await model.newThread(owner)
                        if model.notice == nil { dismiss() }
                    }
                } label: { Label("新对话", systemImage: "square.and.pencil") }
                    .disabled(!model.online || model.updating.contains("new-" + peer.id))
                    .foregroundStyle(Palette.accentText).frame(minHeight: 44)
            }.padding(.horizontal, 20).font(.subheadline)
            ScrollView {
                LazyVStack(spacing: 1) {
                    ForEach(conversations) { task in
                        HStack(spacing: 0) {
                            Button {
                                if model.open(owner, thread: task.id) { dismiss() }
                            } label: {
                                PanelRow(symbol: task.pinned == true ? "pin.fill" : "bubble.left",
                                         title: task.label, detail: model.unsentStatus(in: task.id) ??
                                            task.updatedAt?.date.formatted(date: .abbreviated, time: .shortened),
                                         unread: task.unread == true) {
                                    if model.thread == task.id { Image(systemName: "checkmark").foregroundStyle(Palette.accentText) }
                                }
                            }
                            Menu {
                                Button("重命名", systemImage: "pencil") { title = task.label; renaming = task }
                                if !archived {
                                    Button(task.pinned == true ? "取消置顶" : "置顶", systemImage: "pin") {
                                        apply(task, ["pinned": task.pinned != true])
                                    }
                                }
                                Button(archived ? "恢复" : "归档", systemImage: "archivebox") {
                                    if archived { apply(task, ["archivedAt": NSNull()]) }
                                    else { apply(task, ["archivedAt": Double.nowMS]) }
                                }.disabled(task.busy == true)
                            } label: {
                                Image(systemName: "ellipsis").frame(width: 44, height: 44).contentShape(Rectangle())
                            }.menuIndicator(.hidden).menuStyle(.borderlessButton)
                                .disabled(!model.online || model.updating.contains(task.id))
                                .accessibilityLabel(task.label + "的更多操作")
                        }
                        .background(model.thread == task.id ? Palette.panel : Color.clear, in: RoundedRectangle(cornerRadius: 15))
                    }
                    if conversations.isEmpty {
                        BlankSlate(symbol: "bubble.left.and.bubble.right", title: archived ? "暂无归档" : "没有匹配的对话")
                    }
                }.padding(.horizontal, 10)
            }
        }.sheetSurface()
        .alert("重命名对话", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } }),
               presenting: renaming) { task in
            TextField("标题", text: $title)
            Button("取消", role: .cancel) {}
            Button("保存") { apply(task, ["title": title.trimmed]) }.disabled(title.trimmed.isEmpty)
        }
    }

    private func apply(_ task: Conversation, _ patch: [String: any Sendable]) {
        Task {
            await model.perform(task.id) {
                try await model.updateThread(owner, task.id, patch)
                if model.thread == task.id && model.currentTask?.archivedAt != nil {
                    model.listVisible = true
                    dismiss()
                }
            }
        }
    }
}

struct AccountView: View {
    let disconnect: () -> Void
    @Environment(Workspace.self) private var model
    @State private var confirm = false

    var body: some View {
        @Bindable var state = model
        return VStack(spacing: 8) {
            SheetTitle("设备与连接")
            ScrollView {
                VStack(spacing: 16) {
                    Avatar(glyph: .maus, size: 65, state: model.online ? .happy : .error)
                    Text(model.server.connection.serverName).font(.title3.bold())
                    Text(model.server.connection.origin.host == "relay-only.invalid" ? "MausBot 中继" : model.server.connection.origin.absoluteString).font(.footnote)
                        .foregroundStyle(Palette.inkSecondary).textSelection(.enabled)
                    Label(model.online ? "已连接" : "正在重连", systemImage: model.online ? "checkmark.circle" : "wifi.exclamationmark")
                        .foregroundStyle(model.online ? Palette.success : Palette.warning).font(.subheadline)
                    Text(model.admin ? "管理员配对" : (model.companion ? "电脑配对" : "普通设备配对"))
                        .font(.footnote).foregroundStyle(Palette.inkSecondary)
                    if model.server.connection.routes != nil {
                        Label("端到端加密", systemImage: "lock.shield").font(.footnote).foregroundStyle(Palette.success)
                    } else if model.server.connection.origin.scheme == "http" {
                        Text("当前为未加密的本地连接，请仅在受信任的网络使用。")
                            .font(.footnote).foregroundStyle(Palette.warning)
                    }
                    VStack(alignment: .leading, spacing: 12) {
                        Text("外观").font(.subheadline)
                        Picker("外观", selection: $state.local.appearance) {
                            Text("跟随系统").tag(Appearance.system)
                            Text("浅色").tag(Appearance.light)
                            Text("深色").tag(Appearance.dark)
                        }.pickerStyle(.segmented).accessibilityIdentifier("appearance")
                        Toggle("启动时继续上次对话", isOn: $state.local.resumeOnLaunch)
                            .font(.subheadline).accessibilityIdentifier("resume-last")
                    }
                    .padding(14).background(Palette.panel, in: RoundedRectangle(cornerRadius: 18))
                    Button("重新连接") { model.reconnect() }.buttonStyle(InkButton())
                    Button("断开配对", role: .destructive) { confirm = true }
                        .foregroundStyle(Palette.danger).frame(minHeight: 44)
                }.multilineTextAlignment(.center).padding(.horizontal, 24)
            }
        }.sheetSurface()
        .confirmationDialog("断开会清除这台设备上的草稿、未发送消息和本地缓存。", isPresented: $confirm, titleVisibility: .visible) {
            Button("断开配对", role: .destructive, action: disconnect)
            Button("取消", role: .cancel) {}
        }
    }
}
