import SwiftUI

struct ModelView: View {
    let peer: Peer
    @Environment(Workspace.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var service = EngineService()
    @State private var instanceID: String?
    @State private var query = ""
    @State private var all = false
    @State private var saving: ModelChoice?
    @State private var needsApproval: String?
    @State private var failure: String?
    @State private var showReasoning = true
    @FocusState private var searching: Bool

    private var owner: Peer { model.peers.first { $0.id == peer.id } ?? peer }
    private var choice: ModelChoice? { owner.modelSelection }
    private var catalog: [Engines.Instance] { model.engines?.instances ?? [] }
    private var busy: Bool { model.working || owner.active }
    private var instance: Engines.Instance? {
        catalog.first { $0.id == (busy ? choice?.instanceId : instanceID ?? choice?.instanceId) } ??
            catalog.first { $0.id == choice?.instanceId } ?? catalog.first
    }
    private var selectedProvider: Binding<String?> {
        Binding(get: { instance?.id }, set: { id in
            withAnimation(reduced ? nil : MausMotion.panel) {
                instanceID = id
                query = ""
                all = false
                showReasoning = true
            }
        })
    }

    var body: some View {
        ToolStack(title: "模型", peer: owner) {
            VStack(spacing: 0) {
                HStack(spacing: 8) {
                    EngineMark(selection: choice, size: 16)
                    Text(currentLabel).font(.subheadline.weight(.medium))
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Text(busy ? "下轮生效" : "所有新旧对话")
                        .font(.caption).foregroundStyle(Palette.inkSecondary).fixedSize()
                }.padding(.horizontal, 20).padding(.vertical, 9)
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 14) {
                        if model.admin || model.companion {
                            if !catalog.isEmpty && !busy {
                                ModelAccounts(service: service, selection: selectedProvider, all: catalog)
                                providers
                            }
                            if let failure = service.failed {
                                Button { Task { await service.load(model, refresh: true) } } label: {
                                    Label(failure + "  重试", systemImage: "arrow.clockwise")
                                        .font(.footnote).foregroundStyle(Palette.warning).frame(minHeight: 44)
                                }
                            }
                            if let instance {
                                if busy {
                                    Text("当前任务继续使用原设置，只能调整下一轮的推理强度。")
                                        .font(.footnote).foregroundStyle(Palette.inkSecondary)
                                }
                                if let current = choice, current.instanceId == instance.id {
                                    reasoning(instance, current: current)
                                }
                                if !busy { options(instance) }
                            } else if service.loading {
                                ProgressView("正在获取模型…").frame(maxWidth: .infinity).padding(40)
                            } else {
                                Text("尚无可用模型。").foregroundStyle(Palette.inkSecondary)
                            }
                        } else {
                            Label("当前账号没有切换模型的权限。", systemImage: "lock")
                                .font(.callout).foregroundStyle(Palette.inkSecondary).toolCard()
                        }
                    }.padding(.horizontal, 16).padding(.top, 7).padding(.bottom, 24)
                }
                .scrollDismissesKeyboard(.interactively)
                .refreshable { await service.load(model, refresh: true) }
            }
            .background(Palette.app)
        }
        .interactiveDismissDisabled(saving != nil)
        .task { await service.load(model) }
        .alert("未能切换模型", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("好", role: .cancel) {}
        } message: { Text(failure ?? "") }
    }

    private var currentLabel: String {
        guard let choice else { return "使用默认模型" }
        let option = catalog.first { $0.id == choice.instanceId }?.models?.options.first { $0.id == choice.model }
        return option?.label ?? choice.model
    }

    private var providers: some View {
        HStack(spacing: 10) {
            NavigationLink {
                EngineList(service: service, selected: selectedProvider)
            } label: {
                HStack(spacing: 10) {
                    EngineMark(instance: instance, size: 22)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(verbatim: instance?.label ?? "服务商").font(.body.weight(.medium))
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(minHeight: 22).padding(.trailing, 3)
                        Text(instance?.account ?? instance?.disabledReason ?? instance?.section ?? "选择账号")
                            .font(.caption).foregroundStyle(Palette.inkSecondary)
                            .fixedSize(horizontal: false, vertical: true).frame(minHeight: 16).padding(.trailing, 3)
                    }.multilineTextAlignment(.leading)
                    Spacer()
                    Image(systemName: "chevron.up.chevron.down").font(.caption.bold()).foregroundStyle(Palette.inkSecondary)
                }.padding(.horizontal, 14).frame(minHeight: 60).contentShape(Rectangle())
            }
            .accessibilityIdentifier("model-provider").plate(18, interactive: true)
            NavigationLink {
                EngineManagement(service: service, selected: selectedProvider)
            } label: {
                Image(systemName: "slider.horizontal.3").frame(width: 46, height: 46).contentShape(Circle())
            }.plate(23, interactive: true).accessibilityLabel("管理服务商与账号").accessibilityIdentifier("manage-engines")
        }.disabled(saving != nil)
    }

    @ViewBuilder private func options(_ engine: Engines.Instance) -> some View {
        if let note = engine.disabledReason {
            Text(note).font(.footnote).foregroundStyle(Palette.warning).fixedSize(horizontal: false, vertical: true)
        }
        if let notice = engine.snapshot?.warning?.message?.nonempty {
            Text(notice).font(.footnote).foregroundStyle(Palette.inkSecondary)
        }
        let items = engine.items(current: choice, query: query, all: all)
        let total = engine.items(current: choice, query: "", all: true).count
        HStack(spacing: 9) {
            Image(systemName: "magnifyingglass").foregroundStyle(Palette.inkSecondary)
            TextField(engine.driverKind == "opencodeGo" ? "搜索或输入 provider/model" : "搜索模型", text: $query)
                .autocorrectionDisabled().textFieldStyle(.plain).focused($searching)
                .accessibilityIdentifier("model-search")
                #if os(iOS)
                .textInputAutocapitalization(.never)
                #endif
            if !query.isEmpty {
                IconButton("xmark.circle.fill", "清除搜索", size: 16) { query = "" }
            }
        }.padding(.leading, 14).padding(.trailing, query.isEmpty ? 14 : 0)
        .frame(minHeight: 46).background(Palette.inset, in: Capsule())
        HStack {
            Text(query.nonempty == nil ? (all || items.count == total ? "可选模型" : "推荐模型") : "搜索结果")
                .font(.footnote.weight(.medium)).foregroundStyle(Palette.inkSecondary)
            Spacer()
            Text("\(items.count) / \(total)").font(.caption).monospacedDigit().foregroundStyle(Palette.inkSecondary)
        }.padding(.horizontal, 5)
        if items.isEmpty {
            Label(query.isEmpty ? "暂无可用模型，请在账号中刷新。" : "没有匹配的模型。", systemImage: "magnifyingglass")
                .font(.callout).foregroundStyle(Palette.inkSecondary).toolCard()
        }
        LazyVStack(spacing: 0) {
            ForEach(items) { item in
                optionRow(engine, item)
                if item.id != items.last?.id { Divider().padding(.leading, 15) }
            }
            if !all && query.trimmed.isEmpty && total > items.count {
                Divider()
                Button {
                    withAnimation(reduced ? nil : MausMotion.panel) { all = true }
                } label: {
                    Label("显示全部 \(total) 个模型", systemImage: "chevron.down")
                        .font(.subheadline.weight(.medium)).foregroundStyle(Palette.accentText)
                        .frame(maxWidth: .infinity, minHeight: 48)
                }.accessibilityIdentifier("all-models")
            }
        }.background(Palette.panel, in: RoundedRectangle(cornerRadius: 19, style: .continuous))
        NavigationLink {
            EngineDetails(service: service, instance: engine)
        } label: {
            ToolRow(symbol: "person.crop.circle", title: "账号与连接", subtitle: engine.snapshot?.version.map { "CLI · " + $0 })
        }.accessibilityIdentifier("engine-settings")
    }

    private func optionRow(_ engine: Engines.Instance, _ item: ModelItem) -> some View {
        let checked = choice?.instanceId == engine.id && item.matches(choice)
        let option = item.option
        let note = option.orgBlocked == true ? "已被组织禁用" : option.needsCliUpdate.map { "需更新 CLI 至 " + $0 }
        let proposed = engine.pick(item, current: choice)
        return choiceButton(proposed, provider: engine, anchor: "model-" + item.id) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: item.title).font(.body.weight(checked ? .semibold : .regular))
                        .fixedSize(horizontal: false, vertical: true).multilineTextAlignment(.leading)
                    HStack(spacing: 7) {
                        if engine.models?.default == option.id { Text("默认") }
                        if option.loaded == true { Label("已载入", systemImage: "bolt.fill") }
                        if option.custom == true { Text("自定义") }
                        if let provider = option.provider { Text(verbatim: provider) }
                        if let note { Text(note).foregroundStyle(Palette.warning) }
                    }.font(.caption).foregroundStyle(Palette.inkSecondary)
                }.frame(maxWidth: .infinity, alignment: .leading)
                if saving?.model == item.option.id { ProgressView().controlSize(.small) }
                else if checked {
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(Palette.accentText)
                        .font(.title3).transition(reduced ? .identity : .scale.combined(with: .opacity))
                }
            }.padding(.horizontal, 15).padding(.vertical, 10).frame(minHeight: 51).contentShape(Rectangle())
        }
        .accessibilityAddTraits(checked ? .isSelected : [])
        .disabled(saving != nil || !model.online || note != nil || engine.disabledReason != nil)
    }

    @ViewBuilder private func reasoning(_ instance: Engines.Instance, current: ModelChoice) -> some View {
        let variants = instance.variants(for: current, reported: model.modelSessions[model.thread])
        let levels = instance.capabilities?.modelVariants == true ? variants?.options ?? [] :
            (instance.capabilities?.effortLevels ?? []).map { Engines.Instance.Option.Variant(id: $0, label: $0) }
        let active = instance.capabilities?.modelVariants == true ? current.variant : current.effort
        if !levels.isEmpty || active != nil {
            VStack(spacing: 0) {
                Button {
                    withAnimation(reduced ? nil : MausMotion.panel) { showReasoning.toggle() }
                } label: {
                    HStack(spacing: 10) {
                        Label("推理强度", systemImage: "brain").font(.subheadline.weight(.medium))
                        Spacer()
                        let actual = active ?? variants?.currentValue
                        Text(actual.map { levelLabel($0, options: levels) } ?? "默认")
                            .foregroundStyle(Palette.inkSecondary).font(.subheadline)
                        Image(systemName: "chevron.right").font(.caption.bold())
                            .rotationEffect(.degrees(showReasoning ? 90 : 0))
                    }.frame(minHeight: 46).contentShape(Rectangle())
                }.accessibilityIdentifier("model-reasoning")
                if showReasoning {
                    let choices = HStack(spacing: 6) {
                        level(nil, active: active, title: "默认", current: current, engine: instance)
                        ForEach(levels) { value in
                            level(value.id, active: active, title: levelLabel(value.id, options: levels), current: current, engine: instance)
                        }
                    }
                    ViewThatFits(in: .horizontal) {
                        choices
                        ScrollView(.horizontal) { choices }.scrollIndicators(.hidden)
                    }
                    .padding(.bottom, 8)
                    if let active, !levels.contains(where: { $0.id == active }) {
                        Text("当前档位已不可用，请重新选择。").font(.caption).foregroundStyle(Palette.warning).padding(.bottom, 10)
                    }
                }
            }.padding(.horizontal, 14).background(Palette.panel, in: RoundedRectangle(cornerRadius: 19))
        } else if busy {
            Text("当前模型没有可调整的推理档位。").font(.subheadline).toolCard()
        }
    }

    private func levelLabel(_ id: String, options: [Engines.Instance.Option.Variant]) -> String {
        let names = ["off": "关闭", "on": "开启", "none": "无", "minimal": "最低", "low": "低", "medium": "中",
                     "high": "高", "xhigh": "更高", "max": "最高", "default": "引擎默认"]
        return names[id] ?? options.first { $0.id == id }?.label ?? id
    }

    private func level(_ id: String?, active: String?, title: String, current: ModelChoice, engine: Engines.Instance) -> some View {
        var updated = current
        let variant = engine.capabilities?.modelVariants == true
        updated.variant = variant ? id : nil
        updated.effort = variant ? nil : id
        return choiceButton(updated, provider: engine, anchor: "level-" + (id ?? "automatic")) {
            Text(title).font(.subheadline.weight(.medium)).fixedSize()
                .padding(.horizontal, 10).frame(minWidth: 48, maxWidth: .infinity, minHeight: 35)
                .background(id == active ? Palette.ink : Palette.inset, in: Capsule())
                .foregroundStyle(id == active ? Palette.app : Palette.ink)
                .frame(minHeight: 44).contentShape(Rectangle())
        }
        .disabled(saving != nil || !model.online || engine.policy != nil)
        .accessibilityAddTraits(id == active ? .isSelected : [])
    }

    private func choiceButton<Label: View>(_ proposed: ModelChoice, provider: Engines.Instance, anchor: String,
                                           @ViewBuilder label: () -> Label) -> some View {
        Button {
            guard saving == nil else { return }
            searching = false
            if choice == proposed {
                withAnimation(reduced ? nil : MausMotion.panel) { showReasoning = true }
            } else if model.engines?.needsAsk(owner, movingTo: provider) == true {
                needsApproval = anchor
            } else { apply(proposed) }
        } label: { label() }
        .accessibilityIdentifier(anchor)
        .confirmAction("切换并改为每次询问？", isPresented: $needsApproval.presenting(anchor),
                       message: "\(owner.name) 的部分对话使用了目标模型不支持的权限。继续将改为 Ask，并为这个 Bot 的所有对话切换模型。",
                       confirm: "切换并设为 Ask") { apply(proposed, reset: true) }
    }

    private func apply(_ proposed: ModelChoice, reset: Bool = false) {
        guard saving == nil else { return }
        saving = proposed
        Task {
            defer { saving = nil }
            do {
                try await model.changeModel(owner, to: proposed, resetApproval: reset)
                withAnimation(reduced ? nil : MausMotion.panel) { showReasoning = true }
            } catch {
                failure = error.localizedDescription
                model.report(error)
            }
        }
    }
}

struct EngineMark: View {
    var selection: ModelChoice?
    var instance: Engines.Instance?
    var size: CGFloat = 20
    @Environment(Workspace.self) private var model
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let provider = instance ?? model.engines?.instances.first { $0.id == selection?.instanceId }
        Group {
            if case let .custom(image) = provider?.icon {
                Image(decorative: image, scale: 1).resizable().scaledToFill()
                    .frame(width: size, height: size).clipShape(RoundedRectangle(cornerRadius: size * 0.22))
            } else if let name = WebDesign.providerMark(instance: provider, selection: selection) {
                mark(name).renderingMode(WebDesign.originalMarks.contains(name) ? .original : .template)
                    .resizable().scaledToFit().foregroundStyle(Palette.ink)
            } else if let initial = (provider?.label ?? selection?.instanceId)?.first {
                Text(verbatim: String(initial).uppercased()).font(.system(size: size * 0.72, weight: .semibold))
                    .foregroundStyle(Palette.inkSecondary)
            } else {
                Image(systemName: "cpu").font(.system(size: size * 0.9))
            }
        }.frame(width: size, height: size)
    }

    private func mark(_ name: String) -> Image {
        #if os(macOS)
        let folder = "MausBot/Resources/Images.xcassets/Mark" + name + ".imageset/"
        let dark = scheme == .dark ? NSImage(contentsOfFile: folder + "mark-dark.svg") : nil
        return Image(nsImage: dark ?? NSImage(contentsOfFile: folder + "mark.svg") ?? NSImage())
        #elseif targetEnvironment(macCatalyst) && VERIFICATION
        let dark = scheme == .dark ? Bundle.main.path(forResource: "Mark" + name + "-dark", ofType: "png") : nil
        guard let path = dark ?? Bundle.main.path(forResource: "Mark" + name, ofType: "png"),
              let image = UIImage(contentsOfFile: path) else { preconditionFailure("Missing " + name + " in the QA bundle") }
        return Image(uiImage: image)
        #else
        return Image("Mark" + name)
        #endif
    }
}
