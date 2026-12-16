import SwiftUI

struct RoutineForm: View {
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var plan: RoutinePlan
    @State private var saving = false
    @State private var failure: String?
    private let days = [1, 2, 3, 4, 5, 6, 0]

    init(owner: String, original: Schedule.Routine? = nil) {
        _plan = State(initialValue: RoutinePlan(owner: owner, original: original))
    }

    private var current: Peer? { model.peers.first { $0.id == plan.owner } }

    var body: some View {
        VStack(spacing: 8) {
            SheetTitle(plan.original == nil ? "新建定时任务" : "编辑定时任务", busy: saving)
            ScrollView {
                VStack(alignment: .leading, spacing: 9) {
                    ownerLabel
                    TextField("任务名称", text: $plan.name).fieldSurface().accessibilityIdentifier("routine-name")
                    TextField("希望 Bot 做什么？", text: $plan.prompt, axis: .vertical)
                        .lineLimit(3...12).padding(.vertical, 12).fieldSurface().accessibilityIdentifier("routine-prompt")
                    if plan.editableTime {
                        Picker("重复", selection: $plan.frequency) {
                            ForEach(RoutinePlan.Frequency.allCases) { frequency in Text(frequency.rawValue).tag(frequency) }
                        }.segmentedControl().accessibilityIdentifier("routine-frequency").padding(.top, 6)
                        if plan.frequency == .weekly { dayPicker }
                        DatePicker(plan.frequency == .once ? "开始" : "运行时间", selection: $plan.date,
                                   displayedComponents: plan.frequency == .once ? [.date, .hourAndMinute] : .hourAndMinute)
                            .font(.body).frame(minHeight: 48)
                        Text(plan.frequency == .once ? "按手机当前时区设置。"
                             : "重复任务按电脑或服务器的时区执行。")
                            .font(.footnote).foregroundStyle(Palette.inkSecondary)
                    } else {
                        Text((plan.original?.schedule?.label ?? "") + " · 请在电脑上更改时间规则。")
                            .font(.footnote).foregroundStyle(Palette.inkSecondary)
                    }
                    if let issue = plan.problem ?? failure {
                        Text(issue).font(.subheadline).foregroundStyle(Palette.danger)
                    }
                }
                .textFieldStyle(.plain).padding(.horizontal, 20).padding(.vertical, 8)
            }.scrollDismissesKeyboard(.interactively)
            Button(action: submit) {
                Text(saving ? "正在保存…" : plan.original == nil ? "创建并启用" : "保存")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(InkButton()).padding(.horizontal, 20).padding(.bottom, 12)
            .disabled(saving || !model.online || !plan.ready || current == nil)
            .accessibilityIdentifier("save-routine")
        }
        .sheetSurface().interactiveDismissDisabled(saving)
    }

    private var ownerLabel: some View {
        HStack(spacing: 10) {
            if let current { Avatar(glyph: current.glyph, size: 30, animates: false) }
            Text(current?.name ?? "Bot 已不可用").font(.callout)
            Spacer()
        }.frame(minHeight: 44)
    }

    private var dayPicker: some View {
        let names = ["日", "一", "二", "三", "四", "五", "六"]
        return HStack(spacing: 0) {
            ForEach(days, id: \.self) { day in
                let selected = plan.weekdays.contains(day)
                Button {
                    if !plan.weekdays.insert(day).inserted { plan.weekdays.remove(day) }
                } label: {
                    Text(names[day]).font(.subheadline).frame(width: 34, height: 34)
                        .foregroundStyle(selected ? Palette.app : Palette.ink)
                        .background(selected ? Palette.ink : Palette.panel, in: Circle())
                        .frame(maxWidth: .infinity, minHeight: 44).contentShape(Rectangle())
                }
                .accessibilityLabel("周" + names[day]).accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
    }

    private func submit() {
        guard let current, !current.isGroup, !saving, model.online, plan.ready else { return }
        saving = true
        failure = nil
        let submitted = plan
        Task {
            defer { saving = false }
            do {
                _ = try await submitted.save(on: model.server)
                dismiss()
            } catch {
                if case ClientError.server(401, _) = error { model.report(error) }
                else { failure = error.localizedDescription }
            }
        }
    }
}
