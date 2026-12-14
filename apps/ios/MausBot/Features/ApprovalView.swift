import SwiftUI

struct ApprovalView: View {
    let message: Message
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var selected: [Int: [Int]] = [:]
    @State private var custom: [Int: String] = [:]
    @State private var sending = false
    @State private var confirming = false

    private var questions: [ChoiceQuestion] {
        guard let card = message.card, !card.permission else { return [] }
        if let list = card.questionRequest { return list.questions }
        return [ChoiceQuestion(question: card.title, custom: card.fixedOptions != true,
                               options: (card.options ?? []).map { ChoiceQuestion.Option(label: $0) })]
    }

    private var answer: String? {
        let replies = questions.enumerated().map { i, question in
            var chosen = (selected[i] ?? []).compactMap { index -> String? in
                question.options.indices.contains(index) ? question.options[index].label : nil
            }
            if let value = custom[i]?.nonempty { chosen.append(value) }
            return chosen
        }
        if let form = message.card?.questionRequest { return form.response(replies) }
        return replies.first?.first?.nonempty
    }

    private var current: Bool {
        model.displayed.openCards.contains { $0.id == message.id && $0.card == message.card }
    }

    var body: some View {
        VStack(spacing: 8) {
            SheetTitle(message.card?.permission == true ? "权限请求" : "等你回复", busy: sending)
            if let card = message.card, current || sending {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        if let peer = model.selected {
                            PanelRow(peer: peer, title: peer.name, detail: model.currentTask?.label) { EmptyView() }
                        }
                        if card.needsDesktop || card.permission || card.questionRequest != nil {
                            Text(verbatim: card.title).font(.title3.bold()).textSelection(.enabled)
                        }
                        if let tool = card.tool, card.permission {
                            Text(verbatim: tool).font(.system(.subheadline, design: .monospaced)).foregroundStyle(Palette.inkSecondary)
                        }
                        if let detail = card.subtitle?.nonempty, card.title != detail {
                            Text(verbatim: detail).textSelection(.enabled)
                        }
                        if let note = card.held { Text(note).foregroundStyle(Palette.warning) }
                        if card.approvalScope == "local-computer" {
                            Label("此操作将在你的电脑上执行。", systemImage: "desktopcomputer").foregroundStyle(Palette.warning)
                        }
                        if card.needsDesktop {
                            Label("此请求需要审阅完整变更，请在电脑端确认。", systemImage: "macbook")
                                .font(.subheadline).foregroundStyle(Palette.inkSecondary)
                        } else if !card.permission {
                            ForEach(questions.indices, id: \.self) { i in choices(questions[i], i) }
                        }
                    }.frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20).padding(.bottom, 20)
                }.scrollDismissesKeyboard(.interactively)
                if !card.needsDesktop {
                    HStack {
                        if card.permission {
                            Button("拒绝", role: .destructive) { submit("deny") }
                                .foregroundStyle(Palette.danger).frame(minWidth: 88, minHeight: 44)
                            Spacer()
                            Button("允许一次") { confirming = true }.buttonStyle(InkButton())
                        } else {
                            Button {
                                submit("answer")
                            } label: {
                                Text(sending ? "提交中…" : "提交回答").frame(maxWidth: .infinity)
                            }.buttonStyle(InkButton()).disabled(answer == nil)
                                .accessibilityIdentifier("submit-answer")
                        }
                    }.disabled(sending || !model.online || !current).padding(.horizontal, 20).padding(.bottom, 12)
                }
            } else {
                BlankSlate(symbol: "checkmark.circle", title: "请求已结束", hint: "这条请求已失效或已在其他设备上处理。")
            }
        }.sheetSurface().interactiveDismissDisabled(sending)
            .confirmationDialog("允许 \(model.selected?.name ?? "Bot") 执行这一次操作？", isPresented: $confirming, titleVisibility: .visible) {
                Button("允许一次") { submit("allow") }
                Button("取消", role: .cancel) {}
            } message: { Text(message.card?.title ?? "") }
    }

    private func choices(_ question: ChoiceQuestion, _ i: Int) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(question.question).font(.headline).padding(.bottom, 5)
            if question.multiSelect == true { Text("可多选").font(.footnote).foregroundStyle(Palette.inkSecondary) }
            ForEach(question.options.indices, id: \.self) { j in
                let option = question.options[j]
                let on = selected[i]?.contains(j) == true
                Button {
                    if question.multiSelect == true {
                        if on { selected[i]?.removeAll { $0 == j } }
                        else { selected[i, default: []].append(j) }
                    } else {
                        selected[i] = on ? [] : [j]
                        custom[i] = nil
                    }
                } label: {
                    PanelRow(title: option.label, detail: option.description) {
                        SelectionMark(selected: on)
                    }.background(on ? Palette.accent.opacity(0.11) : Palette.panel, in: RoundedRectangle(cornerRadius: 14))
                }
                .animation(reduced ? nil : MausMotion.message, value: on)
                .accessibilityAddTraits(on ? .isSelected : [])
                .accessibilityIdentifier("answer-\(i)-\(j)")
            }
            if question.custom != false {
                TextField("填写回答", text: Binding(get: { custom[i] ?? "" }, set: { value in
                    custom[i] = value
                    if value.nonempty != nil && question.multiSelect != true { selected[i] = [] }
                }), axis: .vertical)
                .textFieldStyle(.plain).lineLimit(1...5).padding(.vertical, 9).fieldSurface()
                if (custom[i]?.utf16.count ?? 0) > 2000 {
                    Text("回答不能超过 2000 个字符。").font(.footnote).foregroundStyle(Palette.danger)
                }
            }
        }
    }

    private func submit(_ behavior: String) {
        guard current, !sending else { return }
        let response = answer
        sending = true
        Task {
            defer { sending = false }
            do {
                try await model.respond(message, behavior: behavior, answer: response)
                dismiss()
            } catch { model.report(error) }
        }
    }
}
