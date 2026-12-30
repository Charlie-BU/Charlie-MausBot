import SwiftUI
import UniformTypeIdentifiers
#if os(iOS)
import PhotosUI
import AVFoundation
#endif

struct Composer: View {
    let peer: Peer
    let height: CGFloat
    let toolbarHidden: Bool
    @State private var details = false
    @State private var detailID: String?
    @Environment(Workspace.self) private var model
    @Environment(Navigation.self) private var navigation
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.scenePhase) private var phase
    @State private var calling = false
    @State private var tall = false
    @State private var fieldHeight: CGFloat = 0
    @Namespace private var editorSpace
    @State private var expanded = false
    @State private var session = EditorSession()
    @State private var skills: [SkillMenu.Skill] = []
    @State private var showPaste = false
    @State private var pickFiles = false
    @State private var importingFor = ""
    @State private var queuePrompt: QueueAction?
    #if os(iOS)
    @State private var pickPhotos = false
    @State private var photos: [PhotosPickerItem] = []
    @State private var camera = false
    #endif

    // A chat may be detached from the window during the drawer animation.
    // Keep focus with the navigation state so reopening cannot replay a request.
    private var focused: Bool {
        get { !model.listVisible && navigation.focusedComposer == model.thread }
        nonmutating set { navigation.focusedComposer = newValue && !model.listVisible ? model.thread : nil }
    }

    private var editorFocus: Binding<Bool> {
        let owner = model.thread
        return Binding(get: { model.thread == owner && focused }, set: {
            if model.thread == owner { focused = $0 }
        })
    }

    private var picking: Bool {
        #if os(iOS)
        if pickPhotos || camera { return true }
        #endif
        return pickFiles || queuePrompt != nil || details || expanded
    }

    private var hasFiles: Bool {
        model.draft.citations?.isEmpty == false || !model.draft.files.isEmpty ||
            (model.uploading[model.thread] ?? 0) > 0 || !model.pendingUploads(in: model.thread).isEmpty
    }
    private var spacious: Bool { tall }
    private var reference: String? { model.draft.editID ?? model.draft.replyID }
    private var compact: Bool {
        let rows = QueuedMessages.rows(count: model.queue.count, group: peer.isGroup) +
            (navigation.reader.message == nil ? 0 : 1) + (reference == nil ? 0 : 1) +
            (hasFiles ? 1 : 0) + (model.displayed.openCards.isEmpty ? 0 : 1)
        return height < 460 || height < CGFloat(330 + 54 * rows)
    }
    private var short: Bool { height < 310 }
    private var lines: Int {
        if height < 252 { return 1 }
        if short { return 2 }
        if height < 375 { return 3 }
        return compact ? 4 : 6
    }
    private var caret: String.Index? { session.caret(in: model.draft) }
    private var token: MentionQuery? {
        guard let caret else { return nil }
        return MentionQuery(model.draft.text, caret: caret)
    }
    private var slash: SlashQuery? {
        guard model.draft.editID == nil, let caret else { return nil }
        return SlashQuery(model.draft.text, caret: caret)
    }
    private var skillsThread: String? {
        slash != nil && !peer.isGroup && model.hasLiveServer && (model.admin || model.companion) ? model.thread : nil
    }
    private var members: [Peer] {
        model.peers.filter { !$0.isGroup && (peer.memberIds?.contains($0.id) ?? ($0.id != peer.id && $0.sidebarHidden != true)) }
    }

    private func expand() {
        focused = false
        navigation.reader.stop()
        expanded = true
    }

    private func pick(_ member: Peer) {
        guard let query = token else { return }
        var draft = model.draft
        guard let cursor = draft.pick(member, for: query) else {
            model.notice = "每条消息最多提及 20 个 Bot。"
            return
        }
        session.change(draft, in: model, to: cursor)
        navigation.typed.note()
        focused = true
    }

    private struct Tray: Equatable {
        var compact: Bool
        var reading: Bool
        var request: String?
        var reference: String?
        var files: Int
        var uploading: Bool
        var queued: Int
        var suggestion: Bool
        var paste: Bool
    }

    private var tray: Tray {
        Tray(compact: compact, reading: navigation.reader.message != nil, request: model.displayed.openCards.first?.id,
             reference: reference,
             files: model.draft.files.count + (model.draft.citations?.count ?? 0) + model.pendingUploads(in: model.thread).count,
             uploading: model.uploading[model.thread] != nil,
             queued: details ? 0 : model.queue.count,
             suggestion: slash != nil || token != nil || model.draft.goal(for: peer) != nil,
             paste: showPaste && focused && !model.draft.ready)
    }

    private var insertion: AnyTransition { reduced ? .identity : .lift }

    var body: some View {
        mediaPicker
            .accessibilityHidden(expanded || details)
            .task(id: skillsThread) {
                skills = []
                guard let id = skillsThread else { return }
                let result: SkillMenu? = try? await model.server.get(peer.route + "/skills", ["threadId": id])
                guard !Task.isCancelled, skillsThread == id else { return }
                skills = result?.enabled ?? []
            }
            #if os(iOS)
            .fullScreenCover(isPresented: $calling) {
                LiveCallView(peer: peer, thread: model.thread).environment(model)
            }
            #endif
            .sheet(isPresented: $expanded, onDismiss: {
                guard let id = session.pendingReply else { return }
                session.pendingReply = nil
                if model.draft.replyID == id { model.reload(message: id) }
            }) {
                DraftEditor(thread: model.thread, peer: peer, members: members, session: session)
                    .environment(model).environment(navigation)
                    .presentationDetents([.large])
                    .zoomSheet(from: reduced ? nil : SheetOrigin(space: editorSpace))
                    #if os(macOS)
                    .frame(minWidth: 320, idealWidth: 395, minHeight: 340, idealHeight: 618)
                    #endif
            }
            .sheet(isPresented: $details, onDismiss: { detailID = nil }) {
                ComposerDetails(peer: peer, hasFiles: hasFiles, detailID: detailID) {
                    if hasFiles { DraftFiles() }
                }
                .environment(model).environment(navigation)
                .onChange(of: !hasFiles && model.queue.isEmpty) { if !hasFiles && model.queue.isEmpty { details = false } }
            }
    }

    @ViewBuilder private var contextRow: some View {
        let pending = model.displayed.openCards.first
        if pending != nil || model.draft.editID != nil || !model.queue.isEmpty {
            ViewThatFits(in: .horizontal) {
                contextActions(pending, symbolsOnly: false).fixedSize()
                ScrollView(.horizontal) {
                    contextActions(pending, symbolsOnly: true)
                }.scrollIndicators(.hidden).scrollClipDisabled()
            }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func contextActions(_ pending: Message?, symbolsOnly: Bool) -> some View {
        HStack(spacing: 8) {
            if let pending {
                Button { navigation.panel = .approval(pending) } label: {
                    Group {
                        if symbolsOnly { Image(systemName: "hand.raised").frame(width: 44) }
                        else { Label("待确认", systemImage: "hand.raised").padding(.horizontal, 12) }
                    }
                    .frame(minHeight: 44).foregroundStyle(Palette.accentText)
                    .accessibilityLabel("待确认")
                }.plate().accessibilityIdentifier("pending-action")
            }
            if model.draft.editID != nil {
                HStack(spacing: 0) {
                    Text("编辑").padding(.leading, 14)
                    clearReference
                }.plate()
            }
            if !model.queue.isEmpty {
                Button { details = true } label: {
                    HStack(spacing: 10) {
                        if !model.queue.isEmpty {
                            Label("\(model.queue.count)", systemImage: "clock")
                                .accessibilityLabel("\(model.queue.count) 条排队消息")
                        }
                        if !symbolsOnly { Image(systemName: "chevron.up").font(.system(size: 11)) }
                    }.padding(.horizontal, 12).frame(minHeight: 44)
                }.plate().accessibilityIdentifier("composer-details")
            }
        }.font(.subheadline)
    }

    private var content: some View {
        VStack(spacing: 6) {
            if navigation.reader.message != nil {
                ReadingStrip(excerpt: navigation.reader.excerpt, paused: navigation.reader.paused,
                             pause: navigation.reader.togglePause, stop: navigation.reader.stop)
                    .transition(insertion)
            }
            if compact {
                if height >= 208 || (slash == nil && (token?.matches(members).isEmpty ?? true)) { contextRow.transition(insertion) }
            } else {
                if let request = model.displayed.openCards.first {
                    Button { navigation.panel = .approval(request) } label: {
                        HStack(spacing: 8) {
                            Image(systemName: "hand.raised")
                            Text(request.card?.title ?? "等你确认").lineLimit(1)
                            Spacer()
                            Text("查看").font(.subheadline)
                        }.font(.subheadline).foregroundStyle(Palette.accentText)
                            .padding(.horizontal, 14).frame(minHeight: 44).plate(16)
                    }.accessibilityIdentifier("pending-action").transition(insertion)
                }
                if !model.queue.isEmpty && !details {
                    QueuedMessages(peer: peer, queuePrompt: $queuePrompt) { item in
                        detailID = item.id
                        details = true
                    }.transition(insertion)
                }
                if let edit = model.draft.editID { quotation(edit).id(edit).transition(insertion) }
            }
            if let reply = model.draft.replyID {
                ReplyCard(id: reply).frame(maxWidth: .infinity, alignment: .leading).id(reply).transition(insertion)
            }
            if let slash { commands(slash).transition(insertion) }
            else if token != nil { suggestions.transition(insertion) }
            else if let goal = model.draft.goal(for: peer), height >= 252 {
                Label(model.working ? "等本轮结束后即可发送目标" : (goal.isEmpty ? "输入目标，Bot 会持续推进" : "以目标模式发送"),
                      systemImage: "flag.fill")
                    .font(.footnote).foregroundStyle(Palette.accentText)
                    .transition(insertion)
            }
            if model.draft.editorMode == "/learn", height >= 252 {
                Label(model.supportsLearn(peer) ? "学习并整理为技能" : "当前模型不支持创建技能", systemImage: "graduationcap")
                    .font(.footnote).foregroundStyle(Palette.accentText).transition(insertion)
            }
            if showPaste && focused && !model.draft.ready && height >= 252 {
                pasteImage.transition(insertion)
            }
            if hasFiles { DraftFiles().transition(reduced ? .identity : .unfold) }
            HStack(alignment: .bottom, spacing: 7) {
                if focused && (height < 252 || toolbarHidden) {
                    IconButton("keyboard.chevron.compact.down", "收起键盘") { focused = false }
                        .plate(interactive: true).padding(.bottom, 3)
                } else { picker.plate(interactive: true).padding(.bottom, 3) }
                field
            }.transition(reduced ? .identity : .opacity)
        }
        .animation(reduced ? nil : MausMotion.panel, value: tray)
    }

    private var inputStack: some View {
        content.onChange(of: model.listVisible) { _, open in
            if open {
                focused = false
                session.selection = nil
            }
        }
        .onChange(of: picking) { navigation.picking = picking }
        .onDisappear { navigation.picking = false }
        .padding(.horizontal, 10).padding(.top, 5).padding(.bottom, 8)
    }

    private var controls: some View {
        inputStack.onChange(of: focused) { if focused { navigation.reader.stop() } }
        .onChange(of: navigation.reader.message) { _, message in if message != nil { focused = false } }
        .onChange(of: model.thread) { session.reset(); focused = false }
        .onChange(of: model.draft.text) { _, text in
            if !expanded && !text.isEmpty && focused { navigation.typed.note() }
        }
        .onChange(of: model.draft.text.isEmpty) { _, empty in
            if empty { tall = false }
            else { showPaste = false }
        }
    }

    private var filePicker: some View {
        controls.fileImporter(isPresented: $pickFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            let owner = importingFor
            switch result {
            case .success(let values):
                Task {
                    await model.enqueueUploads(in: owner, items: values.map { url in
                        { try await Upload.read(url) }
                    })
                }
            case .failure(let error): model.report(error)
            }
        }
    }

    private var mediaPicker: some View {
        filePicker
        #if os(iOS)
        .onChange(of: focused) { _, hasFocus in
            showPaste = hasFocus && !model.draft.ready && UIPasteboard.general.hasImages
        }
        .onChange(of: phase) { _, new in
            if new == .active && focused { showPaste = !model.draft.ready && UIPasteboard.general.hasImages }
        }
        .photosPicker(isPresented: $pickPhotos, selection: $photos, maxSelectionCount: 10,
                      selectionBehavior: .ordered, matching: .images)
        .onChange(of: photos) { _, selected in
            let owner = importingFor
            guard !selected.isEmpty else { return }
            photos = []
            Task {
                await model.enqueueUploads(in: owner, items: selected.map { photo in
                    {
                        guard let bytes = try await photo.loadTransferable(type: Data.self) else { throw ClientError.invalidFile }
                        return try await Upload.photo(bytes)
                    }
                })
            }
        }
        .fullScreenCover(isPresented: $camera) {
            Camera { bytes in
                let owner = importingFor
                camera = false
                guard let bytes else { return }
                Task { await model.upload(in: owner) { try await Upload.photo(bytes) } }
            }.ignoresSafeArea()
        }
        #endif
    }

    private var pasteImage: some View {
        HStack(spacing: 9) {
            Image(systemName: "photo").foregroundStyle(Palette.inkSecondary)
            Text("剪贴板图片").font(.subheadline)
            Spacer()
            PasteButton(payloadType: PastedImage.self) { images in
                let id = model.thread
                showPaste = false
                Task {
                    let chosen = Array(images.prefix(10))
                    await model.enqueueUploads(in: id, items: chosen.map { image in
                        { try await Upload.photo(image.data) }
                    })
                    if images.count > 10 { model.notice = "每条消息最多添加 10 张图片。" }
                }
            }.labelStyle(.titleOnly).buttonBorderShape(.capsule).accessibilityLabel("粘贴图片")
            IconButton("xmark", "隐藏剪贴板图片", size: 12) { showPaste = false }
        }.padding(.leading, 15).plate(16)
    }

    private var field: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .bottom, spacing: 0) {
                let placeholder = "给 \(peer.name) 发消息"
                MessageEditor(thread: model.thread, session: session, members: members,
                              prompt: typeSize.isAccessibilitySize ? "发消息" : placeholder, lines: lines, focused: editorFocus)
                    .id(model.thread)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.leading, 16)
                    .layoutPriority(1)
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { value in
                        var change = Transaction()
                        change.disablesAnimations = fieldHeight == 0
                        withTransaction(change) {
                            if value > 54 && model.draft.text.nonempty != nil { tall = true }
                            fieldHeight = value
                        }
                    }
                    .transaction { $0.animation = nil }
                trailingControls
            }
        }
        .padding(.vertical, 3).padding(.trailing, 3)
        .plate(spacious ? 18 : 25)
        .zoomSource(SheetOrigin(space: editorSpace))
        .animation(reduced ? nil : MausMotion.panel, value: spacious)
        .animation(reduced ? nil : MausMotion.message, value: model.draft.ready)
        .animation(reduced ? nil : MausMotion.menu, value: model.working)
        .animation(reduced ? nil : MausMotion.message, value: showsExpand)
    }

    private var showsExpand: Bool { model.draft.ready && fieldHeight >= (short ? 54 : 76) && height >= 252 }

    @ViewBuilder private var trailingControls: some View {
        let send = model.draft.ready
        let working = model.working
        if !send {
            UsageMeter(peer: peer)
                .transition(reduced ? .identity : .appear(from: .trailing))
        }
        if working {
            Button { Task { await model.stop() } } label: { actionIcon("stop.fill", active: true) }
                .accessibilityLabel("停止生成").accessibilityIdentifier("stop")
                .disabled(!model.online || model.updating.contains("stop-" + model.thread))
                .transition(reduced ? .identity : .appear(from: .trailing))
        }
        if send || (!working && !peer.isGroup) {
            let layout = short ? AnyLayout(HStackLayout(spacing: 0)) : AnyLayout(VStackLayout(spacing: max(0, fieldHeight - 88)))
            layout {
                if showsExpand {
                    IconButton("arrow.up.left.and.arrow.down.right", "展开输入框", size: 14, action: expand)
                        .foregroundStyle(Palette.inkSecondary)
                        .accessibilityIdentifier("expand-editor")
                        .transition(insertion)
                }
                Button {
                    if send { model.send(); session.reset() } else {
                        focused = false
                        navigation.reader.stop()
                        #if os(iOS)
                        calling = true
                        #else
                        model.notice = "请在 iPhone 上发起实时通话。"
                        #endif
                    }
                } label: {
                    actionIcon(send ? "arrow.up" : "waveform", active: !send || model.canSend)
                }
                .accessibilityLabel(send ? (working ? "发送补充消息" : "发送") : "实时通话")
                .accessibilityIdentifier(send ? "send" : "live-call")
                .disabled(session.composing || (send ? !model.canSend : !model.online))
            }.transition(reduced ? .identity : .appear(from: .bottomTrailing))
        }
    }

    private func actionIcon(_ icon: String, active: Bool) -> some View {
        ZStack {
            Image(systemName: icon).font(.system(size: icon == "stop.fill" ? 12 : 17, weight: .semibold))
                .id(icon)
                .transition(reduced ? .identity : .opacity.combined(with: .offset(y: icon == "arrow.up" ? 3 : -3)))
        }
        .animation(reduced ? nil : MausMotion.press, value: icon)
        .foregroundStyle(Palette.app).frame(width: 36, height: 36)
        .background(Palette.ink.opacity(active ? 1 : 0.3), in: Circle())
        .frame(width: 44, height: 44).contentShape(Rectangle())
    }

    private var picker: some View {
        IconMenu(symbol: "plus", label: "添加附件或切换模式") {
            #if os(iOS)
            Button("拍照", systemImage: "camera") {
                #if !INTERACTIVE_PREVIEW
                guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
                    model.notice = "此设备无法拍照，可从相册选择图片。"
                    return
                }
                importingFor = model.thread
                Task {
                    if await AVCaptureDevice.requestAccess(for: .video) { camera = true }
                    else { model.notice = "请在系统设置中允许访问相机。" }
                }
                #endif
            }
            Button("选择图片", systemImage: "photo.on.rectangle") { importingFor = model.thread; pickPhotos = true }
            #endif
            Button("选择文件", systemImage: "doc") { importingFor = model.thread; pickFiles = true }
            Divider()
            Button("Goal 模式", systemImage: model.draft.editorMode == "/goal" ? "checkmark" : "flag") { setMode("/goal") }
            Button("Learn 模式", systemImage: model.draft.editorMode == "/learn" ? "checkmark" : "graduationcap") { setMode("/learn") }
            Button("展开输入框", systemImage: "arrow.up.left.and.arrow.down.right", action: expand)
                .accessibilityIdentifier("expand-from-menu")
        }
        .accessibilityIdentifier("add")
    }

    private func setMode(_ name: String) {
        if model.draft.editorMode != name {
            guard peer.dm != true && reference == nil else {
                model.notice = "私聊、回复或编辑消息时无法切换模式。"
                return
            }
            guard name != "/learn" || model.supportsLearn(peer) else {
                model.notice = "当前服务或模型不支持创建技能。"
                return
            }
        }
        var draft = model.draft
        draft.toggleMode(name)
        session.change(draft, in: model, to: NSRange(location: draft.text.utf16.count, length: 0))
        focused = true
    }

    private var clearReference: some View {
        IconButton("xmark", "取消编辑", size: 13) {
            model.draft = Draft()
        }.accessibilityIdentifier("cancel-reference")
    }

    private func quotation(_ id: String) -> some View {
        HStack(spacing: 8) {
            Text("编辑").foregroundStyle(Palette.accentText)
            Text(model.history.messages.first { $0.id == id }?.shortText ?? "原消息").lineLimit(1)
            Spacer()
            clearReference
        }.padding(.leading, 14).font(.footnote).plate(16)
    }

    @ViewBuilder private func commands(_ query: SlashQuery) -> some View {
        let goal = peer.dm != true && reference == nil && query.range.lowerBound == model.draft.text.startIndex
        let matches = query.matches(skills, goal: goal, learn: goal && model.supportsLearn(peer))
        if !matches.isEmpty {
            ScrollView(.horizontal) {
                LazyHStack(spacing: 8) {
                    ForEach(matches) { skill in
                        Button {
                            guard let active = slash else { return }
                            var draft = model.draft
                            guard let next = draft.pick(command: skill.name, for: active) else { return }
                            session.change(draft, in: model, to: next)
                            focused = true
                        } label: {
                            VStack(alignment: .leading, spacing: 1) {
                                Text("/" + skill.name).font(.subheadline.bold()).lineLimit(1)
                                if let detail = skill.description?.nonempty {
                                    Text(verbatim: detail).lineLimit(1).font(.caption).foregroundStyle(Palette.inkSecondary)
                                }
                            }
                            .frame(maxWidth: 216, minHeight: 44, alignment: .leading)
                            .padding(.horizontal, 12).plate(16, interactive: true)
                        }.accessibilityIdentifier("command-" + skill.name)
                    }
                }
            }.frame(height: 48).scrollIndicators(.hidden).scrollClipDisabled()
        }
    }

    @ViewBuilder private var suggestions: some View {
        if let token { MentionStrip(matches: token.matches(members), pick: pick) }
    }
}

private struct PastedImage: Transferable {
    let data: Data
    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(importedContentType: .image) { data in PastedImage(data: data) }
    }
}
