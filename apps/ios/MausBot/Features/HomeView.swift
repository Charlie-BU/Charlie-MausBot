import SwiftUI

struct HomeView: View {
    @Environment(Workspace.self) private var model
    @Environment(Navigation.self) private var navigation
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.scenePhase) private var phase
    @State private var pendingDeletion: String?
    @State private var moving: Peer?
    @State private var newSection = ""
    @State private var now = Date.now
    @State private var scrolled = false
    @State private var landing = true
    @State private var launched = false
    @Namespace private var footerSpace
    let visible: Bool
    let compact: Bool

    @Environment(\.launchInFlight) private var launchInFlight
    private var arriving: Bool { !launchInFlight && landing && visible && phase == .active && !reduced }

    var body: some View {
        let list = Sidebar(model.peers)
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 4) {
                if let chief = list.hero { withMenu(hero(chief), for: chief) }
                if list.hero == nil && list.bots.isEmpty && list.rooms.isEmpty {
                    if model.online {
                        BlankSlate(symbol: "bubble.left.and.bubble.right", title: "还没有 Bot",
                                   hint: model.admin || model.companion ? "点右上角的加号新建 Bot。" : "在电脑上新建一个 Bot，或下拉刷新。")
                    } else {
                        Avatar(glyph: .maus, size: 72, state: .idle, animates: visible)
                            .frame(maxWidth: .infinity).padding(.top, 44)
                    }
                }
                ForEach(list.bots) { peer in
                    withMenu(botRow(peer), for: peer)
                }
                if !list.rooms.isEmpty {
                    HomeLabel("群组聊天")
                    ForEach(list.rooms) { peer in botRow(peer) }
                }
            }
            .padding(.horizontal, 8).padding(.bottom, 12)
            .padding(.top, list.hero == nil ? 6 : 0)
            .animation(visible && !reduced ? MausMotion.panel : nil, value: list.bots.map(\.id))
        }
        .onScrollGeometryChange(for: Bool.self) { geo in
            geo.contentOffset.y + geo.contentInsets.top > 36
        } action: { _, value in scrolled = value }
        .floatingBar(.bottom) { footer }
        .floatingBar(.top) { toolbar(heading: scrolled || list.hero == nil) }
        .scrollIndicators(.hidden)
        .refreshable {
            do { try await model.refresh(); model.refreshExtras() }
            catch { model.report(error) }
        }
        .background(Palette.app.ignoresSafeArea())
        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged)) { _ in now = .now }
        .onChange(of: phase) { if phase == .active { now = .now } }
        .alert("移至新部门", isPresented: Binding(get: { moving != nil }, set: { if !$0 { moving = nil } }), presenting: moving) { peer in
            TextField("部门名称", text: $newSection)
            Button("取消", role: .cancel) {}
            Button("移动") { apply(.move(newSection.trimmed), peer) }
                .disabled(newSection.trimmed.isEmpty || newSection.trimmed.utf16.count > 60)
        }
    }

    private func toolbar(heading: Bool) -> some View {
        HStack(spacing: 8) {
            if heading {
                Text("对话").font(.title3.bold())
                    .lineLimit(1).padding(.leading, 18).accessibilityAddTraits(.isHeader)
                    .transition(reduced ? .identity : .unfold)
            }
            Spacer(minLength: 0)
            IconMenu(symbol: "plus", label: "新建") {
                if !model.online {
                    Text(model.status == .connecting ? "正在连接…" : "连接恢复后即可新建")
                } else if !model.admin && !model.companion && model.peers.isEmpty {
                    Text("当前没有可用的新建操作")
                } else {
                    if model.admin || model.companion {
                        Button("新建 Bot", systemImage: "plus.circle") {
                            guard model.online, model.admin || model.companion else { return }
                            navigation.panel = .newBot
                        }
                    }
                    if !model.peers.isEmpty {
                        Button("新建群聊", systemImage: "person.2.badge.plus") {
                            guard model.online, !model.peers.isEmpty else { return }
                            navigation.panel = .newRoom
                        }
                    }
                }
            }.plate(interactive: true)
        }
        .padding(.horizontal, 12).padding(.vertical, 8)
        .animation(reduced ? nil : MausMotion.menu, value: heading)
    }

    private func hero(_ peer: Peer) -> some View {
        let unsent = model.unsentStatus(in: peer.primaryThread)
        return Button {
            model.open(peer)
        } label: {
            VStack(spacing: 4) {
                Identity(peer: peer, size: compact ? 76 : 88, state: .status(of: peer), peers: model.peers, animated: visible)
                    .overlay(alignment: .bottomTrailing) {
                        Image(systemName: "crown").font(.system(size: 12, weight: .medium))
                            .foregroundStyle(Palette.accentText).padding(6).background(Palette.raised, in: Circle())
                            .overlay(Circle().stroke(Palette.app, lineWidth: 2))
                    }
                    .anchorPreference(key: LaunchTarget.self, value: .bounds) { launchInFlight && visible ? $0 : nil }
                    .opacity(launchInFlight && !reduced ? 0 : 1)
                    .offset(y: arriving ? 54 : 0)
                    .rotationEffect(.degrees(arriving ? -12 : 0))
                    .scaleEffect(arriving ? 1.09 : 1)
                VStack(spacing: 4) {
                    HStack(spacing: 5) {
                        Text(peer.name).font(.headline).lineLimit(1)
                        if peer.showsUnread { UnreadDot() }
                    }
                    Text(peer.waiting ? "等你确认" : unsent ?? (peer.active ? "正在处理" : "总协调机器人"))
                        .workingShimmer(visible && peer.active && !peer.waiting && unsent == nil)
                        .font(.footnote).foregroundStyle(Palette.inkSecondary)
                    if let date = peer.previewMessageAt?.date {
                        Text(verbatim: MessageStamp.string(date, now: now))
                            .font(.caption).monospacedDigit().foregroundStyle(Palette.inkSecondary)
                    }
                }
                .opacity(arriving ? 0 : 1)
                .animation(reduced ? nil : .easeOut(duration: 0.17).delay(0.34), value: landing)
            }
            .frame(maxWidth: .infinity)
            .padding(.top, compact ? 10 : 26).padding(.bottom, compact ? 8 : 16)
            .contentShape(Rectangle())
        }
        .accessibilityIdentifier("chief")
        .accessibilityValue(peer.showsUnread ? "未读" : "")
        .onAppear {
            guard !launched else { return }
            launched = true
            withAnimation(reduced ? nil : .timingCurve(0.35, 0.05, 0.2, 1, duration: 0.30).delay(0.1)) { landing = false }
        }
    }

    private func botRow(_ peer: Peer) -> some View {
        let unread = peer.showsUnread || peer.waiting
        let draft = model.local.drafts[peer.primaryThread]
        let subtitle = peer.preview(draft: draft)
        return Button { model.open(peer) } label: {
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
                            Text(verbatim: MessageStamp.string(time, now: now)).font(.caption).monospacedDigit()
                                .foregroundStyle(Palette.inkSecondary).lineLimit(1).fixedSize(horizontal: true, vertical: false)
                        }
                    }
                    HStack(spacing: 8) {
                        Text(verbatim: subtitle).font(peer.isGroup ? .footnote : .subheadline)
                            .workingShimmer(visible && peer.active && !peer.waiting && draft?.ready != true)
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
            .padding(.horizontal, 8)
            .frame(minHeight: peer.isGroup ? 58 : 73).contentShape(Rectangle())
        }.accessibilityIdentifier("peer-" + peer.id)
            .accessibilityValue(unread ? "未读" : "")
    }

    private func withMenu(_ trigger: some View, for peer: Peer) -> some View {
        trigger.contextMenu { actions(peer) }
            .confirmAction("删除「\(peer.name)」及其对话？", isPresented: $pendingDeletion.presenting(peer.id),
                           message: "这项操作无法撤销。", confirm: "删除", destructive: true) { apply(.delete, peer) }
    }

    private func apply(_ action: BotAction, _ peer: Peer) {
        Task { await model.apply(action, to: peer) }
    }

    @ViewBuilder private func actions(_ peer: Peer) -> some View {
        let pinned = peer.pinned == true
        let chief = peer.chiefOfStaff == true
        let canManage = model.admin && model.online && !model.updating.contains("bot-" + peer.id)
        Button(pinned ? "取消置顶" : "置顶", systemImage: pinned ? "pin.slash" : "pin") {
            apply(.pin(!pinned), peer)
        }.disabled(!canManage)
        Button(chief ? "取消总协调机器人" : "设为总协调机器人", systemImage: chief ? "crown.fill" : "crown") {
            apply(.coordinate(!chief), peer)
        }.disabled(!canManage || !model.canCoordinate(peer))
        Menu("移至部门", systemImage: "folder") {
            let names = model.sections + Set(model.peers.compactMap(\.section)).subtracting(model.sections).sorted()
            ForEach(names, id: \.self) { name in
                Button { apply(.move(name), peer) } label: {
                    if name == peer.section { Label(name, systemImage: "checkmark") } else { Text(name) }
                }.disabled(peer.section == name)
            }
            if peer.section != nil { Button("移出部门", systemImage: "folder.badge.minus") { apply(.move(nil), peer) } }
            Button("新建部门", systemImage: "folder.badge.plus") { newSection = ""; moving = peer }
        }.disabled(!canManage)
        let unread = peer.showsUnread
        Button(unread ? "标记为已读" : "标记为未读", systemImage: unread ? "envelope.open" : "envelope.badge") {
            apply(.unread(!unread), peer)
        }
        .disabled(!model.online || model.companion)
        Button("删除", systemImage: "trash", role: .destructive) { pendingDeletion = peer.id }
            .disabled(!canManage || peer.defaultBot != nil)
    }

    private var footer: some View {
        let unread = model.inbox?.rows.contains(where: { $0.unread == true }) == true ||
            model.peers.contains { $0.waiting || (model.companion && $0.showsUnread) }
        let accountOrigin = SheetOrigin(space: footerSpace, id: "account")
        let inboxOrigin = SheetOrigin(space: footerSpace, id: "inbox")
        let connectionsOrigin = SheetOrigin(space: footerSpace, id: "connections")
        let searchOrigin = SheetOrigin(space: footerSpace, id: "search")
        return HStack(spacing: 8) {
            IconButton("person.crop.circle", "设备与连接", size: 21) { navigation.open(.account, from: accountOrigin) }
                .plate(interactive: true).zoomSource(accountOrigin).accessibilityIdentifier("account")
            IconButton(unread ? "tray.badge" : "tray", "收件箱", size: 19) { navigation.open(.inbox(nil), from: inboxOrigin) }
                .symbolRenderingMode(.palette)
                .foregroundStyle(unread ? Palette.accent : Palette.ink, Palette.ink)
                .accessibilityValue(unread ? "未读" : "")
                .accessibilityIdentifier("inbox")
                .plate(interactive: true).zoomSource(inboxOrigin)
            IconButton("puzzlepiece.extension", "应用与连接", size: 19) { navigation.open(.connections, from: connectionsOrigin) }
                .plate(interactive: true).zoomSource(connectionsOrigin).accessibilityIdentifier("connections")
            Button { navigation.open(.search(nil), from: searchOrigin) } label: {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                    Text("搜索").lineLimit(1)
                    Spacer(minLength: 0)
                }
                .font(.body)
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .foregroundStyle(Palette.inkSecondary)
                .frame(minHeight: 44).padding(.horizontal, 15).contentShape(Capsule())
            }.plate(interactive: true).zoomSource(searchOrigin)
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
