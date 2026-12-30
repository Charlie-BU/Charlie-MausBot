import SwiftUI

struct MentionStrip: View {
    let matches: [Peer]
    let pick: (Peer) -> Void
    @Environment(\.accessibilityReduceMotion) private var reduced

    var body: some View {
        if !matches.isEmpty {
            ScrollView(.horizontal) {
                HStack(spacing: 6) {
                    ForEach(matches) { member in
                        Button { pick(member) } label: {
                            HStack(spacing: 6) {
                                Avatar(glyph: member.glyph, size: 26, animates: false)
                                Text(member.name).font(.subheadline)
                            }.frame(minHeight: 44).padding(.horizontal, 12)
                                .contentShape(Capsule())
                        }
                        .plate(interactive: true)
                        .accessibilityIdentifier("mention-" + member.id)
                        .transition(reduced ? .identity : .appear(from: .bottom))
                    }
                }
                .glassGroup()
                .animation(reduced ? nil : MausMotion.menu, value: matches.map(\.id))
            }.scrollIndicators(.hidden).scrollClipDisabled().fixedSize(horizontal: false, vertical: true)
        }
    }
}

struct DraftFiles: View {
    var expanded = false
    @State private var preview: AttachmentPreview?
    @Namespace private var attachments
    @Environment(Workspace.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduced
    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(model.draft.citations ?? []) { citation in
                    CitationCard(citation: citation, draft: true).frame(width: 220)
                }
                let files = model.draft.files
                ForEach(Array(files.enumerated()), id: \.element.path) { index, file in
                    let origin = SheetOrigin(space: attachments, index: index)
                    let message = model.draft.editID ?? ""
                    HStack(spacing: 0) {
                        Button {
                            let context = MessageFiles(thread: model.thread, message: message, files: files, ownUpload: true)
                            preview = AttachmentPreview(file: file, context: context, origin: origin)
                        } label: {
                            if file.hasThumbnail {
                                FileThumbnail(file: file, thread: model.thread, message: message, mine: true, maximum: 55)
                            } else {
                                Label(file.filename, systemImage: file.symbol).lineLimit(1).truncationMode(.middle)
                                    .font(.footnote).frame(maxWidth: 140, minHeight: 48).padding(.leading, 12)
                                    .contentShape(Rectangle())
                            }
                        }
                        .zoomSource(origin).accessibilityLabel("预览 " + file.filename)
                        IconButton("xmark.circle.fill", "移除 " + file.filename, size: 16) { model.removeFile(file) }
                    }.background(Palette.panel, in: RoundedRectangle(cornerRadius: 11))
                        .transition(reduced ? .identity : .appear(from: .leading))
                }
                let pendingUploads = model.pendingUploads(in: model.thread)
                ForEach(pendingUploads) { item in
                    HStack(spacing: 6) {
                        if item.failure != nil {
                            Button { model.retryUpload(item.id) } label: {
                                HStack(spacing: 6) {
                                    Image(systemName: "arrow.clockwise.circle.fill").foregroundStyle(Palette.warning)
                                    Text(item.name).lineLimit(1).truncationMode(.middle).font(.footnote)
                                }.frame(maxWidth: 140, minHeight: 48).padding(.leading, 10).contentShape(Rectangle())
                            }.accessibilityLabel("重试上传 " + item.name)
                        } else {
                            HStack(spacing: 6) {
                                ProgressView().controlSize(.small)
                                Text(item.name).lineLimit(1).truncationMode(.middle).font(.footnote).foregroundStyle(Palette.inkSecondary)
                            }.frame(maxWidth: 140, minHeight: 48).padding(.leading, 10)
                        }
                        IconButton("xmark.circle.fill", "取消上传 " + item.name, size: 16) { model.cancelUpload(item.id) }
                    }.background(Palette.panel, in: RoundedRectangle(cornerRadius: 11))
                        .transition(reduced ? .identity : .appear(from: .leading))
                }
                if (model.preparingUploads[model.thread] ?? 0) > 0 {
                    ProgressView().controlSize(.small).padding(12)
                }
            }.padding(.horizontal, 4).padding(.vertical, 2)
        }.scrollIndicators(.hidden).fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier(expanded ? "expanded-files" : "draft-files")
            .attachmentPreview($preview)
    }

}

struct DraftEditor: View {
    let thread: String
    let peer: Peer
    let members: [Peer]
    let session: EditorSession
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var focused = true
    @State private var atLimit = false

    private var token: MentionQuery? {
        guard let caret = session.caret(in: model.draft) else { return nil }
        return MentionQuery(model.draft.text, caret: caret)
    }

    private func pick(_ bot: Peer) {
        guard let token, thread == model.thread else { return }
        var draft = model.draft
        guard let next = draft.pick(bot, for: token) else { atLimit = true; return }
        session.change(draft, in: model, to: next)
        focused = true
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                IconButton("arrow.down.right.and.arrow.up.left", "收起输入框", size: 15) { dismiss() }
                    .plate(interactive: true).accessibilityIdentifier("collapse-editor")
                Spacer(minLength: 0)
                Identity(peer: peer, size: 28, state: .idle, peers: model.peers, animated: false)
                Text(peer.name).font(.headline).lineLimit(1).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                Button {
                    guard thread == model.thread else { return }
                    model.send()
                    session.reset()
                    dismiss()
                } label: {
                    Image(systemName: "arrow.up").font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(Palette.app).frame(width: 38, height: 38)
                        .background(Palette.ink.opacity(model.canSend ? 1 : 0.25), in: Circle())
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }.disabled(!model.canSend || session.composing).accessibilityLabel("发送").accessibilityIdentifier("draft-send")
            }.padding(.horizontal, 16).padding(.top, 16).padding(.bottom, 8)
            if let reply = model.draft.replyID {
                ReplyCard(id: reply) {
                    session.pendingReply = reply
                    dismiss()
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 14).padding(.bottom, 6)
                .transition(reduced ? .identity : .lift)
            }
            if !model.draft.files.isEmpty || model.draft.citations?.isEmpty == false ||
                model.uploading[thread] != nil || !model.pendingUploads(in: thread).isEmpty {
                DraftFiles(expanded: true).padding(.horizontal, 14).padding(.bottom, 6)
            }
            MessageEditor(thread: thread, session: session, members: members, prompt: "给 \(peer.name) 发消息", lines: nil, focused: $focused)
                .padding(.horizontal, 20)
            if let token {
                MentionStrip(matches: token.matches(members), pick: pick)
                    .padding(.horizontal, 14).padding(.bottom, 6).transition(reduced ? .identity : .lift)
            }
        }
        .animation(reduced ? nil : MausMotion.panel, value: token != nil)
        .animation(reduced ? nil : MausMotion.panel, value: model.draft.replyID)
        .sheetSurface()
        .onChange(of: model.thread) { dismiss() }
        .alert("每条消息最多提及 20 个 Bot", isPresented: $atLimit) { Button("好", role: .cancel) {} }
    }
}
