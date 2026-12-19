import SwiftUI

struct EngineList: View {
    let service: EngineService
    @Binding var selected: String?
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        List {
            ForEach(["云服务", "API 密钥", "本地与兼容服务"], id: \.self) { section in
                let entries = model.engines?.instances.filter { $0.section == section } ?? []
                if !entries.isEmpty {
                    Section(section) {
                        ForEach(entries) { entry in
                            Button {
                                selected = entry.id
                                dismiss()
                            } label: {
                                HStack(spacing: 14) {
                                    EngineMark(instance: entry, size: 22)
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(entry.label).font(.body.weight(.medium)).foregroundStyle(Palette.ink)
                                            .lineLimit(1).truncationMode(.tail)
                                        Text(entry.disabledReason ?? "已连接")
                                            .foregroundStyle(Palette.inkSecondary).font(.footnote)
                                            .lineLimit(1).truncationMode(.tail)
                                    }
                                    Spacer()
                                    if selected == entry.id { Image(systemName: "checkmark").foregroundStyle(Palette.accentText) }
                                }.frame(minHeight: 48).contentShape(Rectangle())
                            }.accessibilityIdentifier("provider-" + entry.id)
                                .accessibilityAddTraits(selected == entry.id ? .isSelected : [])
                        }
                    }
                }
            }
            NavigationLink("管理服务商与账号") { EngineManagement(service: service, selected: $selected) }
        }
        .navigationTitle("选择服务商")
        .refreshable { await service.load(model, refresh: true) }
    }
}

struct EngineManagement: View {
    let service: EngineService
    @Binding var selected: String?
    @Environment(Workspace.self) private var model

    var body: some View {
        List {
            if model.admin && !model.companion {
                Section {
                    NavigationLink {
                        AddEngineAccount(service: service, selected: $selected)
                    } label: { Label("添加账号", systemImage: "person.badge.plus") }
                    NavigationLink {
                        CredentialEditor(service: service, provider: nil)
                    } label: { Label("配置 API 密钥", systemImage: "key") }
                    NavigationLink {
                        EndpointEditor(service: service, selected: $selected)
                    } label: { Label("添加兼容服务", systemImage: "server.rack") }
                }
            } else {
                Section {
                    Label("请在配对电脑的设置里添加账号或修改密钥，完成后下拉刷新。", systemImage: "desktopcomputer")
                        .font(.callout).foregroundStyle(Palette.inkSecondary)
                }
            }
            Section("服务商与账号") {
                ForEach(model.engines?.instances ?? []) { entry in
                    NavigationLink {
                        EngineDetails(service: service, instance: entry)
                    } label: {
                        HStack(spacing: 12) {
                            EngineMark(instance: entry, size: 22)
                            VStack(alignment: .leading, spacing: 5) {
                                Text(entry.label).font(.body.weight(.medium))
                                    .lineLimit(1).truncationMode(.tail)
                                Text(entry.disabledReason ?? entry.section)
                                    .font(.footnote).foregroundStyle(Palette.inkSecondary)
                                    .lineLimit(1).truncationMode(.tail)
                            }
                        }.frame(minHeight: 48)
                    }.accessibilityIdentifier("manage-" + entry.id)
                }
            }
        }
        .navigationTitle("服务管理")
        .refreshable { await service.load(model, refresh: true) }
    }
}

struct EngineDetails: View {
    let service: EngineService
    let instance: Engines.Instance
    @Environment(Workspace.self) private var model
    @State private var command: Command?
    @State private var working = false
    @State private var result: String?
    @State private var problem = false

    private enum Command: String, Identifiable {
        case update = "更新 CLI", install = "安装引擎", signOut = "退出登录", check = "测试连接"
        var id: String { rawValue }
        var hint: String {
            switch self {
            case .update, .install: "此操作会更改运行 MausBot 的主机环境。请先等该服务的任务结束。"
            case .signOut: "此账号下的 Bot 需要重新登录后才能继续使用。"
            case .check: "将向此服务发送一次简短的测试请求，可能消耗额度。"
            }
        }
    }

    private var entry: Engines.Instance {
        model.engines?.instances.first { $0.id == instance.id } ?? instance
    }

    private var direct: Bool { model.admin && !model.companion && entry.readOnly != true && entry.policy == nil }

    var body: some View {
        List {
            Section {
                HStack(spacing: 14) {
                    EngineMark(instance: entry, size: 32)
                    VStack(alignment: .leading, spacing: 6) {
                        Text(entry.label).font(.headline)
                        Text(entry.disabledReason ?? "已连接")
                            .font(.subheadline).foregroundStyle(entry.disabledReason == nil ? Palette.accentText : Palette.warning)
                    }
                }.padding(.vertical, 10)
                if let address = entry.account { LabeledContent("账号", value: address) }
                if let org = entry.snapshot?.account?.organization { LabeledContent("组织", value: org) }
                if let address = entry.url { Text(verbatim: address).font(.footnote).foregroundStyle(Palette.inkSecondary) }
                if let warning = entry.snapshot?.warning?.message { Text(warning).font(.footnote) }
                if direct {
                    Button("刷新模型列表", systemImage: "arrow.clockwise") { run("refresh-models") }
                    commandButton(.check, symbol: "antenna.radiowaves.left.and.right")
                }
            }
            if let result {
                Section {
                    Label(result, systemImage: problem ? "exclamationmark.circle" : "checkmark.circle")
                        .foregroundStyle(problem ? Palette.danger : Palette.accentText).font(.footnote)
                }
            }
            if direct {
                Section("账号") {
                    if entry.authentication != nil {
                        if entry.authentication?.method != "browser" {
                            NavigationLink {
                                SignInPanel(service: service, instance: entry)
                            } label: { Label(entry.snapshot?.authenticated == true ? "重新登录" : "登录账号", systemImage: "person.crop.circle") }
                        } else {
                            Text("请在运行 MausBot 的电脑登录，回到这里检查连接。").font(.footnote)
                        }
                        if entry.authentication?.signOut == true && entry.snapshot?.authenticated == true {
                            commandButton(.signOut)
                        }
                    }
                    if let provider = EngineCredential.forInstance(entry) {
                        NavigationLink {
                            CredentialEditor(service: service, provider: provider)
                        } label: { Label("修改 API 密钥", systemImage: "key") }
                    }
                    if entry.access == "custom" && entry.driverKind == "openai-compat", entry.url != nil {
                        NavigationLink {
                            EndpointEditor(service: service, selected: .constant(nil), editing: entry)
                        } label: { Label("修改地址与密钥", systemImage: "network") }
                    }
                }
            } else {
                Text("此连接不允许管理登录和密钥，请在运行 MausBot 的电脑上处理。")
                    .foregroundStyle(Palette.inkSecondary).font(.footnote)
            }
            if entry.install != nil || entry.snapshot?.version != nil || entry.snapshot?.update != nil {
                Section("运行环境") {
                    LabeledContent("CLI", value: entry.snapshot?.version ?? "暂不可用")
                    if let update = entry.snapshot?.update {
                        Text(update.message ?? update.title ?? "有可用更新").font(.footnote)
                    }
                    if entry.driverKind == "claudeAgent", entry.readOnly != true, entry.policy == nil,
                       entry.snapshot?.version != nil, direct || model.companion {
                        commandButton(.update)
                    } else if direct && entry.install?.server != nil && entry.snapshot?.update?.serverInstall != false {
                        commandButton(.install, title: entry.snapshot?.version == nil ? nil : "更新 CLI")
                    } else if entry.snapshot?.update != nil || entry.snapshot?.version == nil {
                        Text("请在主机上完成安装或更新，再检查版本。").font(.footnote).foregroundStyle(Palette.inkSecondary)
                    }
                }
            }
            Section {
                Button {
                    working = true
                    Task {
                        await service.load(model, refresh: true)
                        result = service.failed ?? "版本与账号信息已刷新。"
                        problem = service.failed != nil
                        working = false
                    }
                } label: { Label("检查版本与状态", systemImage: "arrow.clockwise") }
            }
        }
        .disabled(working || !model.online)
        .navigationTitle("账号与连接")
        .overlay { if working { ProgressView().padding(20).plate(19) } }
    }

    private func commandButton(_ cmd: Command, title: String? = nil, symbol: String? = nil) -> some View {
        let label = title ?? cmd.rawValue
        return Button(role: cmd == .signOut ? .destructive : nil) { command = cmd } label: {
            if let symbol { Label(label, systemImage: symbol) }
            else { Text(label) }
        }
        .confirmAction(label + "？", isPresented: $command.presenting(cmd), message: cmd.hint,
                       confirm: label, destructive: cmd == .signOut) {
            switch cmd {
            case .update: run("claude-update")
            case .install: run("install")
            case .signOut: run("auth/sign-out")
            case .check: run("check")
            }
        }
    }

    private func run(_ action: String) {
        guard !working else { return }
        working = true
        result = nil
        Task {
            defer { working = false }
            do {
                try await service.manage(entry, on: model, action: action)
                problem = false
                result = action == "check" ? "服务已回复。" : "操作完成，已刷新状态。"
            } catch {
                problem = true
                result = error.localizedDescription
            }
        }
    }
}
