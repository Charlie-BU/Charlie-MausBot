import SwiftUI

struct CallHistoryView: View {
    let message: Message
    let thread: String
    @State private var history: CallHistory?
    @State private var loading = false
    @State private var problem: String?
    @Environment(Workspace.self) private var model
    private var call: CallRecord? { message.call }

    var body: some View {
        VStack(spacing: 2) {
            SheetTitle("通话记录")
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    if let call {
                        HStack(spacing: 14) {
                            Image(systemName: "waveform").font(.title).foregroundStyle(Palette.accentText)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(call.title?.nonempty ?? model.selected?.name ?? "实时通话").font(.headline)
                                Text(call.startedAt.date.formatted(date: .abbreviated, time: .shortened) + " · " + WorkTime.clock(call.seconds))
                                    .font(.footnote).monospacedDigit().foregroundStyle(Palette.inkSecondary)
                            }
                        }.toolCard()
                        if loading { ProgressView().frame(maxWidth: .infinity) }
                        if let problem { Text(problem).font(.footnote).foregroundStyle(Palette.warning) }
                        if !loading && (problem != nil || history?.more == true) {
                            Button("补取更早的通话内容", systemImage: "arrow.clockwise") { Task { await load(call) } }
                                .textButton().foregroundStyle(Palette.accentText)
                        }
                        let entries = call.conversation(history?.messages ?? model.displayed.messages)
                        if entries.isEmpty && !loading {
                            BlankSlate(symbol: "waveform", title: "没有可显示的对话内容", hint: "这次通话没有保存可关联的文字记录。")
                        }
                        ForEach(entries) { entry in
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(entry.kind.rawValue).font(.footnote.weight(.medium))
                                        .foregroundStyle(entry.kind == .request ? Palette.inkSecondary : Palette.accentText)
                                    Spacer()
                                    Text(WorkTime.clock(WorkTime.seconds(entry.at - call.startedAt)))
                                        .monospacedDigit().font(.caption).foregroundStyle(Palette.inkTertiary)
                                }
                                if let message = entry.message { WorkStep(message: message, thread: thread) }
                                else { MarkdownView(text: entry.text, style: .callout).textSelection(.enabled) }
                            }.toolCard()
                        }
                    } else {
                        ToolNote(title: "通话", text: message.text?.nonempty ?? "实时通话")
                        Text("这条记录未保存通话标识，无法关联对话内容。").font(.subheadline).foregroundStyle(Palette.inkSecondary)
                    }
                }.padding(.horizontal, 16).padding(.bottom, 16)
            }
        }.sheetSurface()
        .task { if let call { await load(call) } }
    }

    private func load(_ call: CallRecord) async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        problem = nil
        #if DEBUG || VERIFICATION
        if model.preview { history = CallHistory(messages: model.displayed.messages, more: false, cursor: message.id); return }
        #endif
        do {
            history = try await (history ?? CallHistory(cursor: message.id))
                .loading(on: model.server, thread: thread, since: call.startedAt)
        } catch { if !Task.isCancelled { problem = "当前仅显示已加载的内容。" + error.localizedDescription } }
    }
}
