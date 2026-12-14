import SwiftUI

struct ModelView: View {
    let peer: Peer
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var query = ""
    @State private var chosen: ModelChoice?
    @State private var failure: String?
    @State private var attempt = 0

    init(peer: Peer) {
        self.peer = peer
        _chosen = State(initialValue: peer.modelSelection)
    }

    private var original: ModelChoice? { (model.peers.first { $0.id == peer.id } ?? peer).modelSelection }
    private var engines: [Engines.Instance] { model.engines?.instances ?? [] }
    private var instance: Engines.Instance? { engines.first { $0.instanceId == chosen?.instanceId } }
    private var option: Engines.Instance.Menu.Option? { instance?.models?.options.first { $0.id == chosen?.model } }
    private var updating: Bool { model.updating.contains("model") }
    private var title: String {
        guard let original else { return "跟随默认模型" }
        let current = engines.first { $0.id == original.instanceId }
        return current?.models?.options.first { $0.id == original.model }?.label ?? original.model
    }
    private var results: [Engines.Instance] {
        let needle = query.trimmed
        return engines.compactMap { entry in
            var matches = entry
            if !needle.isEmpty, !(entry.displayName ?? entry.id).localizedCaseInsensitiveContains(needle) {
                matches.models?.options = (entry.models?.options ?? []).filter {
                    $0.label.localizedCaseInsensitiveContains(needle) || $0.id.localizedCaseInsensitiveContains(needle)
                }
            }
            return matches.models?.options.isEmpty == false ? matches : nil
        }
    }

    var body: some View {
        VStack(spacing: 8) {
            SheetTitle("模型", busy: updating)
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 9) {
                    EngineMark(selection: original)
                    Text(title).font(.headline).lineLimit(2)
                    Text("当前").font(.caption).foregroundStyle(Palette.inkSecondary)
                        .padding(.horizontal, 8).padding(.vertical, 4)
                        .background(Palette.inset, in: Capsule()).fixedSize()
                }
                Text(model.working ? "等本轮结束后即可切换。" : "切换会应用到 \(peer.name) 的全部对话，包括已有对话。")
                    .font(.footnote).foregroundStyle(Palette.inkSecondary)
            }.frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20)
            if model.admin || model.companion {
                if engines.contains(where: { $0.models?.options.isEmpty == false }) {
                    PanelFilter(title: "查找模型", value: $query).padding(.top, 5)
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 0) {
                            let matches = results
                            if matches.isEmpty {
                                BlankSlate(symbol: "magnifyingglass", title: "没找到匹配的模型", hint: "换个模型名或服务商试试。")
                            }
                            ForEach(matches) { engine in
                                HomeLabel(engine.displayName ?? engine.id)
                                ForEach(engine.models?.options ?? []) { item in optionRow(engine, item) }
                            }
                        }.padding(.horizontal, 10)
                    }.scrollDismissesKeyboard(.interactively)
                    if let choice = chosen {
                        VStack(spacing: 8) {
                            if let variants = option?.variants, !variants.isEmpty {
                                Menu {
                                    ForEach(variants) { variant in
                                        Button(variant.label) { chosen?.variant = variant.id; chosen?.effort = nil }
                                    }
                                } label: {
                                    Label(variants.first { $0.id == choice.variant }?.label ?? "默认", systemImage: "slider.horizontal.3")
                                }
                            } else if let efforts = instance?.capabilities?.effortLevels, !efforts.isEmpty {
                                Menu {
                                    Button("默认") { chosen?.effort = nil }
                                    ForEach(efforts, id: \.self) { level in
                                        Button(level) { chosen?.effort = level; chosen?.variant = nil }
                                    }
                                } label: {
                                    Label(choice.effort ?? "默认", systemImage: "slider.horizontal.3")
                                }
                            }
                            Button {
                                Task {
                                    do {
                                        try await model.changeModel(peer, to: choice)
                                        dismiss()
                                    } catch { model.report(error) }
                                }
                            } label: {
                                Text(updating ? "正在切换…" : "应用到全部对话").frame(maxWidth: .infinity)
                            }.buttonStyle(InkButton())
                                .accessibilityIdentifier("apply-model")
                                .disabled(updating || !model.online || model.working || original == choice ||
                                          option == nil || option?.needsCliUpdate != nil || option?.orgBlocked == true)
                        }.padding(.horizontal, 20).padding(.bottom, 12)
                            .transition(reduced ? .identity : .lift)
                    }
                } else if let failure {
                    BlankSlate(symbol: "cpu", title: "无法加载模型", hint: failure)
                    Button("重试") { attempt += 1 }.buttonStyle(InkButton())
                }
                else if model.engines == nil { ProgressView().padding() }
                else { BlankSlate(symbol: "cpu", title: "没有可用的模型") }
            } else {
                BlankSlate(symbol: "lock", title: "此设备只能查看当前模型", hint: "模型管理需要电脑端授权。")
            }
        }
        .animation(reduced ? nil : MausMotion.menu, value: chosen)
        .sensoryFeedback(.selection, trigger: chosen)
        .sheetSurface().interactiveDismissDisabled(updating)
        .task(id: attempt) {
            guard model.admin || model.companion, model.engines == nil else { return }
            failure = nil
            do { model.engines = try await model.server.get("instances") as Engines }
            catch { failure = error.localizedDescription }
        }
    }

    private func optionRow(_ engine: Engines.Instance, _ item: Engines.Instance.Menu.Option) -> some View {
        let active = chosen?.instanceId == engine.id && chosen?.model == item.id
        let hint = item.orgBlocked == true ? "已被组织禁用" : item.needsCliUpdate.map { "需先更新到 " + $0 }
        return Button {
            var next = ModelChoice(instanceId: engine.id, model: item.id)
            if original?.instanceId == engine.id {
                if original?.model == item.id { next.variant = original?.variant }
                if item.variants?.isEmpty != false { next.effort = original?.effort }
            }
            if next.variant == nil { next.variant = item.variants?.first?.id }
            chosen = next
        } label: {
            PanelRow(title: item.label, detail: hint) {
                if active {
                    Image(systemName: "checkmark").foregroundStyle(Palette.accentText)
                        .transition(reduced ? .identity : .appear(from: .center))
                        .accessibilityHidden(true)
                }
            }
            .background(Palette.accent.opacity(active ? 0.09 : 0), in: RoundedRectangle(cornerRadius: 14))
        }
        .accessibilityIdentifier("model-" + item.id)
        .disabled(hint != nil || updating).accessibilityAddTraits(active ? .isSelected : [])
    }
}

struct EngineMark: View {
    let selection: ModelChoice?
    var size: CGFloat = 20
    @Environment(Workspace.self) private var model

    private var icon: String? {
        guard let id = selection?.instanceId else { return nil }
        let kind = model.engines?.instances.first { $0.id == id }?.driverKind ?? id
        switch kind {
        case "claude", "claudeAgent": return "Claude"
        case "grok", "grokAgent": return "Grok"
        case "codex": return "Codex"
        default: return nil
        }
    }

    var body: some View {
        if let icon {
            mark(icon).renderingMode(.template).resizable().scaledToFit()
                .frame(width: size, height: size)
                .foregroundStyle(icon == "Claude" ? Color(rgba: 0xD97757FF) : Palette.ink)
        } else { Image(systemName: "cpu").font(.system(size: size * 0.9)) }
    }

    private func mark(_ name: String) -> Image {
        #if os(macOS)
        let path = "MausBot/Resources/Images.xcassets/Mark" + name + ".imageset/mark.svg"
        return Image(nsImage: NSImage(contentsOfFile: path) ?? NSImage())
        #elseif targetEnvironment(macCatalyst) && VERIFICATION
        guard let path = Bundle.main.path(forResource: "Mark" + name, ofType: "png"),
              let image = UIImage(contentsOfFile: path) else { preconditionFailure("Missing " + name + " in the QA bundle") }
        return Image(uiImage: image)
        #else
        return Image("Mark" + name)
        #endif
    }
}
