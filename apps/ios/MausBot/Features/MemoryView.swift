import SwiftUI

struct MemoryView: View {
    let peer: Peer
    @Environment(Workspace.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.layoutDirection) private var direction
    @State private var journal = false
    @State private var overview = ToolData<BotMemory>()
    @State private var events = ToolData<BotMemory.Journal>()

    var body: some View {
        ToolStack(title: "记忆", peer: peer) {
            if model.admin {
                VStack(spacing: 0) {
                    Picker("记忆内容", selection: $journal) {
                        Text("文件").tag(false)
                        Text("变更记录").tag(true)
                    }.segmentedControl().accessibilityIdentifier("memory-tabs").padding(.horizontal, 16).padding(.vertical, 8)
                    let slideForward = direction == .rightToLeft ? !journal : journal
                    ZStack {
                        if journal {
                            ToolList(data: events, load: loadJournal) { data in
                                if data.entries.isEmpty { BlankSlate(symbol: "clock", title: "暂无变更") }
                                ForEach(data.entries) { entry in
                                    NavigationLink {
                                        ScrollView {
                                            Text(verbatim: entry.diff.nonempty ?? "暂无差异")
                                                .font(.system(.footnote, design: .monospaced)).textSelection(.enabled)
                                                .frame(maxWidth: .infinity, alignment: .leading).padding()
                                        }.background(Palette.app).navigationTitle(entry.path)
                                    } label: {
                                        ToolRow(symbol: "clock.arrow.circlepath", title: entry.path,
                                                subtitle: entry.at.date.formatted() + " · " + (entry.actor == "person" ? "你" : peer.name),
                                                detail: "+\(entry.added) −\(entry.removed)").toolCard()
                                    }
                                }
                            }
                            .transition(.directionalSlide(forward: slideForward, reduced: reduced))
                        } else {
                            ToolList(data: overview, load: load) { data in
                                NavigationLink {
                                    MemoryDocumentView(peer: peer, path: "MEMORY.md", readOnly: false, saved: load)
                                } label: {
                                    VStack(alignment: .leading, spacing: 10) {
                                        ToolRow(symbol: "brain", title: "长期记忆", subtitle: "MEMORY.md",
                                                detail: "\(data.index.lines) / \(data.index.maxLines) 行")
                                        ProgressView(value: min(1, Double(data.index.bytes) / Double(max(data.index.maxBytes, 1))))
                                        if data.index.truncated {
                                            Label("加载记忆时仅会使用容量范围内的内容。", systemImage: "exclamationmark.triangle")
                                                .font(.caption).foregroundStyle(Palette.warning)
                                        }
                                    }.toolCard()
                                }.accessibilityIdentifier("long-memory")
                                files("主题", data.topics, readOnly: false)
                                files("日志", data.logs, readOnly: true)
                            }
                            .transition(.directionalSlide(forward: slideForward, reduced: reduced))
                        }
                    }
                    .animation(MausMotion.state(MausMotion.panel, reduced: reduced), value: journal)
                }.background(Palette.app)
            } else {
                BlankSlate(symbol: "lock", title: "无法访问 Bot 记忆", hint: "这项功能需要管理员直连授权。")
            }
        }
    }

    @ViewBuilder private func files(_ title: String, _ files: [BotMemory.Item], readOnly: Bool) -> some View {
        if !files.isEmpty {
            HomeLabel(title)
            ForEach(files) { file in
                NavigationLink {
                    MemoryDocumentView(peer: peer, path: file.path, readOnly: readOnly, saved: load)
                } label: {
                    ToolRow(symbol: readOnly ? "book" : "doc.text", title: file.name,
                            subtitle: file.modifiedAt?.date.formatted(),
                            detail: ByteCountFormatter.string(fromByteCount: Int64(file.bytes), countStyle: .file)).toolCard()
                }
            }
        }
    }

    private func load() async {
        await overview.load(model) {
            let value: BotMemory = try await model.server.get(peer.route + "/memory")
            guard value.botId == peer.id else { throw ClientError.invalidResponse }
            return value
        }
    }

    private func loadJournal() async {
        await events.load(model) { try await model.server.get(peer.route + "/memory/journal", ["limit": "80"]) }
    }
}

private struct MemoryDocumentView: View {
    let peer: Peer
    let path: String
    let readOnly: Bool
    let saved: @MainActor @Sendable () async -> Void
    @Environment(Workspace.self) private var model
    @State private var original: BotMemory.Document?
    @State private var latest: BotMemory.Document?
    @State private var draft = ""
    @State private var failure: String?
    @State private var editing = false
    @State private var busy = false
    @State private var discard = false
    @Environment(\.accessibilityReduceMotion) private var reduced

    private func toolbarLabel(_ title: String) -> some View {
        Text(title).lineLimit(1).fixedSize().padding(.horizontal, 10)
            .frame(minWidth: 56, minHeight: 40).contentShape(Capsule())
    }

    var body: some View {
        VStack(spacing: 10) {
            if let failure {
                Text(failure).font(.footnote).foregroundStyle(Palette.danger)
                if original == nil { Button("重试") { Task { await read() } }.textButton() }
            }
            if let original {
                if editing {
                    if let latest {
                        VStack(alignment: .leading, spacing: 8) {
                            Label("另一端已修改，下面保留着你的草稿。", systemImage: "exclamationmark.triangle")
                                .font(.footnote).foregroundStyle(Palette.warning)
                            ScrollView {
                                Text(verbatim: latest.text).font(.footnote).textSelection(.enabled)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }.frame(maxHeight: 150)
                            Button("对照当前版本继续编辑") { self.original = latest; self.latest = nil }
                                .foregroundStyle(Palette.accentText).textButton()
                        }.toolCard()
                    }
                    TextEditor(text: $draft).scrollContentBackground(.hidden).font(.body)
                        .accessibilityIdentifier("memory-editor")
                        .disabled(busy).padding(8).background(Palette.panel, in: RoundedRectangle(cornerRadius: 18))
                } else {
                    ScrollView {
                        if original.text.trimmed.isEmpty { BlankSlate(symbol: "doc", title: "这份记忆还是空的") }
                        else { MarkdownView(text: original.text).frame(maxWidth: .infinity, alignment: .leading).textSelection(.enabled) }
                    }
                }
            } else if failure == nil { ProgressView() }
        }
        .padding(16).background(Palette.app).navigationTitle(path)
        .animation(reduced ? nil : MausMotion.panel, value: editing)
        .interactiveDismissDisabled(editing || busy)
        .toolbar {
            if editing {
                ToolbarItem(placement: .cancellationAction) {
                    Button {
                        if draft != original?.text { discard = true }
                        else { cancel() }
                    } label: { toolbarLabel("取消") }
                    .disabled(busy)
                    .confirmAction("放弃本地修改？", isPresented: $discard, confirm: "放弃修改",
                                   destructive: true, cancel: "继续编辑", perform: cancel)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button { Task { await write() } } label: { toolbarLabel("保存") }
                        .disabled(busy || !model.online || draft == original?.text || latest != nil)
                }
            } else if !readOnly && original != nil {
                ToolbarItem(placement: .primaryAction) {
                    Button { draft = original?.text ?? ""; editing = true } label: { toolbarLabel("编辑") }
                }
            }
        }
        #if os(iOS)
        .navigationBarBackButtonHidden(editing)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .task { if original == nil { await read() } }
    }

    private func cancel() {
        if let latest { original = latest }
        latest = nil
        failure = nil
        editing = false
    }

    private func read() async {
        failure = nil
        do { original = try await model.server.memoryFile(path, peer: peer) }
        catch { if !Task.isCancelled { failure = error.localizedDescription } }
    }

    private func write() async {
        guard let original, !busy, !readOnly, latest == nil else { return }
        busy = true
        defer { busy = false }
        failure = nil
        do {
            self.original = try await model.server.saveMemory(original, text: draft, peer: peer)
            editing = false
            await saved()
        } catch ClientError.server(409, _) {
            do { latest = try await model.server.memoryFile(path, peer: peer) }
            catch { failure = "最新版本读取失败，请稍后重试。" }
        } catch { failure = error.localizedDescription }
    }
}
