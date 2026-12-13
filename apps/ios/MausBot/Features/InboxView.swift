import SwiftUI

struct InboxView: View {
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var settled = false
    @State private var failed: String?
    private var rows: [Inbox.Row] {
        (model.inbox?.rows ?? []).filter { ($0.tab == "done") == settled }
    }
    private var waiting: [Peer] {
        guard !settled else { return [] }
        return model.peers.filter { peer in
            peer.waiting && !rows.contains { $0.origin?.botId == peer.id || $0.origin?.groupId == peer.id }
        }
    }

    var body: some View {
        VStack(spacing: 6) {
            SheetTitle("收件箱")
            HStack {
                Picker("显示", selection: $settled) {
                    Text("待处理").tag(false)
                    Text("已完成").tag(true)
                }.pickerStyle(.segmented).frame(maxWidth: 188)
                Spacer()
                if model.inbox?.rows.contains(where: { $0.unread == true }) == true {
                    Button("全部已读") { mark("read-all") }
                        .font(.maus(14)).foregroundStyle(Palette.accentText).frame(minHeight: 44)
                }
            }.padding(.horizontal, 18)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 4) {
                    if !waiting.isEmpty || rows.contains(where: { $0.tab == "needs-you" }) {
                        HomeLabel("等你确认", systemImage: "hand.raised")
                        ForEach(waiting) { peer in
                            let task = peer.threads.first { $0.activity == "waiting-on-you" }
                            Button {
                                model.open(peer, thread: task?.id)
                                dismiss()
                            } label: {
                                PanelRow(peer: peer, title: peer.name, detail: task?.label) {
                                    Image(systemName: "chevron.right").font(.maus(12))
                                }
                            }
                        }
                        ForEach(rows.filter { $0.tab == "needs-you" }) { item in entry(item) }
                    }
                    if rows.contains(where: { $0.tab == "info" }) { HomeLabel("消息", systemImage: "bell") }
                    ForEach(rows.filter { $0.tab != "needs-you" }) { item in entry(item) }
                    if let failed {
                        Text(failed).foregroundStyle(Palette.danger).padding()
                    } else if rows.isEmpty && waiting.isEmpty {
                        BlankSlate(symbol: "tray", title: settled ? "暂无已完成的消息" : "已全部处理")
                    }
                }.padding(.horizontal, 10)
            }.refreshable { await reload() }
        }.sheetSurface()
            .task { await reload() }
    }

    private func entry(_ item: Inbox.Row) -> some View {
        HStack(spacing: 0) {
            Button {
                let target = item.origin
                if model.jump(owner: target?.groupId ?? target?.botId ?? model.inbox?.botId ?? item.from.botId,
                              thread: target?.threadId ?? model.inbox?.threadId,
                              message: target?.messageId ?? (target == nil ? item.id : nil)) {
                    if item.unread == true { mark(item.id + "/read") }
                    dismiss()
                }
            } label: {
                PanelRow(peer: model.peers.first { $0.id == item.from.botId }, symbol: "envelope", title: item.from.name,
                         detail: item.text.nonempty ?? item.card?.title, unread: item.unread == true) {
                    Text(item.at.date, style: .time).font(.maus(12)).foregroundStyle(Palette.inkSecondary)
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
                model.inbox = try await model.server.post("inbox/" + route, [:]) as Inbox
            }
        }
    }

    private func reload() async {
        do {
            model.inbox = try await model.server.get("inbox") as Inbox
            failed = nil
        } catch { if !Task.isCancelled { failed = error.localizedDescription } }
    }
}

struct TodayView: View {
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var failed: String?
    var body: some View {
        VStack(spacing: 8) {
            SheetTitle("今日")
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 4) {
                    if let failed { Text(failed).foregroundStyle(Palette.danger).padding() }
                    if let today = model.today {
                        if today.lines.isEmpty { BlankSlate(symbol: "sun.max", title: "今天还没有完成的工作") }
                        ForEach(today.lines) { entry in
                            Button {
                                if model.jump(owner: entry.botId, thread: entry.threadId) { dismiss() }
                            } label: {
                                PanelRow(peer: model.peers.first { $0.id == entry.botId }, symbol: "clock", title: entry.title,
                                         detail: entry.error ?? entry.at.date.formatted(date: .omitted, time: .shortened)) {
                                    Image(systemName: entry.ok ? "checkmark.circle" : "exclamationmark.circle")
                                        .foregroundStyle(entry.ok ? Palette.success : Palette.warning)
                                }
                            }
                        }
                    }
                }.padding(.horizontal, 10)
            }.refreshable { await load() }
        }.sheetSurface().task { await load() }
    }

    private func load() async {
        let start = Calendar.current.startOfDay(for: Date()).timeIntervalSince1970
        do {
            model.today = try await model.server.get("today", ["since": String(Int(start * 1000))]) as Today
            failed = nil
        } catch { if !Task.isCancelled { failed = error.localizedDescription } }
    }
}

struct CompanionActivityView: View {
    let today: Bool
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var failed: String?

    var body: some View {
        let items = AttentionItem.collect(model.peers)
        let picked = items.filter { item in
            if today { return item.active || item.timestamp.map { Calendar.current.isDateInToday($0.date) } == true }
            return item.waiting || item.unread
        }
        VStack(spacing: 8) {
            SheetTitle(today ? "今日" : "收件箱")
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 5) {
                    if today {
                        rows("进行中", symbol: "ellipsis.bubble", items: picked.filter(\.active))
                        rows("今天更新的对话", symbol: "clock", items: picked.filter { !$0.active })
                    } else {
                        rows("等你确认", symbol: "hand.raised", items: picked.filter(\.waiting))
                        rows("未读消息", symbol: "envelope", items: picked.filter { !$0.waiting })
                    }
                    if let failed {
                        Text(failed).font(.maus(14)).foregroundStyle(Palette.danger).padding()
                    } else if picked.isEmpty {
                        BlankSlate(symbol: today ? "sun.max" : "tray", title: today ? "今天还没有新对话" : "消息都读完了")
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
                    model.open(item.peer, thread: item.task.id)
                    dismiss()
                } label: {
                    PanelRow(peer: item.peer, title: item.peer.name, detail: item.task.label, unread: item.unread) {
                        if let at = item.timestamp {
                            Text(at.date, style: Calendar.current.isDateInToday(at.date) ? .time : .date)
                                .font(.maus(12)).foregroundStyle(Palette.inkSecondary)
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
