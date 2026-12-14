import SwiftUI

struct HomeView: View {
    @Environment(Workspace.self) private var model
    @Environment(Navigation.self) private var navigation
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.scenePhase) private var phase
    @State private var showUnread = false
    @State private var scrolled = false
    @State private var expanded: Set<String> = []
    @State private var landing = true
    @State private var launched = false
    let visible: Bool
    let compact: Bool

    private var arriving: Bool { landing && visible && phase == .active && !reduced }

    private var chief: Peer? {
        model.peers.first { $0.chiefOfStaff == true && $0.section?.nonempty == nil && $0.sidebarHidden != true }
    }
    private var filtered: [Peer] {
        model.peers.filter { peer in
            peer.sidebarHidden != true && peer.id != chief?.id &&
                (!showUnread || peer.unread == true || peer.waiting || peer.id == model.selectedID)
        }
    }
    private var sections: [String] {
        var seen = Set<String>()
        return filtered.map { $0.section?.nonempty ?? ($0.isGroup ? "群聊" : "Bot") }
            .filter { seen.insert($0).inserted }
    }

    var body: some View {
        VStack(spacing: 0) {
            ConnectionStrip()
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 4) {
                    if let chief { hero(chief) }
                    if model.peers.isEmpty {
                        if model.online {
                            BlankSlate(symbol: "bubble.left.and.bubble.right", title: "还没有 Bot",
                                       hint: model.admin || model.companion ? "点右上角的加号新建 Bot。" : "在电脑上新建一个 Bot，或下拉刷新。")
                        } else if model.status == .connecting {
                            Avatar(glyph: .maus, size: 72, state: .thinking, animates: visible)
                                .frame(maxWidth: .infinity).padding(.top, 44)
                        } else {
                            BlankSlate(symbol: "desktopcomputer", title: "暂时无法连接电脑",
                                       hint: "请确认 MausBot 正在运行，并检查网络连接。")
                        }
                    } else if showUnread && filtered.isEmpty {
                        BlankSlate(symbol: "checkmark.circle", title: "消息都读完了")
                    }
                    if !showUnread && !pinnedOwners.isEmpty {
                        HomeLabel("置顶对话", systemImage: "pin")
                        ForEach(pinnedOwners) { peer in
                            ForEach(peer.threads.filter { $0.pinned == true }) { task in
                                Button { model.open(peer, thread: task.id) } label: {
                                    PanelRow(peer: peer, title: task.label, detail: peer.name, unread: task.unread == true) { EmptyView() }
                                }
                            }
                        }
                    }
                    ForEach(sections, id: \.self) { section in
                        if section != "Bot" { HomeLabel(section == "群聊" ? "群组聊天" : section) }
                        ForEach(filtered.filter { ($0.section?.nonempty ?? ($0.isGroup ? "群聊" : "Bot")) == section }) { peer in
                            VStack(spacing: 0) {
                                botRow(peer)
                                if expanded.contains(peer.id) {
                                    conversations(peer)
                                        .transition(reduced ? .identity : .revealRows)
                                }
                            }
                            .transition(reduced ? .identity : .opacity)
                        }
                    }
                }
                .padding(.horizontal, 8).padding(.bottom, 12)
                .padding(.top, chief == nil ? 6 : 0)
                .animation(reduced ? nil : MausMotion.panel, value: showUnread)
            }
            .onScrollGeometryChange(for: Bool.self) { geo in
                geo.contentOffset.y + geo.contentInsets.top > 36
            } action: { _, value in scrolled = value }
            .floatingBar(.bottom) { footer }
            .floatingBar(.top) { toolbar }
            .scrollIndicators(.hidden)
            .refreshable {
                do { try await model.refresh(); model.refreshExtras() }
                catch { model.report(error) }
            }
        }
        .background(Palette.app.ignoresSafeArea())
    }

    private var toolbar: some View {
        let heading = scrolled || chief == nil
        return HStack(spacing: 8) {
            if heading {
                Text(showUnread ? "未读" : "对话").font(.title3.bold())
                    .lineLimit(1).padding(.leading, 18).accessibilityAddTraits(.isHeader)
                    .transition(reduced ? .identity : .unfold)
            }
            Spacer(minLength: 0)
            if model.selected != nil {
                IconButton("chevron.forward", "回到当前对话", size: 15) { model.listVisible = false }
                    .plate(interactive: true)
            }
            if model.online {
                IconMenu(symbol: "plus", label: "新建与筛选") {
                    Button(showUnread ? "显示全部" : "只看未读", systemImage: showUnread ? "tray.full" : "envelope") {
                        showUnread.toggle()
                    }
                    if model.admin || model.companion {
                        Button("新建 Bot", systemImage: "plus.circle") { navigation.panel = .newBot }
                    }
                    if !model.peers.isEmpty {
                        Button("新建群聊", systemImage: "person.2.badge.plus") { navigation.panel = .newRoom }
                    }
                }.plate(interactive: true)
            }
        }
        .glassGroup()
        .frame(minHeight: 44).padding(.trailing, 12).padding(.top, 10)
        .animation(reduced ? nil : MausMotion.menu, value: heading)
        .animation(reduced ? nil : MausMotion.menu, value: showUnread)
    }

    private var pinnedOwners: [Peer] {
        model.peers.filter { $0.sidebarHidden != true && $0.threads.contains { $0.pinned == true } }
    }

    private func hero(_ peer: Peer) -> some View {
        Button {
            model.open(peer)
        } label: {
            VStack(spacing: 4) {
                Identity(peer: peer, size: compact ? 76 : 88, state: .status(of: peer), peers: model.peers, animated: visible)
                    .overlay(alignment: .bottomTrailing) {
                        Image(systemName: "crown").font(.system(size: 12, weight: .medium))
                            .foregroundStyle(Palette.accentText).padding(6).background(Palette.raised, in: Circle())
                            .overlay(Circle().stroke(Palette.app, lineWidth: 2))
                    }
                    .offset(y: arriving ? 54 : 0)
                    .rotationEffect(.degrees(arriving ? -12 : 0))
                    .scaleEffect(arriving ? 1.09 : 1)
                VStack(spacing: 4) {
                    HStack(spacing: 5) {
                        Text(peer.name).font(.headline).lineLimit(1)
                        if peer.unread == true { UnreadDot() }
                    }
                    Text(peer.waiting ? "等你确认" : model.unsentStatus(in: peer.threadId) ??
                         (peer.active ? "正在处理" : "总协调机器人"))
                        .font(.footnote).foregroundStyle(Palette.inkSecondary)
                }
                .opacity(arriving ? 0 : 1)
                .animation(reduced ? nil : .easeOut(duration: 0.17).delay(0.34), value: landing)
            }
            .frame(maxWidth: .infinity)
            .padding(.top, compact ? 10 : 26).padding(.bottom, compact ? 8 : 16)
            .contentShape(Rectangle())
        }
        .accessibilityIdentifier("chief")
        .accessibilityValue(peer.unread == true ? "未读" : "")
        .contextMenu { actions(peer) }
        .overlay(alignment: .top) {
            IconMenu(symbol: "ellipsis", label: "首席助理操作") { actions(peer) }
                .foregroundStyle(Palette.inkSecondary).offset(x: compact ? 48 : 54, y: compact ? 2 : 18)
        }
        .onAppear {
            guard !launched else { return }
            launched = true
            withAnimation(reduced ? nil : .timingCurve(0.35, 0.05, 0.2, 1, duration: 0.30).delay(0.1)) { landing = false }
        }
    }

    private func botRow(_ peer: Peer) -> some View {
        let hasThreads = !peer.threads.isEmpty
        let unread = peer.unread == true || peer.waiting
        let subtitle = peer.preview(draft: model.local.drafts[peer.threadId])
        return HStack(spacing: 0) {
            Button { model.open(peer) } label: {
                HStack(spacing: 12) {
                    Identity(peer: peer, size: peer.isGroup ? 34 : 50, state: .status(of: peer), peers: model.peers,
                             animated: visible && (peer.active || peer.waiting))
                        .frame(width: peer.isGroup ? 34 : 44)
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            Text(peer.name).font(peer.isGroup ? .callout : .body).lineLimit(1)
                            if peer.pinned == true { Image(systemName: "pin.fill").font(.caption2) }
                            if unread { UnreadDot() }
                            Spacer(minLength: 0)
                            if let time = peer.previewMessageAt?.date {
                                Text(time, format: stamp(for: time)).font(.caption).monospacedDigit()
                                    .foregroundStyle(Palette.inkSecondary).lineLimit(1).layoutPriority(-1)
                            }
                        }
                        HStack(spacing: 8) {
                            Text(verbatim: subtitle).font(peer.isGroup ? .footnote : .subheadline)
                                .foregroundStyle(peer.waiting ? Palette.warning : Palette.inkSecondary)
                                .lineLimit(typeSize.isAccessibilitySize ? 3 : 1)
                                .multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            if let choice = peer.modelSelection {
                                EngineMark(selection: choice, size: 14).accessibilityLabel(choice.model)
                            }
                        }
                    }
                }
                .padding(.leading, 8).padding(.trailing, hasThreads ? 0 : 8)
                .frame(minHeight: peer.isGroup ? 58 : 73).contentShape(Rectangle())
            }.accessibilityIdentifier("peer-" + peer.id)
                .accessibilityValue(unread ? "未读" : "")
            if hasThreads {
                let open = expanded.contains(peer.id)
                IconButton("chevron.down", (open ? "收起" : "展开") + peer.name + "的对话", size: 12) {
                    withAnimation(reduced ? nil : MausMotion.panel) {
                        if !expanded.insert(peer.id).inserted { expanded.remove(peer.id) }
                    }
                }
                .foregroundStyle(Palette.inkSecondary)
                .rotationEffect(.degrees(open ? -180 : 0))
                .accessibilityIdentifier("conversations-" + peer.id)
                .sensoryFeedback(.selection, trigger: open)
            }
        }
        .background(model.selectedID == peer.id ? Palette.raised : .clear, in: RoundedRectangle(cornerRadius: 17))
        .contextMenu { actions(peer) }
    }

    private func stamp(for date: Date) -> Date.FormatStyle {
        Calendar.current.isDateInToday(date) ? .dateTime.hour().minute() : .dateTime.month(.defaultDigits).day()
    }

    private func conversations(_ peer: Peer) -> some View {
        VStack(spacing: 2) {
            ForEach(peer.threads.prefix(5)) { task in conversation(task, peer: peer) }
            if peer.threads.count > 5 {
                Button("全部对话") { navigation.panel = .threads(peer) }
                    .font(.footnote).foregroundStyle(Palette.inkSecondary)
                    .padding(.leading, 62).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            }
        }
    }

    private func conversation(_ thread: Conversation, peer: Peer) -> some View {
        Button { model.open(peer, thread: thread.id) } label: {
            HStack {
                if let status = model.unsentStatus(in: thread.id) {
                    Text(status).font(.caption).foregroundStyle(Palette.accentText)
                }
                Text(thread.label).lineLimit(1).font(.subheadline)
                Spacer()
                if thread.unread == true { UnreadDot() }
            }
            .padding(.leading, 62).padding(.trailing, 17)
            .frame(minHeight: 44).contentShape(Rectangle())
        }.accessibilityIdentifier("thread-" + thread.id)
            .accessibilityValue(thread.unread == true ? "未读" : "")
    }

    @ViewBuilder private func actions(_ peer: Peer) -> some View {
        Button("新对话", systemImage: "square.and.pencil") { Task { await model.newThread(peer) } }
        Button("全部对话", systemImage: "bubble.left.and.bubble.right") { navigation.panel = .threads(peer) }
        if !peer.isGroup {
            Button("Bot 资料", systemImage: "person.crop.circle") { navigation.panel = .profile(peer) }
            Button("跟进", systemImage: "bookmark") { navigation.panel = .followUps(peer) }
        }
    }

    private var footer: some View {
        let unread = model.inbox?.rows.contains(where: { $0.unread == true }) == true ||
            model.peers.contains { $0.waiting || (model.companion && $0.unread == true) }
        return HStack(spacing: 8) {
            IconButton("person.crop.circle", "设备与连接", size: 21) { navigation.panel = .account }
                .plate(interactive: true).accessibilityIdentifier("account")
            IconButton(unread ? "tray.badge" : "tray", "收件箱", size: 19) { navigation.panel = .inbox }
                .symbolRenderingMode(.palette)
                .foregroundStyle(unread ? Palette.accent : Palette.ink, Palette.ink)
                .accessibilityValue(unread ? "未读" : "")
                .accessibilityIdentifier("inbox")
                .plate(interactive: true)
            IconMenu(symbol: "square.grid.2x2", label: "工具") {
                Button("今日", systemImage: "sun.max") { navigation.panel = .today }
                Button("定时任务", systemImage: "clock.arrow.circlepath") { navigation.panel = .routines }
            }.plate(interactive: true)
            Button { navigation.panel = .search(nil) } label: {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                    Text("搜索").lineLimit(1)
                    Spacer(minLength: 0)
                }
                .font(.body)
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .foregroundStyle(Palette.inkSecondary)
                .frame(minHeight: 44).padding(.horizontal, 15).contentShape(Capsule())
            }.plate(interactive: true)
                .accessibilityShowsLargeContentViewer { Label("搜索", systemImage: "magnifyingglass") }
                .accessibilityIdentifier("search")
        }
        .glassGroup()
        .padding(.horizontal, 14).padding(.vertical, 9)
    }
}

struct HomeLabel: View {
    var text: String
    var systemImage: String?
    init(_ text: String, systemImage: String? = nil) { self.text = text; self.systemImage = systemImage }
    var body: some View {
        HStack(spacing: 6) {
            if let systemImage { Image(systemName: systemImage) }
            Text(text).lineLimit(1)
        }
        .font(.footnote).foregroundStyle(Palette.inkSecondary)
        .padding(.top, 12).padding(.bottom, 4).padding(.leading, 12)
        .accessibilityAddTraits(.isHeader)
    }
}

private struct UnreadDot: View {
    var body: some View {
        Circle().fill(Palette.accent).frame(width: 8, height: 8)
            .allowsHitTesting(false).accessibilityHidden(true)
    }
}
