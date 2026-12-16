import SwiftUI

struct FollowUpView: View {
    let peer: Peer
    @Environment(Workspace.self) private var model
    @State private var data = ToolData<FollowUps>()

    var body: some View {
        ToolStack(title: "跟进", peer: peer) {
            ToolList(data: data, load: load) { result in
                if result.canManage != true {
                    Label("当前设备只有查看权限。", systemImage: "lock").font(.footnote).foregroundStyle(Palette.inkSecondary)
                }
                if result.matters.isEmpty {
                    BlankSlate(symbol: "bookmark", title: "暂无跟进事项", hint: "让 \(peer.name) 帮你持续关注一件事。")
                } else {
                    section("跟进中", result.matters.filter { $0.status == "active" }, result.canManage == true)
                    section("已结束", result.matters.filter { $0.status != "active" }, result.canManage == true)
                }
            }
        }
    }

    @ViewBuilder private func section(_ title: String, _ items: [FollowUps.Matter], _ canManage: Bool) -> some View {
        if !items.isEmpty {
            HomeLabel(title)
            ForEach(items) { item in
                HStack(spacing: 6) {
                    NavigationLink {
                        FollowUpDetail(peer: peer, item: item)
                    } label: {
                        VStack(alignment: .leading, spacing: 7) {
                            Label(item.label, systemImage: item.status == "active" ? "bell.badge" : "checkmark.circle")
                                .font(.footnote).foregroundStyle(item.sourceUnavailable == true ? Palette.warning : Palette.accentText)
                            Text(verbatim: item.title).font(.body.weight(.medium)).lineLimit(3)
                            if let time = item.nextWakeAt ?? item.updatedAt {
                                Text((item.nextWakeAt == nil ? "更新于 " : "下次检查 ") + time.date.formatted(date: .abbreviated, time: .shortened))
                                    .font(.footnote).foregroundStyle(Palette.inkSecondary)
                            }
                        }
                        .multilineTextAlignment(.leading).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                    }.accessibilityIdentifier("follow-" + item.id)
                    if canManage {
                        FollowUpActions(peer: peer, item: item, load: load)
                    } else {
                        Image(systemName: "chevron.forward").foregroundStyle(Palette.inkTertiary)
                    }
                }.toolCard()
            }
        }
    }

    private func load() async { await data.load(model) { try await model.server.botFollowUps(peer.id) } }
}

private struct FollowUpActions: View {
    let peer: Peer
    let item: FollowUps.Matter
    let load: @MainActor @Sendable () async -> Void
    @Environment(Workspace.self) private var model
    @State private var choice: Action?
    private enum Action: String { case complete = "标记为完成", stop = "停止跟进", delete = "删除" }

    var body: some View {
        IconMenu(symbol: "ellipsis", label: "管理 " + item.title) {
            if item.status == "active" {
                Button("标记为完成", systemImage: "checkmark.circle") { update(.complete) }
                Button("停止跟进", systemImage: "stop.circle") { choice = .stop }
            }
            Button("删除", systemImage: "trash", role: .destructive) { choice = .delete }
        }
        .accessibilityIdentifier("follow-menu-" + item.id)
        .disabled(!model.online || model.updating.contains(item.id))
        .confirmAction("\(choice?.rawValue ?? "")「\(item.title)」？",
                       isPresented: Binding(get: { choice != nil }, set: { if !$0 { choice = nil } }),
                       confirm: choice?.rawValue ?? "", destructive: true) { [choice] in
            if let choice { update(choice) }
        }
    }

    private func update(_ action: Action) {
        guard item.botId == peer.id else { return }
        Task {
            await model.perform(item.id) {
                var fields: [String: any Sendable] = ["version": item.version]
                if action != .delete { fields["status"] = action == .stop ? "stopped" : "completed" }
                do {
                    try await model.server.change(peer.route + "/followups/" + item.id, fields,
                                                  method: action == .delete ? "DELETE" : "PATCH")
                } catch {
                    if case ClientError.server(409, _) = error { await load() }
                    throw error
                }
                await load()
            }
        }
    }
}

private struct FollowUpDetail: View {
    let peer: Peer
    let item: FollowUps.Matter
    @State private var data = ToolData<FollowUps>()
    @Environment(Workspace.self) private var model

    var body: some View {
        ToolList(data: data, load: load) { result in
            if let detail = result.detail, let row = result.matters.first(where: { $0.id == item.id }) {
                Text(row.title).font(.title2.bold())
                VStack(alignment: .leading, spacing: 8) {
                    Text(row.label).font(.subheadline.weight(.medium)).foregroundStyle(Palette.accentText)
                    if let summary = detail.summary.nonempty { MarkdownView(text: summary).textSelection(.enabled) }
                    if row.status == "active", let time = row.nextWakeAt ?? detail.wakes.map(\.at).min() {
                        Label("下次检查 " + time.date.formatted(date: .abbreviated, time: .shortened), systemImage: "clock")
                            .font(.footnote).foregroundStyle(Palette.inkSecondary)
                    }
                }.toolCard()
                if !detail.watches.isEmpty {
                    ToolNote(title: "关注范围", text: detail.watches.map(\.label).joined(separator: "\n"))
                }
                entries("检查计划", detail.wakes.sorted { $0.at < $1.at })
                if let draft = detail.draft?.nonempty { ToolNote(title: "草稿", text: draft) }
                entries("依据", detail.evidence)
                entries("检查结果", detail.checks ?? [])
                entries("时间线", detail.trace.sorted { $0.at > $1.at })
            }
        }.navigationTitle("跟进详情")
    }

    @ViewBuilder private func entries(_ title: String, _ items: [FollowUps.Detail.Entry]) -> some View {
        if !items.isEmpty {
            HomeLabel(title)
            let rows = items.enumerated().map { (key: title + "-" + String($0.offset), value: $0.element) }
            ForEach(rows, id: \.key) { _, item in
                VStack(alignment: .leading, spacing: 7) {
                    HStack {
                        Text(item.at.date.formatted(date: .abbreviated, time: .shortened))
                        Spacer()
                        if let tag = item.source ?? item.kind ?? item.status { Text(Self.labels[tag] ?? tag) }
                    }.font(.caption).foregroundStyle(Palette.inkSecondary)
                    if let text = item.text?.nonempty ?? item.detail?.nonempty {
                        MarkdownView(text: text, style: .callout).textSelection(.enabled)
                    }
                    if let time = item.retryAt { Text("重试于 " + time.date.formatted()).font(.footnote) }
                    if let string = item.url, let url = URL(string: string), url.scheme == "https" {
                        Link("查看来源", destination: url).frame(minHeight: 44)
                    }
                }.toolCard()
            }
        }
    }

    private static let labels = ["checked": "已检查", "unavailable": "不可用", "created": "创建", "updated": "更新",
                                 "stopped": "停止", "completed": "完成", "resumed": "继续", "delivered": "已送达",
                                 "expired": "已过期", "deferred": "已延后", "recovered": "已恢复", "withheld": "未发送"]

    private func load() async { await data.load(model) { try await model.server.botFollowUps(peer.id, detail: item.id) } }
}
