import SwiftUI

struct BotForm: View {
    let peer: Peer?
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var about: String
    @State private var look: Glyph
    @State private var saving = false
    @State private var mood: Expression = .idle
    @State private var demonstration = 0
    @State private var compact = false
    @State private var previewHeight: CGFloat = 100
    private enum Field { case name, about }
    @FocusState private var typing: Field?
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var gesture: Task<Void, Never>?
    @State private var focusTransition: Task<Void, Never>?

    init(peer: Peer?) {
        self.peer = peer
        _name = State(initialValue: peer?.name ?? "")
        _about = State(initialValue: peer?.description ?? "")
        _look = State(initialValue: peer?.glyph ?? Glyph("clover", "blue"))
    }

    private var changed: Bool {
        guard let peer else { return true }
        return name.trimmed != peer.name || about.trimmed != (peer.description ?? "") || look != peer.glyph
    }

    private var validation: String? {
        if name.trimmed.utf16.count > 100 || name.trimmed.contains(where: \.isNewline) { return "名称请用一行，最多 100 个字符。" }
        if about.trimmed.utf16.count > 4_000 { return "介绍最多 4,000 个字符。" }
        return nil
    }

    var body: some View {
        VStack(spacing: 6) {
            SheetTitle(peer == nil ? "新建 Bot" : "Bot 资料", busy: saving)
            preview
            ScrollView {
                VStack(alignment: .leading, spacing: 11) {
                    TextField("Bot 名称", text: $name).textFieldStyle(.plain).focused($typing, equals: .name).fieldSurface()
                        .accessibilityIdentifier("bot-name")
                    TextField("简单介绍一下这个 Bot", text: $about, axis: .vertical)
                        .lineLimit(1...5).textFieldStyle(.plain).focused($typing, equals: .about).padding(.vertical, 10).fieldSurface()
                    if let validation { Text(validation).font(.footnote).foregroundStyle(Palette.danger) }
                    HomeLabel("形象")
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 44, maximum: 58), spacing: 6)], spacing: 6) {
                        ForEach(Palette.shapes, id: \.self) { shape in
                            Button {
                                look.shape = shape
                                animate()
                            } label: {
                                Avatar(glyph: Glyph(shape, look.ink), size: 39, animates: false)
                                    .frame(maxWidth: .infinity, minHeight: 48)
                                    .background(look.shape == shape ? Palette.inset : Color.clear, in: RoundedRectangle(cornerRadius: 13))
                                    .contentShape(Rectangle())
                            }
                            .accessibilityLabel(shapeName(shape)).accessibilityIdentifier("shape-" + shape)
                            .accessibilityAddTraits(look.shape == shape ? .isSelected : [])
                        }
                    }
                    HomeLabel("颜色")
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 44, maximum: 58), spacing: 6)], spacing: 1) {
                        ForEach(Palette.inks, id: \.self) { ink in
                            Button {
                                look.ink = ink
                                animate()
                            } label: {
                                Circle().fill(Glyph(look.shape, ink).color).frame(width: 29, height: 29)
                                    .padding(4).overlay(Circle().stroke(look.ink == ink ? Palette.ink : Color.clear, lineWidth: 1.5))
                                    .frame(width: 44, height: 44).contentShape(Circle())
                            }.accessibilityLabel(inkName(ink)).accessibilityIdentifier("ink-" + ink)
                                .accessibilityAddTraits(look.ink == ink ? .isSelected : [])
                        }
                    }
                }.padding(.horizontal, 20).padding(.bottom, 12)
            }.scrollDismissesKeyboard(.interactively)
            Button(action: save) {
                Text(saving ? "正在保存…" : (peer == nil ? "创建并开始对话" : "保存"))
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(InkButton()).padding(.horizontal, 20).padding(.bottom, 12)
            .disabled(!changed || saving || !model.online || name.trimmed.isEmpty || validation != nil)
            .accessibilityIdentifier("save-bot")
        }
        .animation(reduced ? nil : MausMotion.panel, value: compact)
        .sheetSurface().interactiveDismissDisabled(saving)
        .onChange(of: typing) { _, active in
            focusTransition?.cancel()
            if active != nil {
                compact = true
            } else {
                // Switching focus between the two fields passes through nil briefly; wait before expanding.
                focusTransition = Task {
                    try? await Task.sleep(for: .milliseconds(60))
                    if !Task.isCancelled && typing == nil { compact = false }
                }
            }
        }
        .onDisappear {
            gesture?.cancel()
            focusTransition?.cancel()
        }
    }

    private var preview: some View {
        let scale: CGFloat = compact ? 0.68 : 1
        return HStack(spacing: 16) {
            Button {
                let modes: [Expression] = [.happy, .thinking, .searching, .working, .speaking, .waiting]
                animate(modes[demonstration % modes.count])
                demonstration += 1
            } label: {
                Avatar(glyph: look, size: 88, state: mood)
                    .phaseAnimator([false, true], trigger: look) { view, accent in
                        view.scaleEffect(accent && !reduced ? 0.93 : 1)
                    } animation: { accent in
                        reduced ? nil : (accent ? .easeOut(duration: 0.08) : .spring(duration: 0.27, bounce: 0.2))
                    }
                    .padding(.vertical, 6)
            }.accessibilityLabel("预览形象动画").accessibilityValue(mood.label)
                .accessibilityIdentifier("profile-preview")
            Text(verbatim: "Hello, I'm \(name.nonempty ?? "Maus").")
                .font(.body).foregroundStyle(.white).lineLimit(1)
                .padding(.horizontal, 16).padding(.vertical, 13)
                .background { OutgoingSurface(colors: look.outgoingColors, tail: .leading) }
                .animation(reduced ? nil : MausMotion.message, value: look.ink)
                .accessibilityLabel("消息气泡预览").accessibilityValue(inkName(look.ink))
                .accessibilityIdentifier("bubble-preview")
        }
        .padding(.horizontal, 24)
        .fixedSize(horizontal: false, vertical: true)
        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { previewHeight = max(100, $0) }
        .scaleEffect(scale, anchor: .center)
        .frame(height: previewHeight * scale)
        .zIndex(1)
    }

    private func shapeName(_ shape: String) -> String {
        ["blob": "圆形", "cloud": "云朵", "square": "方块", "sparkle": "闪光", "clover": "四叶草", "heart": "爱心",
         "flower": "花朵", "teardrop": "水滴", "tablet": "胶囊", "wedge": "三角", "house": "小屋", "star": "星星",
         "hex": "六边形"][shape] ?? shape
    }

    private func inkName(_ ink: String) -> String {
        ["black": "黑色", "brown": "棕色", "red": "红色", "orange": "橙色", "amber": "琥珀色", "yellow": "黄色",
         "green": "绿色", "teal": "青色", "blue": "蓝色", "purple": "紫色", "pink": "粉色", "gray": "灰色"][ink] ?? ink
    }

    private func animate(_ expression: Expression = .happy) {
        typing = nil
        gesture?.cancel()
        mood = expression
        gesture = Task {
            try? await Task.sleep(for: .milliseconds(expression == .happy ? 920 : 1_800))
            if !Task.isCancelled { mood = .idle }
        }
    }

    private func save() {
        #if DEBUG || VERIFICATION
        if model.preview, let peer, let index = model.peers.firstIndex(where: { $0.id == peer.id }) {
            model.peers[index].name = name.trimmed
            model.peers[index].description = about.trimmed
            model.peers[index].mascotBody = look.value
            model.peers[index].color = look.botColor
            dismiss()
            return
        }
        #endif
        let values = ["name": name.trimmed, "description": about.trimmed]
        let lookFields = ["mascotBody": look.value, "color": look.botColor]
        saving = true
        Task {
            defer { saving = false }
            do {
                if let peer {
                    if name.trimmed != peer.name || about.trimmed != (peer.description ?? "") {
                        try await model.server.change(peer.route + "/profile", values, method: "PATCH")
                    }
                    if look != peer.glyph {
                        var appearance = ["mascotBody": look.value]
                        if look.ink != peer.glyph.ink { appearance["color"] = look.botColor }
                        try await model.server.change(peer.route, appearance, method: "PATCH")
                    }
                    try await model.refresh()
                } else {
                    let body: [String: any Sendable] = ["name": name.trimmed, "description": about.trimmed, "settings": lookFields]
                    let owner: Workspace.UpdatedOwner = try await model.server.post("bots", body)
                    guard let bot = owner.bot else { throw ClientError.invalidResponse }
                    model.install(bot)
                }
                dismiss()
            } catch {
                model.report(error)
                try? await model.refresh()
            }
        }
    }
}

struct RoomForm: View {
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var selected: Set<String> = []
    @State private var saving = false

    var body: some View {
        VStack(spacing: 8) {
            SheetTitle("新建群聊", busy: saving)
            TextField("群聊名称", text: $name).textFieldStyle(.plain).fieldSurface().padding(.horizontal, 20)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 3) {
                    HomeLabel("选择成员 · \(selected.count)")
                    ForEach(model.peers.filter { !$0.isGroup && $0.sidebarHidden != true }) { peer in
                        Button {
                            if !selected.insert(peer.id).inserted { selected.remove(peer.id) }
                        } label: {
                            PanelRow(peer: peer, title: peer.name, detail: peer.description) {
                                SelectionMark(selected: selected.contains(peer.id), inactive: Palette.inkTertiary)
                            }
                        }.accessibilityAddTraits(selected.contains(peer.id) ? .isSelected : [])
                    }
                }.padding(.horizontal, 10)
            }
            Text("默认由被 @ 提及的成员回复。").font(.footnote).foregroundStyle(Palette.inkSecondary)
            Button(action: create) {
                Text(saving ? "创建中…" : "创建群聊").frame(maxWidth: .infinity)
            }.buttonStyle(InkButton()).padding(.horizontal, 20).padding(.bottom, 12)
                .disabled(saving || !model.online || name.trimmed.isEmpty || selected.isEmpty)
        }.sheetSurface().interactiveDismissDisabled(saving)
    }

    private func create() {
        let request = RoomRequest(name: name.trimmed, memberIDs: model.peers.map(\.id).filter { selected.contains($0) })
        saving = true
        Task {
            defer { saving = false }
            do {
                let room = try await request.submit(on: model.server)
                model.install(room)
                dismiss()
            } catch { model.report(error) }
        }
    }
}
