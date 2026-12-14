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
    @Environment(\.scenePhase) private var phase
    @FocusState private var focused: Bool
    @State private var dictation = Dictation()
    @State private var tall = false
    @State private var fieldHeight: CGFloat = 0
    @Namespace private var editorSpace
    @State private var expanded = false
    @State private var expandedSelection: TextSelection?
    @State private var selection: TextSelection?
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

    private var picking: Bool {
        #if os(iOS)
        if pickPhotos || camera { return true }
        #endif
        return pickFiles || queuePrompt != nil || details || expanded
    }

    private var entry: Binding<String> {
        let id = model.thread
        return Binding(
            get: { model.local.drafts[id]?.text ?? "" },
            set: { text in
                guard model.thread == id else { return }
                model.draft.text = text
                if text.isEmpty { tall = false; selection = nil; model.draft.mentions = [:] }
                if !text.isEmpty && !expanded { navigation.typed.note() }
            })
    }
    private var hasFiles: Bool { !model.draft.files.isEmpty || (model.uploading[model.thread] ?? 0) > 0 }
    private var spacious: Bool { tall || (hasFiles && !compact) }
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
    private var caret: String.Index? {
        guard focused, let selection else { return model.draft.text.endIndex }
        guard case .selection(let range) = selection.indices, range.isEmpty,
              range.lowerBound <= model.draft.text.endIndex else { return nil }
        return range.lowerBound.samePosition(in: model.draft.text)
    }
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
        expandedSelection = selection ?? TextSelection(insertionPoint: model.draft.text.endIndex)
        focused = false
        navigation.reader.stop()
        expanded = true
    }

    private func beginMention() {
        let input = DraftSelection(model.draft.text, selection: selection?.singleRange).applying(.mention)
        entry.wrappedValue = input.text
        selection = TextSelection(insertionPoint: input.range.lowerBound)
        focused = true
    }

    private func pick(_ member: Peer) {
        guard let query = token else { return }
        var draft = model.draft
        guard let cursor = draft.pick(member, for: query) else {
            model.notice = "每条消息最多提及 20 个 Bot。"
            return
        }
        model.draft = draft
        selection = TextSelection(insertionPoint: cursor)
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
        var phase: Dictation.Phase
    }

    private var tray: Tray {
        Tray(compact: compact, reading: navigation.reader.message != nil, request: model.displayed.openCards.first?.id,
             reference: reference, files: model.draft.files.count, uploading: model.uploading[model.thread] != nil,
             queued: details ? 0 : model.queue.count,
             suggestion: slash != nil || token != nil || model.draft.goal(for: peer) != nil,
             paste: showPaste && focused && !model.draft.ready, phase: dictation.phase)
    }

    private var insertion: AnyTransition { reduced ? .identity : .lift }

    var body: some View {
        mediaPicker
            .task(id: skillsThread) {
                skills = []
                guard let id = skillsThread else { return }
                let result: SkillMenu? = try? await model.server.get(peer.route + "/skills", ["threadId": id])
                guard !Task.isCancelled, skillsThread == id else { return }
                skills = result?.enabled ?? []
            }
            .sheet(isPresented: $expanded, onDismiss: {
                selection = expandedSelection
                expandedSelection = nil
            }) {
                DraftEditor(thread: model.thread, peer: peer, members: members, text: entry, selection: $expandedSelection)
                    .environment(model).environment(navigation)
                    .presentationDetents([.large])
                    .zoomSheet(from: reduced ? nil : SheetOrigin(space: editorSpace))
                    #if os(macOS)
                    .frame(minWidth: 320, idealWidth: 395, minHeight: 340, idealHeight: 618)
                    #endif
            }
            .sheet(isPresented: $details, onDismiss: { detailID = nil }) {
                ComposerDetails(peer: peer, hasFiles: hasFiles, detailID: detailID) {
                    if hasFiles { files }
                }
                .environment(model).environment(navigation)
                .onChange(of: !hasFiles && model.queue.isEmpty) { if !hasFiles && model.queue.isEmpty { details = false } }
            }
    }

    @ViewBuilder private var contextRow: some View {
        let pending = model.displayed.openCards.first
        if pending != nil || reference != nil || hasFiles || !model.queue.isEmpty {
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
            if reference != nil {
                HStack(spacing: 0) {
                    Text(model.draft.editID == nil ? "回复" : "编辑").padding(.leading, 14)
                    clearReference
                }.plate()
            }
            if hasFiles || !model.queue.isEmpty {
                Button { details = true } label: {
                    HStack(spacing: 10) {
                        if hasFiles {
                            if model.uploading[model.thread] != nil { ProgressView().controlSize(.small) }
                            Label("\(model.draft.files.count)", systemImage: "paperclip")
                                .accessibilityLabel("\(model.draft.files.count) 个附件")
                        }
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

    private var controls: some View {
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
                if let reference { quotation(reference).id(reference).transition(insertion) }
            }
            if dictation.phase == .idle {
                if let slash { commands(slash).transition(insertion) }
                else if token != nil { suggestions.transition(insertion) }
                else if let goal = model.draft.goal(for: peer), height >= 252 {
                    Label(model.working ? "等本轮结束后即可发送目标" : (goal.isEmpty ? "输入目标，Bot 会持续推进" : "以目标模式发送"),
                          systemImage: "flag.fill")
                        .font(.footnote).foregroundStyle(Palette.accentText)
                        .transition(insertion)
                }
                if showPaste && focused && !model.draft.ready && height >= 252 {
                    pasteImage.transition(insertion)
                }
                HStack(alignment: .bottom, spacing: 7) {
                    if focused && (height < 252 || toolbarHidden) {
                        IconButton("keyboard.chevron.compact.down", "收起键盘") { focused = false }
                            .plate(interactive: true).padding(.bottom, 3)
                    } else { picker.plate(interactive: true).padding(.bottom, 3) }
                    field
                }.transition(reduced ? .identity : .opacity)
            } else {
                recordingBar.transition(reduced ? .identity : .appear(from: .trailing))
            }
        }
        .animation(reduced ? nil : MausMotion.panel, value: tray)
        .onChange(of: phase) { _, value in
            if value == .background || (value == .inactive && dictation.phase == .recording) { dictation.stop() }
        }
        .onChange(of: model.listVisible) { _, open in
            if open {
                focused = false
                selection = nil
                dictation.stop()
            }
        }
        .onChange(of: navigation.panel?.id) { if navigation.panel != nil { dictation.stop() } }
        .onChange(of: dictation.problem) { _, error in if let error { model.notice = error } }
        .onChange(of: picking) { navigation.picking = picking }
        .onDisappear { dictation.stop(); navigation.picking = false }
        .padding(.horizontal, 10).padding(.top, 5).padding(.bottom, 8)
        .onChange(of: navigation.keyboard) { focused = true }
        .onChange(of: focused) { if focused { navigation.reader.stop() } }
        .onChange(of: navigation.reader.message) { if navigation.reader.message != nil { focused = false } }
        .onChange(of: navigation.hideKeyboard) { focused = false }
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
                    for url in values { await model.upload(in: owner) { try await Upload.read(url) } }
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
                for photo in selected {
                    await model.upload(in: owner) {
                        guard let bytes = try await photo.loadTransferable(type: Data.self) else { throw ClientError.invalidFile }
                        return try await Upload.photo(bytes)
                    }
                }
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
                    for image in images.prefix(10) {
                        await model.upload(in: id) { try await Upload.photo(image.data) }
                    }
                    if images.count > 10 { model.notice = "每条消息最多添加 10 张图片。" }
                }
            }.labelStyle(.titleOnly).buttonBorderShape(.capsule).accessibilityLabel("粘贴图片")
            IconButton("xmark", "隐藏剪贴板图片", size: 12) { showPaste = false }
        }.padding(.leading, 15).plate(16)
    }

    private var field: some View {
        VStack(alignment: .leading, spacing: 0) {
            if hasFiles && !compact { files.transition(reduced ? .identity : .unfold) }
            HStack(alignment: .bottom, spacing: 0) {
                let placeholder = "给 \(peer.name) 发消息"
                TextField("", text: entry, selection: $selection, axis: .vertical)
                    .textFieldStyle(.plain).font(.body).focused($focused)
                    .id(model.listVisible)
                    .accessibilityLabel(placeholder)
                    .accessibilityIdentifier("composer")
                    .overlay(alignment: .leading) {
                        if model.draft.text.isEmpty {
                            ViewThatFits(in: .horizontal) {
                                Text(verbatim: placeholder).fixedSize()
                                Text("发消息").lineLimit(1)
                            }.font(.body).foregroundStyle(Palette.inkSecondary)
                                .allowsHitTesting(false).accessibilityHidden(true)
                                .transition(.opacity)
                        }
                    }
                    .lineLimit(1...lines).fixedSize(horizontal: false, vertical: true)
                    .padding(.vertical, 9).padding(.leading, 16)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                    .onTapGesture { focused = true }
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
        if !send && !working {
            UsageMeter(usage: model.currentTask?.usage ?? (model.thread == peer.threadId ? peer.usage : nil))
                .transition(reduced ? .identity : .appear(from: .trailing))
        }
        if working {
            Button { Task { await model.stop() } } label: { actionIcon("stop.fill", active: true) }
                .accessibilityLabel("停止生成").accessibilityIdentifier("stop")
                .disabled(!model.online || model.updating.contains("stop-" + model.thread))
                .transition(reduced ? .identity : .appear(from: .trailing))
        }
        if send || !working {
            let layout = short ? AnyLayout(HStackLayout(spacing: 0)) : AnyLayout(VStackLayout(spacing: max(0, fieldHeight - 88)))
            layout {
                if showsExpand {
                    IconButton("arrow.up.left.and.arrow.down.right", "展开输入框", size: 14, action: expand)
                        .foregroundStyle(Palette.inkSecondary)
                        .accessibilityIdentifier("expand-editor")
                        .transition(insertion)
                }
                Button {
                    if send { model.send() } else { dictate() }
                } label: {
                    actionIcon(send ? "arrow.up" : "waveform", active: !send || model.canSend)
                }
                .accessibilityLabel(send ? (working ? "发送补充消息" : "发送") : "语音听写")
                .accessibilityIdentifier(send ? "send" : "dictate")
                .disabled(send && !model.canSend)
            }.transition(reduced ? .identity : .appear(from: .bottomTrailing))
        }
    }

    private func dictate() {
        focused = false
        let id = model.thread
        navigation.reader.stop()
        dictation.start { text in
            guard id == model.thread else { return }
            if !model.draft.text.isEmpty { model.draft.text += " " }
            model.draft.text += text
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

    private var recordingBar: some View {
        HStack(spacing: 7) {
            IconButton("xmark", "取消听写", size: 13) { dictation.stop() }
            if dictation.phase == .recording {
                Image(systemName: "waveform").foregroundStyle(Palette.danger)
                    .symbolEffect(.variableColor.iterative, isActive: !reduced)
                Text(dictation.transcript.nonempty ?? "正在听写…").lineLimit(4).truncationMode(.head)
                Spacer()
                IconButton("checkmark", "结束听写") { dictation.finish() }
            } else {
                ProgressView().controlSize(.small)
                Text(dictation.phase == .preparing ? "正在准备听写…" : "正在整理…")
                Spacer()
            }
        }.padding(.vertical, 3).plate(22)
    }

    private var picker: some View {
        IconMenu(symbol: toolbarHidden ? "ellipsis" : "plus", label: toolbarHidden ? "对话与附件" : "添加附件或提及") {
            if toolbarHidden {
                Button("Bot 列表", systemImage: "chevron.backward") { model.listVisible = true }
                if !model.pinnedMessages.isEmpty {
                    Button("置顶消息", systemImage: "pin") { navigation.panel = .pins(model.thread) }
                }
                Divider()
            }
            #if os(iOS)
            Button("照片", systemImage: "photo") { importingFor = model.thread; pickPhotos = true }
            #if !INTERACTIVE_PREVIEW
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button("拍照", systemImage: "camera") {
                    importingFor = model.thread
                    Task {
                        if await AVCaptureDevice.requestAccess(for: .video) { camera = true }
                        else { model.notice = "请在系统设置中允许访问相机。" }
                    }
                }
            }
            #endif
            #endif
            Button("文件", systemImage: "paperclip") { importingFor = model.thread; pickFiles = true }
            Button("展开输入框", systemImage: "arrow.up.left.and.arrow.down.right", action: expand)
                .accessibilityIdentifier("expand-from-menu")
            if peer.dm != true && reference == nil {
                let active = model.draft.goal(for: peer)
                Button(active == nil ? "设定目标" : "取消目标模式", systemImage: "flag") {
                    entry.wrappedValue = active ?? "/goal " + model.draft.text
                    selection = TextSelection(insertionPoint: model.draft.text.endIndex)
                    focused = true
                }
            }
            if !members.isEmpty {
                Button("提及 Bot", systemImage: "at", action: beginMention)
            }
        }
            .accessibilityIdentifier("add")
    }

    private var files: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(model.draft.files, id: \.path) { file in
                    HStack(spacing: 0) {
                        if file.visual {
                            FileThumbnail(file: file, thread: model.thread, message: "", mine: true, maximum: 55)
                        } else {
                            Label(file.filename, systemImage: file.symbol).lineLimit(1).truncationMode(.middle)
                                .font(.footnote).frame(maxWidth: 140).padding(.leading, 12)
                        }
                        IconButton("xmark.circle.fill", "移除 " + file.filename, size: 16) { model.removeFile(file) }
                    }.background(Palette.panel, in: RoundedRectangle(cornerRadius: 11))
                        .transition(reduced ? .identity : .appear(from: .leading))
                }
                if let count = model.uploading[model.thread], count > 0 {
                    ProgressView().controlSize(.small).padding(12)
                }
            }.padding(.horizontal, 10).padding(.top, 10)
        }.scrollIndicators(.hidden)
    }

    private var clearReference: some View {
        IconButton("xmark", "取消引用或编辑", size: 13) {
            if model.draft.editID != nil { model.draft = Draft() }
            else { model.draft.replyID = nil }
        }.accessibilityIdentifier("cancel-reference")
    }

    private func quotation(_ id: String) -> some View {
        HStack(spacing: 8) {
            Text(model.draft.editID == nil ? "回复" : "编辑").foregroundStyle(Palette.accentText)
            Text(model.history.messages.first { $0.id == id }?.shortText ?? "原消息").lineLimit(1)
            Spacer()
            clearReference
        }.padding(.leading, 14).font(.footnote).plate(16)
    }

    @ViewBuilder private func commands(_ query: SlashQuery) -> some View {
        let goal = peer.dm != true && reference == nil && query.range.lowerBound == model.draft.text.startIndex
        let matches = query.matches(skills, goal: goal)
        if !matches.isEmpty {
            ScrollView(.horizontal) {
                LazyHStack(spacing: 8) {
                    ForEach(matches) { skill in
                        Button {
                            guard let active = slash else { return }
                            let result = active.insert(skill.name, in: model.draft.text)
                            entry.wrappedValue = result.text
                            selection = TextSelection(insertionPoint: result.caret)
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

private struct UsageMeter: View {
    var usage: Usage?
    @State private var detail = false
    private var progress: Double? { usage?.context?.fraction }
    private var label: String {
        if let progress { return "上下文已用 " + progress.formatted(.percent.precision(.fractionLength(0))) }
        return "上下文用量"
    }

    var body: some View {
        Button { detail = true } label: {
            ZStack {
                if let progress {
                    Circle().stroke(Palette.inkSecondary.opacity(0.5), lineWidth: 1.6)
                    Circle().trim(from: 0, to: max(0.04, progress)).stroke(progress > 0.85 ? Palette.warning : Palette.ink,
                        style: StrokeStyle(lineWidth: 1.7, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                } else {
                    Image(systemName: "speedometer").font(.system(size: 16)).foregroundStyle(Palette.inkSecondary)
                }
            }.frame(width: 15, height: 15).frame(width: 44, height: 44).contentShape(Rectangle())
        }.accessibilityLabel(label)
            .accessibilityIdentifier("context-usage")
            .popover(isPresented: $detail) {
                VStack(alignment: .leading, spacing: 10) {
                    Text(label).font(.headline)
                    if let usage {
                        if let context = usage.context {
                            Text("当前 " + context.tokens.formatted() + (context.window.map { " / " + $0.formatted() } ?? ""))
                        }
                        if let input = usage.input, let output = usage.output {
                            Text("输入 " + input.formatted() + " · 输出 " + output.formatted())
                        }
                        if let turns = usage.turns { Text("共 " + turns.formatted() + " 轮") }
                    } else { Text("引擎尚未提供这段对话的用量。") }
                }.mausStyle().padding(18).presentationCompactAdaptation(.popover)
            }
    }
}
