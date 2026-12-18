import AppIntents
import Foundation
import Observation

@MainActor @Observable
final class MausBotIntentRouter {
    static let shared = MausBotIntentRouter()
    var openConnectionsRequested = false

    func consumeConnectionsRequest() -> Bool {
        guard openConnectionsRequested else { return false }
        openConnectionsRequested = false
        return true
    }
}

struct AskMausBotIntent: AppIntent {
    static let title: LocalizedStringResource = "向 MausBot 发消息"
    static let description = IntentDescription("向已配对的 MausBot 发送问题或指令，并可等待返回文本回复，适用于操作按钮、Siri 与快捷指令自动化。")
    static let openAppWhenRun: Bool = false

    @Parameter(title: "消息内容", requestValueDialog: IntentDialog("你想对 MausBot 说什么？"))
    var prompt: String

    @Parameter(title: "指定 Bot 名称（可选）")
    var botName: String?

    @Parameter(title: "等待回复", default: true)
    var waitForReply: Bool

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let text = prompt.trimmed
        guard !text.isEmpty else {
            return .result(value: "", dialog: "请提供要发送给 MausBot 的消息内容。")
        }
        guard let connection = try CredentialStore.load() else {
            return .result(value: "", dialog: "MausBot 尚未配对工作区，请先打开 App 扫码连接。")
        }
        let server = Server(connection: connection)
        defer { Task { await server.disconnect() } }

        let fleet = try await server.fleet()
        let target: Peer?
        if let wanted = botName?.nonempty {
            target = fleet.bots.first { $0.name.compare(wanted, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame }
                ?? fleet.bots.first { $0.name.localizedCaseInsensitiveContains(wanted) }
        } else {
            target = fleet.bots.first { $0.chiefOfStaff == true } ?? fleet.bots.first
        }
        guard let bot = target else {
            return .result(value: "", dialog: "未找到匹配的 Bot。")
        }

        let thread = bot.primaryThread
        let outgoing = Outgoing(peer: bot, thread: thread, draft: Draft(text: text))
        let receipt = try await outgoing.send(using: server)
        let sentMessageID = receipt.message?.id
        let sentSendID = outgoing.id

        guard waitForReply else {
            let ack = "已发送给 \(bot.name)。"
            return .result(value: ack, dialog: IntentDialog(stringLiteral: ack))
        }

        for _ in 0..<18 {
            try await Task.sleep(for: .milliseconds(1200))
            let page = try await server.history(thread)
            guard let myIndex = page.messages.lastIndex(where: { msg in
                (sentMessageID != nil && msg.id == sentMessageID) || msg.sendId == sentSendID
            }) else {
                continue
            }
            let myID = page.messages[myIndex].id
            if let reply = page.messages[(myIndex + 1)...].last(where: { msg in
                msg.role == "bot" &&
                msg.kind == "text" &&
                msg.commentary != true &&
                msg.turnTerminal == true &&
                (msg.requestMessageId == nil || msg.requestMessageId == myID) &&
                msg.text?.nonempty != nil
            }), let answer = reply.text?.nonempty {
                let spoken = String(answer.prefix(600))
                return .result(value: answer, dialog: IntentDialog(stringLiteral: spoken))
            }
        }

        let pending = "已发送给 \(bot.name)，对方仍在思考，打开 MausBot 可查看完整回复。"
        return .result(value: pending, dialog: IntentDialog(stringLiteral: pending))
    }
}

struct OpenMausBotConnectionsIntent: AppIntent {
    static let title: LocalizedStringResource = "打开 MausBot 应用与连接"
    static let description = IntentDescription("打开 MausBot 的「应用与连接」管理面板。")
    static let openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        MausBotIntentRouter.shared.openConnectionsRequested = true
        return .result()
    }
}

struct MausBotAppShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AskMausBotIntent(),
            phrases: [
                "用 \(.applicationName) 发消息",
                "向 \(.applicationName) 提问",
            ],
            shortTitle: "向 MausBot 发消息",
            systemImageName: "bubble.left.and.text.bubble.right.fill"
        )
        AppShortcut(
            intent: OpenMausBotConnectionsIntent(),
            phrases: [
                "打开 \(.applicationName) 应用与连接",
            ],
            shortTitle: "应用与连接",
            systemImageName: "square.grid.2x2"
        )
    }
}
