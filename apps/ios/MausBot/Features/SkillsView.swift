import SwiftUI

struct SkillsView: View {
    let peer: Peer
    @Environment(Workspace.self) private var model
    @State private var query = ""
    @State private var data = ToolData<SkillMenu>()

    var body: some View {
        ToolStack(title: "Skills", peer: peer) {
            VStack(spacing: 0) {
                PanelFilter(title: "搜索名称或说明", value: $query).padding(.vertical, 8)
                ToolList(data: data, load: load) { menu in
                    let skills = menu.skills.filter(matches)
                    let library = (menu.library ?? []).filter(matches)
                    if !model.admin {
                        Label("当前设备只能查看技能列表。", systemImage: "lock").font(.footnote).foregroundStyle(Palette.inkSecondary)
                    }
                    if skills.isEmpty && library.isEmpty {
                        BlankSlate(symbol: "sparkles", title: query.trimmed.isEmpty ? "暂无技能" : "没有匹配的技能")
                    }
                    group("已启用", skills.filter { $0.enabled == true }, library: false)
                    group("已停用", skills.filter { $0.enabled != true }, library: false)
                    group("可从技能库添加", library, library: true)
                }
            }.background(Palette.app)
        }
    }

    private func matches(_ skill: SkillMenu.Skill) -> Bool {
        let term = query.trimmed
        return term.isEmpty || skill.name.localizedCaseInsensitiveContains(term) ||
            skill.description?.localizedCaseInsensitiveContains(term) == true
    }

    @ViewBuilder private func group(_ title: String, _ items: [SkillMenu.Skill], library: Bool) -> some View {
        if !items.isEmpty {
            HomeLabel(title)
            ForEach(items.sorted { $0.origin == $1.origin ? $0.name < $1.name : ($0.origin ?? "") < ($1.origin ?? "") }) { skill in
                NavigationLink {
                    SkillDetail(peer: peer, skill: skill, offered: library, load: load)
                } label: {
                    ToolRow(symbol: library ? "books.vertical" : "sparkles", title: skill.name, subtitle: skill.description,
                            detail: library ? nil : skill.sourceLabel,
                            color: library || skill.enabled == true ? Palette.accentText : Palette.inkSecondary).toolCard()
                }.accessibilityIdentifier("skill-" + skill.name)
            }
        }
    }

    private func load() async {
        await data.load(model) { try await model.server.get(peer.route + "/skills", ["threadId": peer.primaryThread]) }
    }
}

private extension SkillMenu.Skill {
    var sourceLabel: String {
        switch origin {
        case "library": "技能库"
        case "imported": "已导入"
        case "native": "引擎"
        case "project": "项目"
        default: "专属"
        }
    }
}

private struct SkillDetail: View {
    struct Instructions: Decodable { let text: String }
    let peer: Peer
    let skill: SkillMenu.Skill
    let offered: Bool
    let load: @MainActor @Sendable () async -> Void
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var content = ToolData<Instructions>()
    @State private var saving = false
    @State private var confirm = false
    private var library: Bool { offered || skill.origin == "library" }
    private var enabling: Bool { library ? offered : skill.enabled != true }
    private var action: String {
        if library { return offered ? "添加到 " + peer.name : "从 " + peer.name + " 移除" }
        return enabling ? "启用技能" : "停用技能"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(skill.name).font(.title2.bold())
                if let description = skill.description?.nonempty { Text(description).font(.callout).foregroundStyle(Palette.inkSecondary) }
                ToolNote(title: library ? "技能库" : skill.sourceLabel, text: skill.source?.nonempty ?? "由 \(peer.name) 使用")
                if let compatibility = skill.compatibility?.nonempty { ToolNote(title: "运行要求", text: compatibility) }
                ForEach(skill.warnings ?? [], id: \.self) { warning in
                    Label(warning, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.warning).font(.subheadline)
                }
                if model.admin {
                    if let text = content.value?.text.nonempty {
                        ToolNote(title: "技能指令", text: text)
                    } else if let failure = content.failure {
                        Text(failure).font(.footnote).foregroundStyle(Palette.inkSecondary)
                        Button("重试") { Task { await fetch() } }.textButton()
                    } else if content.loading { ProgressView() }
                }
                if !model.admin || skill.origin == "project" || (offered && skill.enabled != true) {
                    Label("此技能由项目或技能库管理，当前仅可查看。", systemImage: "lock").font(.footnote).foregroundStyle(Palette.inkSecondary)
                } else {
                    Button { confirm = true } label: { Text(action).frame(maxWidth: .infinity) }.buttonStyle(InkButton())
                        .disabled(saving || !model.online || (enabling && skill.origin != "native" && content.value?.text.nonempty == nil))
                        .confirmAction(action + "？", isPresented: $confirm, message:
                            enabling ? "请先检查技能指令。启用后 \(peer.name) 可根据这些指令调用已有工具。" : "仅更改 \(peer.name) 的技能。",
                            confirm: library ? (offered ? "添加" : "移除") : action, destructive: !enabling, perform: save)
                }
            }.frame(maxWidth: .infinity, alignment: .leading).padding(16)
        }.background(Palette.app).navigationTitle("技能详情")
            .task { if model.admin { await fetch() } }
    }

    private func fetch() async {
        let path = library ? "skills-library/" : peer.route + "/skills/"
        await content.load(model) { try await model.server.get(path + skill.name) }
    }

    private func save() {
        saving = true
        Task {
            defer { saving = false }
            await model.perform("skills-" + peer.id) {
                try await model.server.setSkill(skill.name, for: peer, enabled: enabling, library: library)
                dismiss()
                await load()
            }
        }
    }
}
