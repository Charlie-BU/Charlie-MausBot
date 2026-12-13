import SwiftUI

struct RoutineView: View {
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    private struct Editor: Identifiable {
        let botID: String
        var item: Schedule.Routine?
        var id: String { item?.id ?? "new" }
    }
    @State private var editor: Editor?
    @State private var run: Schedule.Routine?
    @State private var failure: String?

    var body: some View {
        VStack(spacing: 8) {
            SheetTitle("定时任务")
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 9) {
                    if let bot = model.peers.first(where: { !$0.isGroup && $0.sidebarHidden != true }) {
                        Button {
                            editor = Editor(botID: model.selected.flatMap { $0.isGroup ? nil : $0.id } ?? bot.id)
                        } label: {
                            Label("新建定时任务", systemImage: "plus").font(.maus(15, .medium))
                                .foregroundStyle(Palette.accentText)
                                .frame(maxWidth: .infinity, minHeight: 46).plate()
                        }.accessibilityIdentifier("new-routine").disabled(!model.online)
                    }
                    if let failure { Text(failure).foregroundStyle(Palette.danger).padding() }
                    if let schedule = model.schedule {
                        if schedule.routines.isEmpty {
                            BlankSlate(symbol: "clock", title: "还没有定时任务", hint: "可以在对话中请 Bot 安排任务。")
                        }
                        ForEach(schedule.routines) { item in
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(spacing: 8) {
                                    Text(item.name).font(.maus(16, .semibold))
                                    Spacer()
                                    Toggle("启用", isOn: Binding(get: { item.enabled }, set: { enabled in
                                        update(item, enabled: enabled)
                                    })).toggleStyle(.switch).labelsHidden().accessibilityLabel("启用 " + item.name)
                                }
                                if let timing = item.schedule {
                                    let name = model.peers.first { $0.id == (item.groupId ?? item.botId) }?.name
                                    Text([name, timing.label].compactMap { $0 }.joined(separator: " · "))
                                        .font(.maus(13, .medium)).foregroundStyle(Palette.inkSecondary)
                                }
                                if let prompt = item.prompt {
                                    Text(prompt).font(.maus(14)).foregroundStyle(Palette.inkSecondary).lineLimit(4)
                                }
                                HStack {
                                    if item.enabled, let next = item.nextRunAt {
                                        Text("下次 \(next.date.formatted(date: .abbreviated, time: .shortened))")
                                    } else { Text(item.enabled ? "已启用" : "已暂停") }
                                    Spacer()
                                    if let bot = item.botId, item.prompt != nil, item.groupId == nil {
                                        Button("编辑") { editor = Editor(botID: bot, item: item) }
                                            .foregroundStyle(Palette.inkSecondary).frame(minWidth: 44, minHeight: 44)
                                    }
                                    Button("立即运行") { run = item }.foregroundStyle(Palette.accentText).frame(minHeight: 44)
                                }.font(.maus(13, .medium))
                            }.padding(.horizontal, 15).padding(.top, 14).padding(.bottom, 4)
                                .background(Palette.panel, in: RoundedRectangle(cornerRadius: 18))
                                .disabled(!model.online || model.updating.contains(item.id))
                        }
                        if let history = schedule.runs, !history.isEmpty {
                            HomeLabel("最近运行", systemImage: "clock.arrow.circlepath")
                            ForEach(history.prefix(50)) { item in
                                Button {
                                    if model.jump(owner: item.groupId ?? item.botId, thread: item.destination) { dismiss() }
                                } label: {
                                    PanelRow(peer: model.peers.first { $0.id == (item.groupId ?? item.botId) },
                                             symbol: "clock", title: item.routineName, detail: item.startedAt?.date.formatted()) {
                                        Text(item.label).font(.maus(13)).foregroundStyle(Palette.inkSecondary)
                                    }
                                }.disabled(item.destination == nil)
                            }
                        }
                    } else if failure == nil { ProgressView().padding() }
                }.padding(.horizontal, 14)
            }.refreshable { await load() }
        }.sheetSurface()
            .task { await load() }
            .sheet(item: $editor, onDismiss: { Task { await load() } }) { address in
                RoutineForm(owner: address.botID, original: address.item)
                    #if os(macOS)
                    .frame(width: 365, height: 570)
                    #endif
                    .environment(model)
            }
            .confirmationDialog("立即运行“\(run?.name ?? "")”？", isPresented: Binding(get: { run != nil },
                set: { if !$0 { run = nil } }), titleVisibility: .visible, presenting: run) { item in
                Button("立即运行") { update(item, enabled: nil) }
                Button("取消", role: .cancel) {}
            }
    }

    private func load() async {
        do {
            model.schedule = try await model.server.get("routines") as Schedule
            failure = nil
        } catch { if !Task.isCancelled { failure = error.localizedDescription } }
    }

    private func update(_ item: Schedule.Routine, enabled: Bool?) {
        Task {
            await model.perform(item.id) {
                let path = "routines/" + item.id
                if let enabled { try await model.server.change(path, ["enabled": enabled], method: "PATCH") }
                else { try await model.server.change(path + "/run") }
                await load()
            }
        }
    }
}

extension Schedule.Run {
    var destination: String? { resultsThreadId ?? threadId ?? executionThreadId ?? sourceThreadId }
    var label: String {
        switch status {
        case "running": "运行中"
        case "queued": "排队中"
        case "waiting": "等你确认"
        case "completed": "已完成"
        case "failed": "失败"
        case "missed": "已错过"
        case "cancelled": "已取消"
        default: status
        }
    }
}

struct FollowUpView: View {
    let peer: Peer
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var result: FollowUps?
    @State private var selected: FollowUps.Matter?
    @State private var failure: String?
    private var path: String { peer.route + "/followups" }

    var body: some View {
        VStack(spacing: 6) {
            SheetTitle("跟进")
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 3) {
                    if let failure { Text(failure).foregroundStyle(Palette.danger).padding() }
                    if let result {
                        if result.matters.isEmpty { BlankSlate(symbol: "bookmark", title: "没有跟进事项") }
                        ForEach(result.matters) { item in
                            HStack(spacing: 0) {
                                Button {
                                    model.open(peer, thread: item.threadId)
                                    dismiss()
                                } label: {
                                    PanelRow(symbol: item.status == "active" ? "bookmark" : "checkmark.circle",
                                             title: item.title, detail: item.status == "active" ? "跟进中" :
                                                (item.status == "stopped" ? "已停止" : "已完成")) { EmptyView() }
                                }
                                if result.canManage == true && item.status == "active" {
                                    IconButton("ellipsis", "管理跟进") { selected = item }
                                        .disabled(model.updating.contains(item.id))
                                }
                            }
                        }
                    } else if failure == nil { ProgressView().padding() }
                }.padding(.horizontal, 10)
            }.refreshable { await reload() }
        }.sheetSurface()
        .task { await reload() }
        .confirmationDialog(selected?.title ?? "管理跟进", isPresented: Binding(get: { selected != nil },
            set: { if !$0 { selected = nil } }), titleVisibility: .visible, presenting: selected) { item in
            Button("标为完成") { update(item, to: "completed") }
            Button("停止跟进", role: .destructive) { update(item, to: "stopped") }
            Button("取消", role: .cancel) {}
        }
    }

    private func update(_ item: FollowUps.Matter, to status: String) {
        Task {
            await model.perform(item.id) {
                do {
                    try await model.server.change(path + "/" + item.id, ["status": status, "version": item.version], method: "PATCH")
                } catch { model.report(error) }
                await reload()
            }
        }
    }

    private func reload() async {
        do {
            result = try await model.server.get(path, ["view": "summary"]) as FollowUps
            failure = nil
        } catch { if !Task.isCancelled { failure = error.localizedDescription } }
    }
}
