import SwiftUI

private struct ServiceForm<Content: View>: View {
    let title: String
    let save: String
    let enabled: Bool
    let submit: @MainActor () async throws -> Void
    @ViewBuilder let content: () -> Content
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var working = false
    @State private var error: String?

    var body: some View {
        Form {
            content()
            Section {
                Button {
                    guard enabled, !working else { return }
                    working = true
                    error = nil
                    Task {
                        defer { working = false }
                        do { try await submit(); dismiss() }
                        catch ClientError.server(403, _) { error = "请在主机上管理此服务的凭据。" }
                        catch ClientError.server(409, _) { error = "此服务正在使用，或配置已更新。请刷新后重试。" }
                        catch { self.error = "无法保存，请检查权限、设置和网络连接。" }
                    }
                } label: {
                    HStack {
                        if working { ProgressView().controlSize(.small) }
                        Text(save).fontWeight(.semibold)
                    }.frame(maxWidth: .infinity, minHeight: 44)
                }.disabled(!enabled || !model.online || working)
                if let error { Text(error).foregroundStyle(Palette.danger).font(.footnote) }
            }
        }
        .disabled(working)
        .autocorrectionDisabled()
        #if os(iOS)
        .textInputAutocapitalization(.never)
        #endif
        .navigationTitle(title)
        .interactiveDismissDisabled(working)
    }
}

struct AddEngineAccount: View {
    let service: EngineService
    @Binding var selected: String?
    @Environment(Workspace.self) private var model
    @State private var name = ""
    @State private var provider = "claude"

    var body: some View {
        ServiceForm(title: "添加账号", save: "添加", enabled: (1...80).contains(name.trimmed.count), submit: {
            selected = try await service.add(on: model, path: provider + "-accounts", fields: ["displayName": name.trimmed])
        }) {
            Section {
                Picker("服务商", selection: $provider) {
                    Text("Claude").tag("claude")
                    Text("ChatGPT").tag("chatgpt")
                }
                TextField("显示名称", text: $name)
            } footer: { Text("添加后可从服务管理打开该账号并登录。") }
        }
    }
}

struct CredentialEditor: View {
    let service: EngineService
    let provider: EngineCredential?
    @Environment(Workspace.self) private var model
    @State private var choice = "openai"
    @State private var key = ""

    var body: some View {
        let target = provider ?? EngineCredential.providers.first { $0.id == choice }
        ServiceForm(title: "API 密钥", save: "保存到服务端",
                    enabled: key.nonempty != nil && key.utf8.count <= 4096 && target != nil, submit: {
            guard let target else { return }
            defer { key = "" }
            try await service.setKey(on: model, provider: target, secret: key)
        }) {
            Section {
                if let provider { LabeledContent("服务商", value: provider.label) }
                else {
                    Picker("服务商", selection: $choice) {
                        ForEach(EngineCredential.providers) { Text($0.label).tag($0.id) }
                    }.onChange(of: choice) { key = "" }
                }
                SecureField("输入新的 API 密钥", text: $key).privacySensitive()
            } footer: {
                Text("保存会替换此服务商的现有密钥，影响使用它的所有 Bot。密钥不会在手机上保留或回显。")
            }
        }.onDisappear { key = "" }
    }
}

struct EndpointEditor: View {
    let service: EngineService
    @Binding var selected: String?
    var editing: Engines.Instance?
    @Environment(Workspace.self) private var model
    @State private var draft = EngineEndpoint()

    var body: some View {
        ServiceForm(title: editing == nil ? "兼容服务" : "修改兼容服务", save: "保存", enabled: draft.valid, submit: {
            defer { draft.key = "" }
            if let editing {
                guard model.admin, !model.companion, let id = editing.configurableID, editing.readOnly != true else {
                    throw ClientError.server(403, "")
                }
                try await model.server.change("instances/" + id,
                                              ["url": draft.address.trimmed, "apiKey": draft.key.trimmed], method: "PATCH")
                await service.load(model, refresh: true)
            } else {
                selected = try await service.add(on: model, path: draft.kind.path, fields: draft.payload)
            }
        }) {
            Section {
                if editing == nil {
                    Picker("类型", selection: $draft.kind) {
                        ForEach(EngineEndpoint.Kind.allCases) { Text($0.rawValue).tag($0) }
                    }.onChange(of: draft.kind) { draft.key = ""; draft.model = "" }
                    TextField("显示名称", text: $draft.name)
                } else { Text(draft.name) }
                TextField("服务地址", text: $draft.address)
                    #if os(iOS)
                    .keyboardType(.URL)
                    #endif
                if !draft.kind.local { SecureField("新的 API 密钥", text: $draft.key).privacySensitive() }
                if draft.kind.overridesModel { TextField("模型 ID（可选）", text: $draft.model) }
            } footer: {
                Text(draft.kind.local ? "请输入运行 MausBot 的电脑可访问的地址。" : "密钥将用于访问填写的服务。修改地址时请重新输入密钥。")
            }
        }
        .onAppear {
            if let editing {
                draft.name = editing.label
                draft.address = editing.url ?? ""
            }
        }
        .onDisappear { draft.key = "" }
    }
}

struct SignInPanel: View {
    let service: EngineService
    let instance: Engines.Instance
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var flow: ProviderAccess?
    @State private var code = ""
    @State private var working = false
    @State private var error: String?
    @State private var attempt = 0

    var body: some View {
        List {
            Section {
                Text(instance.label).font(.title2.bold()).padding(.vertical, 6)
                if let flow, flow.pending {
                    if flow.phase == "verifying" {
                        Label("正在等待服务商确认…", systemImage: "hourglass")
                    } else {
                        if let link = flow.address(for: instance.driverKind) {
                            Link(destination: link) {
                                Label("在 \(link.host ?? "服务商网站") 登录", systemImage: "safari")
                            }.privacySensitive()
                        } else {
                            Text("此登录方式需要在运行 MausBot 的主机上完成。")
                        }
                        if let token = flow.userCode?.nonempty {
                            Text("仅在服务商的授权页面输入此代码。").font(.footnote).foregroundStyle(Palette.inkSecondary)
                            Text(token).font(.title2.monospaced()).textSelection(.enabled).privacySensitive()
                        }
                        if ["paste-code", "callback-url"].contains(instance.authentication?.method ?? "") {
                            SecureField("粘贴授权码或回调地址", text: $code).privacySensitive().autocorrectionDisabled()
                            Button("验证") { finish(cancel: false) }.disabled(code.nonempty == nil)
                        }
                    }
                    if let expiry = flow.expiresAt, let moment = ISO8601DateFormatter().date(from: expiry) {
                        Text("授权到期 " + MessageStamp.string(moment)).font(.footnote).foregroundStyle(Palette.inkSecondary)
                    }
                    Button("取消登录", role: .cancel) { finish(cancel: true) }
                } else if flow?.phase == "succeeded" {
                    Label("登录成功", systemImage: "checkmark.circle")
                    Button("返回账号") { dismiss() }
                } else {
                    if let message = flow?.message { Text(message).font(.callout) }
                    Button("开始登录") { begin() }
                }
                if let error {
                    Text(error).foregroundStyle(Palette.danger).font(.footnote)
                    if flow?.pending == true { Button("重新检查") { self.error = nil; attempt += 1 } }
                }
            }
        }
        .navigationTitle("登录")
        .disabled(working)
        .task(id: attempt) { await poll() }
        .onDisappear {
            code = ""
            guard let flow, flow.pending, let id = flow.flowId else { return }
            Task { try? await service.finishAuth(instance, flow: id, code: nil, on: model) }
        }
    }

    private func begin() {
        working = true
        error = nil
        Task {
            defer { working = false }
            do {
                flow = try await service.startAuth(instance, on: model)
                if flow?.phase == "succeeded" { await service.load(model, refresh: true) }
                else { attempt += 1 }
            } catch { self.error = "无法从此设备开始登录，请在运行 MausBot 的电脑上继续。" }
        }
    }

    private func poll() async {
        guard let id = flow?.flowId else { return }
        do {
            while flow?.pending == true && flow?.flowId == id {
                try await Task.sleep(for: .seconds(2))
                let next = try await service.status(instance, flow: id, on: model)
                guard !Task.isCancelled, flow?.flowId == id else { return }
                flow = next
                if next.phase == "succeeded" { await service.load(model, refresh: true) }
            }
        } catch { if !Task.isCancelled && flow?.flowId == id { self.error = "无法获取授权状态，请重试。" } }
    }

    private func finish(cancel: Bool) {
        guard let id = flow?.flowId, !working else { return }
        working = true
        error = nil
        Task {
            defer { working = false; code = "" }
            do {
                try await service.finishAuth(instance, flow: id, code: cancel ? nil : code, on: model)
                if cancel { flow = nil }
                else { flow?.phase = "verifying"; attempt += 1 }
            } catch { self.error = "未能完成授权，请检查授权状态。" }
        }
    }
}
