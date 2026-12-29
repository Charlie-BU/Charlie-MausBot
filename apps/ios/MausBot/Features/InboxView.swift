import SwiftUI

private struct InboxTarget: View {
    let alert: MessageAlert
    var entry: Inbox.Row?
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        if let peer = model.peers.first(where: { $0.ownsThread(alert.threadId) }) {
            HomeLabel("来自通知", systemImage: "bell.badge")
            Button {
                let message = alert.messageId ?? entry?.origin?.messageId
                guard model.open(peer, thread: alert.threadId, message: message, fromInbox: true) else { return }
                if let entry, entry.unread == true {
                    Task { await model.perform("inbox-" + entry.id) { try await model.markInbox(entry.id + "/read") } }
                }
                dismiss()
            } label: {
                PanelRow(peer: peer, title: peer.name, detail: entry?.text.nonempty ?? alert.label, unread: entry?.unread == true) {
                    Image(systemName: "chevron.forward").font(.caption)
                }
            }.accessibilityIdentifier("inbox-target")
                .background(Palette.accentText.opacity(0.08), in: RoundedRectangle(cornerRadius: 18))
        } else {
            Label("该通知对应的对话已无法访问。", systemImage: "bell.slash")
                .font(.subheadline).foregroundStyle(Palette.inkSecondary).padding()
        }
    }
}

struct InboxView: View {
    var target: MessageAlert?
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.layoutDirection) private var direction
    @State private var settled = false
    @State private var failed: String?
    private var selected: Inbox.Row? {
        guard let target, !settled else { return nil }
        return model.inbox?.rows.first { item in
            item.origin?.threadId == target.threadId && (target.messageId == nil || item.origin?.messageId == target.messageId)
        }
    }
    private var rows: [Inbox.Row] {
        let excluded = selected?.id
        return (model.inbox?.rows ?? []).filter { ($0.tab == "done") == settled && $0.id != excluded }
    }
    private var waiting: [Peer] {
        guard !settled else { return [] }
        return model.peers.filter { peer in
            peer.waiting && !rows.contains { $0.origin?.botId == peer.id || $0.origin?.groupId == peer.id }
        }
    }

    var body: some View {
        VStack(spacing: 6) {
            SheetTitle("收件箱") {
                if model.inbox?.rows.contains(where: { $0.unread == true }) == true {
                    Button("全部已读") { mark("read-all") }
                        .font(.subheadline).foregroundStyle(Palette.accentText).textButton()
                }
            }
            Picker("显示", selection: $settled) {
                Text("待处理").tag(false)
                Text("已完成").tag(true)
            }
            .segmentedControl().accessibilityIdentifier("inbox-tabs")
            .padding(.horizontal, 18).padding(.vertical, 6)
            ZStack {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 4) {
                        if let target, !settled { InboxTarget(alert: target, entry: selected) }
                        if !waiting.isEmpty || rows.contains(where: { $0.tab == "needs-you" }) {
                            HomeLabel("等你确认", systemImage: "hand.raised")
                            ForEach(waiting) { peer in
                                let task = peer.inboxThreads.first { $0.activity == "waiting-on-you" }
                                Button {
                                    if model.open(peer, thread: task?.id, fromInbox: true) { dismiss() }
                                } label: {
                                    PanelRow(peer: peer, title: peer.name, detail: task?.label) {
                                        Image(systemName: "chevron.right").font(.caption)
                                    }
                                }
                            }
                            ForEach(rows.filter { $0.tab == "needs-you" }) { item in entry(item) }
                        }
                        if rows.contains(where: { $0.tab == "info" }) { HomeLabel("消息", systemImage: "bell") }
                        ForEach(rows.filter { $0.tab != "needs-you" }) { item in entry(item) }
                        if let failed {
                            Text(failed).foregroundStyle(Palette.danger).padding()
                        } else if rows.isEmpty && waiting.isEmpty && (target == nil || settled) {
                            BlankSlate(symbol: "tray", title: settled ? "暂无已完成的消息" : "已全部处理")
                        }
                    }
                    .padding(.horizontal, 10)
                    .animation(MausMotion.state(MausMotion.menu, reduced: reduced), value: rows.map(\.id))
                }
                .refreshable { await reload() }
                .id(settled)
                .transition(.directionalSlide(forward: direction == .rightToLeft ? !settled : settled, reduced: reduced))
            }
            .animation(MausMotion.state(MausMotion.panel, reduced: reduced), value: settled)
        }.sheetSurface()
            .task { await reload() }
    }

    private func entry(_ item: Inbox.Row) -> some View {
        HStack(spacing: 0) {
            Button {
                let target = item.origin
                if model.jump(owner: target?.groupId ?? target?.botId ?? model.inbox?.botId ?? item.from.botId,
                              thread: target?.threadId ?? model.inbox?.threadId,
                              message: target?.messageId ?? (target == nil ? item.id : nil), fromInbox: true) {
                    if item.unread == true { mark(item.id + "/read") }
                    dismiss()
                }
            } label: {
                PanelRow(peer: model.peers.first { $0.id == item.from.botId }, symbol: "envelope", title: item.from.name,
                         detail: item.text.nonempty ?? item.card?.title, unread: item.unread == true) {
                    Text(item.at.date, style: .time).font(.caption).foregroundStyle(Palette.inkSecondary)
                }
            }
            if item.tab == "info" {
                IconButton("checkmark.circle", "标为完成") { mark(item.id + "/done") }
            }
        }
    }

    private func mark(_ route: String) {
        Task {
            await model.perform("inbox-" + route) {
                try await model.markInbox(route)
            }
        }
    }

    private func reload() async {
        do {
            try await model.refreshInbox()
            failed = nil
        } catch { if !Task.isCancelled { failed = error.localizedDescription } }
    }
}

struct CompanionActivityView: View {
    var target: MessageAlert?
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var failed: String?

    var body: some View {
        let items = AttentionItem.collect(model.peers)
        let picked = items.filter { ($0.waiting || $0.unread) && $0.task.id != target?.threadId }
        VStack(spacing: 8) {
            SheetTitle("收件箱")
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 5) {
                    if let target { InboxTarget(alert: target) }
                    rows("等你确认", symbol: "hand.raised", items: picked.filter(\.waiting))
                    rows("未读消息", symbol: "envelope", items: picked.filter { !$0.waiting })
                    if let failed {
                        Text(failed).font(.subheadline).foregroundStyle(Palette.danger).padding()
                    } else if picked.isEmpty && target == nil {
                        BlankSlate(symbol: "tray", title: "消息都读完了")
                    }
                }.padding(.horizontal, 10)
            }.refreshable { await refresh() }
        }.sheetSurface().task { await refresh() }
    }

    @ViewBuilder private func rows(_ title: String, symbol: String, items: [AttentionItem]) -> some View {
        if !items.isEmpty {
            HomeLabel(title, systemImage: symbol)
            ForEach(items) { item in
                Button {
                    if model.open(item.peer, thread: item.task.id, fromInbox: true) { dismiss() }
                } label: {
                    PanelRow(peer: item.peer, title: item.peer.name, detail: item.task.label, unread: item.unread) {
                        if let at = item.timestamp {
                            Text(verbatim: MessageStamp.string(at.date))
                                .font(.caption).foregroundStyle(Palette.inkSecondary)
                        }
                    }
                }
            }
        }
    }

    private func refresh() async {
        do { try await model.refresh(); failed = nil }
        catch { if !Task.isCancelled { failed = error.localizedDescription } }
    }
}
