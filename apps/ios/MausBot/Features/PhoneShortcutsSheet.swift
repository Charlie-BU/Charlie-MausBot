import SwiftUI

struct PhoneShortcutsSheet: View {
    @Environment(Workspace.self) private var model
    @State private var editingID: UUID?
    @State private var showingEditor = false
    @State private var draftName = ""
    @State private var draftSummary = ""
    @State private var draftInputHint = ""
    @State private var draftReturnsOutput = true
    @State private var draftConfirmBeforeRun = true
    @State private var issue: String?

    private var executor: PhoneShortcutsExecutor { model.phoneBridge.shortcuts }

    var body: some View {
        VStack(spacing: 8) {
            SheetTitle("MausBot 快捷指令") {
                IconButton("plus", "添加快捷指令", size: 15) {
                    beginNew()
                }
                .plate(interactive: true)
                .accessibilityIdentifier("add-shortcut")
            }

            if let issue = issue?.nonempty {
                Text(issue)
                    .font(.footnote)
                    .foregroundStyle(Palette.danger)
                    .padding(.horizontal, 16)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }

            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    directionGuideCard

                    if showingEditor {
                        editorCard
                    }

                    if executor.shortcuts.isEmpty && !showingEditor {
                        VStack(spacing: 12) {
                            BlankSlate(
                                symbol: "bolt.horizontal",
                                title: "尚未登记快捷指令",
                                hint: "仅在此登记并启用的系统快捷指令才允许被 Bot 在前台调用。"
                            )
                            Button("添加第一条快捷指令") {
                                beginNew()
                            }
                            .buttonStyle(InkButton())
                            .frame(minHeight: 44)
                            .accessibilityIdentifier("add-first-shortcut")
                        }
                        .padding(.vertical, 12)
                    } else {
                        ForEach(executor.shortcuts) { item in
                            shortcutRow(item)
                        }
                    }
                }
                .padding(16)
            }
        }
        .sheetSurface()
    }

    private var directionGuideCard: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("双向联动说明", systemImage: "arrow.left.arrow.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Palette.ink)
            Text("• Bot 调本机：登记与系统「快捷指令」完全一致的名称；若快捷指令末尾包含「停止并输出」，结果会自动传回对话。\n• Siri / 操作按钮调 MausBot：在系统「快捷指令」中搜索 MausBot，可直接使用「向 MausBot 发消息」。")
                .font(.footnote)
                .foregroundStyle(Palette.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .toolCard()
    }

    private var editorCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(editingID == nil ? "添加授权快捷指令" : "编辑快捷指令")
                .font(.subheadline.weight(.semibold))

            VStack(alignment: .leading, spacing: 6) {
                Text("快捷指令名称（必填，需与系统「快捷指令」一致）")
                    .font(.caption)
                    .foregroundStyle(Palette.inkSecondary)
                TextField("例如：记录开销", text: $draftName)
                    .padding(.horizontal, 12)
                    .frame(minHeight: 44)
                    .background(Palette.inset, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .accessibilityLabel("快捷指令名称")
                    .accessibilityIdentifier("shortcut-name-input")
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("用途说明（供 Bot 理解何时调用）")
                    .font(.caption)
                    .foregroundStyle(Palette.inkSecondary)
                TextField("例如：将金额与备注记入记账表格", text: $draftSummary)
                    .padding(.horizontal, 12)
                    .frame(minHeight: 44)
                    .background(Palette.inset, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .accessibilityLabel("用途说明")
                    .accessibilityIdentifier("shortcut-summary-input")
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("入参提示（可选）")
                    .font(.caption)
                    .foregroundStyle(Palette.inkSecondary)
                TextField("例如：JSON 或「金额 备注」纯文本", text: $draftInputHint)
                    .padding(.horizontal, 12)
                    .frame(minHeight: 44)
                    .background(Palette.inset, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .accessibilityLabel("入参提示")
                    .accessibilityIdentifier("shortcut-hint-input")
            }

            Toggle("等待快捷指令回传输出", isOn: $draftReturnsOutput)
                .font(.subheadline)
                .frame(minHeight: 44)
                .accessibilityIdentifier("shortcut-returns-output")

            Toggle("每次运行前弹窗确认", isOn: $draftConfirmBeforeRun)
                .font(.subheadline)
                .frame(minHeight: 44)
                .accessibilityIdentifier("shortcut-confirm-before-run")

            HStack(spacing: 12) {
                Button("取消") {
                    showingEditor = false
                    editingID = nil
                    issue = nil
                }
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Palette.inkSecondary)
                .frame(minWidth: 64, minHeight: 44)
                .contentShape(Rectangle())
                .buttonStyle(.plain)

                Spacer()

                Button("保存") {
                    saveDraft()
                }
                .buttonStyle(InkButton())
                .frame(minHeight: 44)
                .accessibilityIdentifier("save-shortcut")
            }
        }
        .toolCard()
    }

    private func shortcutRow(_ item: PhoneShortcutRecord) -> some View {
        let modeText = [
            item.returnsOutput ? "回传输出" : "仅启动",
            item.confirmBeforeRun ? "运行前确认" : "直接运行",
        ].joined(separator: " · ")
        let subtitle = [item.summary.nonempty, modeText].compactMap { $0 }.joined(separator: " · ")
        return HStack(spacing: 10) {
            Toggle(isOn: Binding(
                get: { item.enabled },
                set: { enabled in
                    do {
                        issue = nil
                        try executor.setShortcutEnabled(enabled, id: item.id)
                    } catch {
                        issue = error.localizedDescription
                    }
                }
            )) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: item.name)
                        .font(.body.weight(.semibold))
                        .foregroundStyle(item.enabled ? Palette.ink : Palette.inkSecondary)
                    Text(verbatim: subtitle)
                        .font(.footnote)
                        .foregroundStyle(Palette.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .toggleStyle(.switch)
            .accessibilityIdentifier("shortcut-toggle-" + item.id.uuidString.lowercased())

            IconButton("pencil", "编辑快捷指令 \(item.name)", size: 15) {
                beginEdit(item)
            }
            .foregroundStyle(Palette.inkSecondary)
            .accessibilityIdentifier("shortcut-edit-" + item.id.uuidString.lowercased())

            IconButton("trash", "删除快捷指令 \(item.name)", size: 15) {
                do {
                    issue = nil
                    try executor.removeShortcut(id: item.id)
                } catch {
                    issue = error.localizedDescription
                }
            }
            .foregroundStyle(Palette.danger)
            .accessibilityIdentifier("shortcut-delete-" + item.id.uuidString.lowercased())
        }
        .toolCard()
    }

    private func beginNew() {
        issue = nil
        editingID = nil
        draftName = ""
        draftSummary = ""
        draftInputHint = ""
        draftReturnsOutput = true
        draftConfirmBeforeRun = true
        showingEditor = true
    }

    private func beginEdit(_ item: PhoneShortcutRecord) {
        issue = nil
        editingID = item.id
        draftName = item.name
        draftSummary = item.summary
        draftInputHint = item.inputHint
        draftReturnsOutput = item.returnsOutput
        draftConfirmBeforeRun = item.confirmBeforeRun
        showingEditor = true
    }

    private func saveDraft() {
        do {
            issue = nil
            let keepEnabled = editingID.flatMap { id in executor.shortcuts.first(where: { $0.id == id })?.enabled } ?? true
            try executor.saveShortcut(
                id: editingID,
                name: draftName,
                summary: draftSummary,
                inputHint: draftInputHint,
                returnsOutput: draftReturnsOutput,
                confirmBeforeRun: draftConfirmBeforeRun,
                enabled: keepEnabled
            )
            showingEditor = false
            editingID = nil
        } catch {
            issue = error.localizedDescription
        }
    }
}
