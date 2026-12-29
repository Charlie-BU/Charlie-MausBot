import SwiftUI

struct PanelFilter: View {
    let title: String
    @Binding var value: String
    var focus = false
    var loading = false
    @FocusState private var typing: Bool
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.dynamicTypeSize) private var typeSize
    var body: some View {
        HStack(spacing: 6) {
            ZStack {
                Image(systemName: "magnifyingglass").dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    .foregroundStyle(Palette.inkSecondary)
                    .opacity(loading ? 0 : 1)
                if loading {
                    ProgressView().controlSize(.small).tint(Palette.inkSecondary)
                }
            }
            .frame(minWidth: 20, minHeight: 20)
            .accessibilityHidden(true)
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
        .animation(reduced ? nil : MausMotion.press, value: loading)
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
    @State private var completedScope: SearchScope?
    @State private var failure: String?

    let remember: (String) -> Void

    init(thread: String?, query: String = "", remember: @escaping (String) -> Void = { _ in }) {
        self.remember = remember
        self.thread = thread
        _query = State(initialValue: query)
    }

    private var scope: SearchScope { SearchScope(query: query.trimmed, thread: thread, online: model.hasLiveServer) }

    private var searching: Bool { scope.isLoading(fetching: fetching, completed: completedScope) }

    private var matches: [Peer] {
        guard thread == nil else { return [] }
        return model.peers.filter { $0.canResume && (query.trimmed.isEmpty || $0.name.localizedCaseInsensitiveContains(query.trimmed)) }
    }

    var body: some View {
        let drafts = scope.drafts(in: model.peers, local: model.local, sending: model.sending)
        let loading = searching
        let visibleHits = loading ? [] : hits
        VStack(spacing: 10) {
            SheetTitle(thread == nil ? "搜索" : "查找消息")
            PanelFilter(title: thread == nil ? "搜索 Bot、草稿和消息" : "搜索当前对话", value: $query, focus: true, loading: loading)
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
                    if let failure { Text(failure).font(.subheadline).foregroundStyle(Palette.danger).padding() }
                    if loading {
                        if drafts.isEmpty && matches.isEmpty {
                            VStack(spacing: 10) {
                                ProgressView()
                                Text(thread == nil ? "正在搜索…" : "正在查找消息…")
                                    .font(.footnote)
                                    .foregroundStyle(Palette.inkSecondary)
                            }
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: .infinity)
                            .padding(.horizontal, 24)
                            .padding(.top, 52)
                            .accessibilityElement(children: .combine)
                            .accessibilityIdentifier("search-loading")
                        } else {
                            HomeLabel("消息")
                            HStack(spacing: 8) {
                                ProgressView().controlSize(.small)
                                Text("正在搜索消息…")
                                    .font(.footnote)
                                    .foregroundStyle(Palette.inkSecondary)
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .accessibilityElement(children: .combine)
                            .accessibilityIdentifier("search-loading")
                        }
                    }
                    ForEach(SearchScope.group(visibleHits)) { day in
                        HomeLabel(day.title)
                        ForEach(day.hits) { hit in
                            Button {
                                if hit.onActivePath == false, hit.botId != nil { earlier = hit }
                                else if model.jump(owner: hit.groupId ?? hit.botId, thread: hit.threadId, message: hit.messageId) { dismiss() }
                            } label: {
                                PanelRow(peer: model.peers.first { $0.id == (hit.groupId ?? hit.botId) },
                                         symbol: "bubble.left", title: hit.name,
                                         detail: hit.snippet.previewLine, highlight: scope.query) {
                                    if let time = hit.at { Text(time.date, style: .time).font(.caption.monospacedDigit()).foregroundStyle(Palette.inkSecondary) }
                                    if hit.onActivePath == false { Text("旧版本").font(.caption).foregroundStyle(Palette.inkTertiary) }
                                }
                            }.accessibilityIdentifier("hit-" + hit.messageId)
                                .disabled(hit.onActivePath == false && hit.botId == nil)
                        }
                    }
                    if !loading && failure == nil && visibleHits.isEmpty && matches.isEmpty && drafts.isEmpty && !scope.query.isEmpty {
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
        .onChange(of: query) { _, value in remember(value) }
        .task(id: scope) {
            let request = scope
            let term = request.query
            hits = []
            failure = nil
            completedScope = nil
            fetching = !term.isEmpty && request.online
            guard !term.isEmpty else {
                completedScope = request
                return
            }
            guard request.online else {
                hits = model.localHits(for: request)
                completedScope = request
                return
            }
            do {
                try await Task.sleep(for: .milliseconds(240))
                let primary = Set(model.peers.filter(\.canResume).map(\.primaryThread))
                let result = try await request.fetch(model.server, primary: primary)
                try Task.checkCancellation()
                let allowed = thread.map { Set([$0]) } ?? Set(model.peers.filter(\.canResume).map(\.primaryThread))
                hits = result.filter { allowed.contains($0.threadId) }
            } catch {
                if !Task.isCancelled { failure = error.localizedDescription }
            }
            if !Task.isCancelled {
                fetching = false
                completedScope = request
            }
        }
    }
}
