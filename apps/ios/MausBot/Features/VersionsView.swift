import SwiftUI

struct VersionsView: View {
    let branch: Branch
    var selected: (() -> Void)?
    @State private var items: [Message] = []
    @State private var choice: String?
    @State private var issue: String?
    @State private var switching = false
    @State private var retry = 0
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss

    private var blocked: String? {
        if model.local.drafts[branch.thread]?.editID != nil { return "请先完成或取消输入框中的编辑。" }
        if model.local.pending.contains(where: { $0.thread == branch.thread }) { return "请先处理尚未送达的消息。" }
        if model.thread == branch.thread && model.working { return "等本轮结束后即可切换。" }
        return nil
    }

    var body: some View {
        VStack(spacing: 10) {
            SheetTitle(branch.current == nil ? "旧版本" : "消息版本", busy: switching)
            ScrollView {
                VStack(spacing: 10) {
                    if let issue {
                        Text(issue).font(.maus(14)).foregroundStyle(Palette.danger)
                        Button("重新加载") { retry += 1 }.frame(minHeight: 44)
                    } else if items.isEmpty { ProgressView().padding() }
                    ForEach(items) { item in
                        let chosen = item.id == choice
                        let body = MessageContent(item)
                        Button { choice = item.id } label: {
                            VStack(alignment: .leading, spacing: 8) {
                                HStack {
                                    Text(item.at.date.formatted(date: .abbreviated, time: .shortened))
                                        .foregroundStyle(Palette.inkSecondary)
                                    if item.id == branch.current?.id {
                                        Text("当前").foregroundStyle(Palette.accentText)
                                    }
                                    Spacer()
                                    if chosen { Image(systemName: "checkmark.circle.fill").foregroundStyle(Palette.accentText) }
                                }.font(.maus(13, .medium))
                                Text(verbatim: body.text.nonempty ?? body.files.first?.filename ?? item.summary)
                                    .multilineTextAlignment(.leading).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
                            }
                            .padding(14).background(Palette.panel, in: RoundedRectangle(cornerRadius: 16))
                            .overlay(RoundedRectangle(cornerRadius: 16).stroke(chosen ? Palette.accent : Color.clear, lineWidth: 1.5))
                        }.accessibilityAddTraits(chosen ? .isSelected : [])
                    }
                    if items.count == 1 && branch.current != nil {
                        Text("这条消息只有一个版本。").font(.maus(14)).foregroundStyle(Palette.inkSecondary)
                    }
                }.padding(.horizontal, 20).padding(.vertical, 4)
            }
            if choice != nil && choice != branch.current?.id {
                Text(blocked ?? "切换后，手机和电脑都会显示此版本的后续对话。")
                    .font(.maus(13)).foregroundStyle(Palette.inkSecondary).padding(.horizontal, 20)
                Button(action: submit) {
                    Text(switching ? "正在切换…" : "切换到此版本").frame(maxWidth: .infinity)
                }.buttonStyle(InkButton()).disabled(switching || !model.online || blocked != nil)
                    .padding(.horizontal, 20).padding(.bottom, 12)
            }
        }
        .sheetSurface().interactiveDismissDisabled(switching)
        .task(id: retry) {
            issue = nil
            do {
                let result = try await branch.versions(using: model.server)
                try Task.checkCancellation()
                items = result
                choice = branch.target
            } catch { if !Task.isCancelled { issue = error.localizedDescription } }
        }
    }

    private func submit() {
        guard let choice, !switching, blocked == nil else { return }
        switching = true
        Task {
            defer { switching = false }
            do {
                try await model.selectVersion(choice, in: branch)
                dismiss()
                selected?()
            } catch {
                if case ClientError.server(401, _) = error { model.report(error) }
                else { issue = error.localizedDescription }
            }
        }
    }
}
