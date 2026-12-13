import SwiftUI

struct PinsView: View {
    let thread: String
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var pins: [String: Message] = [:]
    @State private var loading = false
    @State private var issue: String?

    var body: some View {
        VStack(spacing: 8) {
            SheetTitle("置顶消息")
            if let issue {
                Text(issue).font(.maus(13)).foregroundStyle(Palette.inkSecondary).padding(.horizontal)
            }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 4) {
                    ForEach(model.pinnedMessages, id: \.self) { id in
                        let saved = model.history.messages.first(where: { $0.id == id }) ?? pins[id]
                        HStack(spacing: 0) {
                            Button {
                                guard thread == model.thread else { return }
                                model.reload(message: id)
                                dismiss()
                            } label: {
                                VStack(alignment: .leading, spacing: 5) {
                                    if let saved {
                                        HStack {
                                            Text(saved.isMine ? "我" : model.selected?.name ?? "Bot")
                                            Text(saved.at.date, format: .dateTime.month().day().hour().minute())
                                        }.font(.maus(12)).foregroundStyle(Palette.inkSecondary)
                                        Text(verbatim: saved.shortText).font(.maus(15)).lineLimit(3)
                                    } else {
                                        Text(loading ? "正在读取…" : "前往置顶消息").font(.maus(14))
                                    }
                                }
                                .multilineTextAlignment(.leading).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                                .padding(.vertical, 10).padding(.leading, 14).contentShape(Rectangle())
                            }
                            .disabled(!model.online && saved == nil)
                            .accessibilityIdentifier("open-pin-" + id)
                            if model.canPinMessages {
                                IconButton("pin.slash", "取消置顶", size: 15) {
                                    Task { await model.setPin(id, pinned: false, in: thread) }
                                }
                                .foregroundStyle(Palette.inkSecondary)
                                .disabled(!model.online || model.updating.contains("pin-" + id))
                                .accessibilityIdentifier("remove-pin-" + id)
                            }
                        }
                        .background(Palette.panel, in: RoundedRectangle(cornerRadius: 16))
                    }
                }.padding(.horizontal, 14)
            }
        }
        .sheetSurface()
        .onChange(of: model.thread) { dismiss() }
        .onChange(of: model.pinnedMessages.isEmpty) { if model.pinnedMessages.isEmpty { dismiss() } }
        .task(id: model.hasLiveServer) {
            guard model.hasLiveServer, model.selected?.isGroup == false else { return }
            loading = true
            defer { if !Task.isCancelled { loading = false } }
            do {
                let page: Page = try await model.server.get("threads/\(thread)/messages", ["view": "pins"])
                try Task.checkCancellation()
                pins = Dictionary(page.messages.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
                issue = nil
            } catch { if !Task.isCancelled { issue = error.localizedDescription } }
        }
    }
}
