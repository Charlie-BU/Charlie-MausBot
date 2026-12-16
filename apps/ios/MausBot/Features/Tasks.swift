import SwiftUI

struct RoutineView: View {
    let peer: Peer
    @Environment(Workspace.self) private var model
    @State private var data = ToolData<Schedule>()
    @State private var creating = false
    private var canManage: Bool { model.admin || model.companion }

    var body: some View {
        ToolStack(title: "定时任务", peer: peer) {
            ToolList(data: data, load: load) { schedule in
                if canManage {
                    Button { creating = true } label: {
                        Label("新建定时任务", systemImage: "plus").frame(maxWidth: .infinity)
                    }.buttonStyle(InkButton()).disabled(!model.online).accessibilityIdentifier("new-routine")
                } else { Label("当前设备只有查看权限。", systemImage: "lock").font(.footnote) }
                if schedule.routines.isEmpty {
                    BlankSlate(symbol: "clock", title: "还没有定时任务", hint: "可以让 \(peer.name) 在指定时间处理任务。")
                }
                section("已启用", schedule.routines.filter(\.enabled))
                section("已暂停", schedule.routines.filter { !$0.enabled })
                if let runs = schedule.runs, !runs.isEmpty {
                    HomeLabel("最近运行", systemImage: "clock.arrow.circlepath")
                    ForEach(runs.prefix(50)) { item in RoutineRunRow(run: item) }
                }
            }
        }
        .sheet(isPresented: $creating, onDismiss: { Task { await load() } }) {
            RoutineForm(owner: peer.id, original: nil).environment(model)
        }
    }

    @ViewBuilder private func section(_ title: String, _ items: [Schedule.Routine]) -> some View {
        if !items.isEmpty {
            HomeLabel(title)
            ForEach(items) { item in
                NavigationLink {
                    RoutineDetail(peer: peer, id: item.id, data: data, load: load)
                } label: {
                    ToolRow(symbol: item.enabled ? "clock" : "pause", title: item.name,
                            subtitle: item.enabled ? item.nextRunAt.map { "下次 " + $0.date.formatted(date: .abbreviated, time: .shortened) } ?? item.schedule?.label
                                : item.schedule?.label,
                            color: item.enabled ? Palette.accentText : Palette.inkSecondary)
                        .toolCard()
                }.accessibilityIdentifier("routine-" + item.id)
            }
        }
    }

    private func load() async { await data.load(model) { try await model.server.botSchedule(peer.id) } }
}

struct ChatRoutineSheet: View {
    let link: ChatRoutine
    let source: Peer
    @Environment(Workspace.self) private var model
    @State private var data = ToolData<Schedule>()
    private var owner: Peer? { model.peers.first { $0.id == link.owner && !$0.isGroup } }

    var body: some View {
        ToolStack(title: "任务详情", peer: owner ?? source) {
            RoutineDetail(peer: owner ?? source, id: owner == nil ? nil : link.id, data: data, load: load, link: link)
                .task(id: model.online) { await load() }
        }
    }

    private func load() async {
        guard let owner, link.id != nil, model.online else { return }
        await data.load(model) { try await model.server.botSchedule(owner.id) }
    }
}

private struct RoutineDetail: View {
    let peer: Peer
    let id: String?
    let data: ToolData<Schedule>
    let load: @MainActor @Sendable () async -> Void
    var link: ChatRoutine?
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var editing = false
    @State private var confirmation: Action?
    private enum Action: String { case run = "立即运行", delete = "删除任务" }
    private var current: Schedule.Routine? { data.value?.routines.first { $0.id == id && $0.botId == peer.id } }
    private var blocked: Bool { !model.online || id.map(model.updating.contains) == true }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 10) {
                if let item = current {
                    Text(item.name).font(.title2.bold()).padding(.bottom, 4)
                    VStack(alignment: .leading, spacing: 12) {
                        Toggle("启用", isOn: Binding(get: { item.enabled }, set: { update(item, enabled: $0) }))
                            .toggleStyle(.switch)
                            .disabled(blocked || (!model.admin && !model.companion))
                        Divider()
                        if let pattern = item.schedule {
                            Label(pattern.label, systemImage: "clock")
                            Text(pattern.type == "once" ? "本机时区 · " + TimeZone.current.identifier : "按服务端时区执行")
                                .font(.footnote).foregroundStyle(Palette.inkSecondary)
                        }
                        if item.enabled, let next = item.nextRunAt {
                            Text("下次运行 " + next.date.formatted(date: .abbreviated, time: .shortened)).font(.subheadline)
                        }
                    }.toolCard()
                    if let prompt = item.prompt { ToolNote(title: "任务内容", text: prompt) }
                    if model.admin || model.companion {
                        HStack {
                            if item.prompt != nil {
                                Button("编辑", systemImage: "pencil") { editing = true }.textButton()
                            }
                            Spacer()
                            actionButton(.run, item: item, symbol: "play.fill")
                        }.foregroundStyle(Palette.accentText).padding(.horizontal, 8).disabled(blocked)
                        actionButton(.delete, item: item, symbol: "trash")
                            .foregroundStyle(Palette.danger).padding(.horizontal, 8).disabled(blocked)
                    }
                } else if link != nil && id != nil && data.value == nil && data.failure == nil && model.online {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 52)
                } else if let link {
                    Text(verbatim: link.name).font(.title2.bold())
                    if let status = link.status { Text(status).font(.subheadline).foregroundStyle(Palette.inkSecondary) }
                    if let schedule = link.schedule { Label(schedule, systemImage: "clock") }
                    if let prompt = link.instructions { ToolNote(title: "任务内容", text: prompt) }
                    if let note = link.note, note != link.instructions { ToolNote(title: "消息记录", text: note) }
                    Label(model.online && data.failure == nil ? "仅显示消息中保留的任务信息。" : "当前无法同步，显示消息中的记录。",
                          systemImage: "info.circle")
                        .font(.footnote).foregroundStyle(Palette.inkSecondary).accessibilityIdentifier("routine-snapshot")
                } else {
                    BlankSlate(symbol: "clock", title: "任务已不可用")
                }
                if let failure = data.failure {
                    Label(failure, systemImage: "exclamationmark.circle").font(.footnote).foregroundStyle(Palette.warning)
                    Button("重新加载") { Task { await load() } }.disabled(data.loading || !model.online).textButton()
                }
                if let id, let runs = data.value?.runs?.filter({ $0.routineId == id && $0.botId == peer.id }), !runs.isEmpty {
                    if let target = runs.first(where: { $0.id == link?.run }) {
                        HomeLabel("本次运行")
                        RoutineRunRow(run: target, expanded: true)
                    }
                    let other = runs.filter { $0.id != link?.run }
                    if !other.isEmpty {
                        HomeLabel("运行记录")
                        ForEach(other) { run in RoutineRunRow(run: run) }
                    }
                }
            }.padding(16)
        }
        .background(Palette.app)
        .navigationTitle("任务详情")
        .sheet(isPresented: $editing, onDismiss: { Task { await load() } }) {
            if let current { RoutineForm(owner: peer.id, original: current).environment(model) }
        }
    }

    private func actionButton(_ action: Action, item: Schedule.Routine, symbol: String) -> some View {
        Button(action.rawValue, systemImage: symbol, role: action == .delete ? .destructive : nil) { confirmation = action }
            .textButton()
            .confirmAction("\(action.rawValue)「\(item.name)」？", isPresented: $confirmation.presenting(action),
                           confirm: action.rawValue, destructive: action == .delete) { update(item, action: action) }
    }

    private func update(_ item: Schedule.Routine, enabled: Bool? = nil, action: Action? = nil) {
        let id = item.id
        Task {
            await model.perform(id) {
                let latest = try await model.server.botSchedule(peer.id)
                guard let found = latest.routines.first(where: { $0.id == item.id }), found.updatedAt == item.updatedAt else {
                    await load()
                    throw ClientError.server(409, "")
                }
                let path = "routines/" + id
                if let enabled { try await model.server.change(path, ["enabled": enabled], method: "PATCH") }
                else if action == .delete { try await model.server.change(path, method: "DELETE"); dismiss() }
                else if action == .run { try await model.server.change(path + "/run") }
                await load()
            }
        }
    }
}

private struct RoutineRunRow: View {
    let run: Schedule.Run
    @State private var expanded: Bool
    init(run: Schedule.Run, expanded: Bool = false) {
        self.run = run
        self._expanded = State(initialValue: expanded)
    }
    var body: some View {
        DisclosureGroup(isExpanded: $expanded) {
            VStack(alignment: .leading, spacing: 8) {
                if let time = run.finishedAt { Text("结束于 " + MessageStamp.string(time.date)).font(.caption).foregroundStyle(Palette.inkSecondary) }
                if let error = run.error?.nonempty { Text(verbatim: error).foregroundStyle(Palette.danger) }
                if let attention = run.attention?.nonempty { MarkdownView(text: attention, style: .subheadline).foregroundStyle(Palette.warning) }
                if let output = run.output?.nonempty { MarkdownView(text: output, style: .callout).textSelection(.enabled) }
                if run.error?.nonempty == nil && run.output?.nonempty == nil && run.attention?.nonempty == nil { Text("暂无输出").foregroundStyle(Palette.inkSecondary) }
            }.font(.subheadline).frame(maxWidth: .infinity, alignment: .leading).padding(.top, 8)
        } label: {
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: run.routineName).font(.callout.weight(.medium))
                        .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                    if let time = run.startedAt ?? run.scheduledFor {
                        Text(verbatim: MessageStamp.string(time.date)).font(.footnote).monospacedDigit().foregroundStyle(Palette.inkSecondary)
                    }
                }.frame(maxWidth: .infinity, alignment: .leading)
                Text(run.label).font(.footnote).fixedSize().foregroundStyle(run.error == nil ? Palette.inkSecondary : Palette.danger)
            }.frame(minHeight: 44).contentShape(Rectangle()).accessibilityIdentifier("routine-run-" + run.id)
        }.toolCard()
    }
}
