import Foundation

struct CallRecord: Codable, Equatable {
    struct Spoken: Codable, Equatable {
        let at: Double
        let text: String
    }
    let callId: String
    let startedAt: Double
    let endedAt: Double
    let seconds: Int
    var title: String?
    var spoken: [Spoken]?
    var endReason: String?

    struct Entry: Identifiable {
        enum Kind: String { case request = "你", answer = "回复", spoken = "口述", tool = "工具", approval = "审批" }
        let id: String
        let at: Double
        let kind: Kind
        let text: String
        var message: Message?
    }

    func conversation(_ messages: [Message]) -> [Entry] {
        let requests = Set(messages.lazy.filter { $0.isMine && $0.callId == callId }.map(\.id))
        var entries: [Entry] = []
        let lines = (spoken ?? []).sorted { $0.at < $1.at }
        var index = 0
        func speak(through time: Double) {
            while index < lines.count, lines[index].at <= time {
                let line = lines[index]
                entries.append(Entry(id: "spoken-\(index)", at: line.at, kind: .spoken, text: line.text))
                index += 1
            }
        }
        for message in messages {
            speak(through: message.at)
            if requests.contains(message.id) {
                if let text = message.text?.nonempty {
                    entries.append(Entry(id: message.id, at: message.at, kind: .request, text: text))
                }
                continue
            }
            guard let id = message.requestMessageId, requests.contains(id) else { continue }
            if message.role == "bot" && message.kind == "text", let text = message.text?.nonempty {
                entries.append(Entry(id: message.id, at: message.at, kind: .answer, text: text))
            } else if message.isToolStep && message.comm == nil && message.tool?.itemId != nil {
                entries.append(Entry(id: message.id, at: message.at, kind: .tool, text: message.stepLabel, message: message))
            } else if message.kind == "options", let card = message.card, card.requestId != nil,
                      let tool = card.tool, card.questionRequest == nil {
                entries.append(Entry(id: message.id, at: message.at, kind: .approval, text: card.title.nonempty ?? tool))
            }
        }
        speak(through: .infinity)
        return entries
    }
}

struct CallHistory {
    var messages: [Message] = []
    var more = true
    var cursor: String

    mutating func prepend(_ page: Page, since start: Double) {
        var ids = Set(messages.map(\.id))
        let unique = page.messages.filter { ids.insert($0.id).inserted }
        messages.insert(contentsOf: unique, at: 0)
        more = page.hasMore == true && !unique.isEmpty && (messages.first?.at ?? start) > start
        if let id = unique.first?.id { cursor = id }
    }

    func loading(on server: Server, thread: String, since start: Double) async throws -> Self {
        var history = self
        for _ in 0..<5 where history.more {
            let page: Page = try await server.get("threads/\(thread)/messages", ["limit": "160", "before": history.cursor])
            try Task.checkCancellation()
            history.prepend(page, since: start)
        }
        return history
    }
}
