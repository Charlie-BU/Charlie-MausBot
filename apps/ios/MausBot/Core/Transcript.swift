import Foundation

struct Draft: Codable, Equatable {
    var text = ""
    var files: [Attachment] = []
    var replyID: String?
    var editID: String?
    var mentions: [String: String] = [:]
    var ready: Bool { text.nonempty != nil || !files.isEmpty }
    var composed: String {
        ([text.trimmed] + files.map(\.markup)).filter { !$0.isEmpty }.joined(separator: "\n\n")
    }
}

struct Outgoing: Codable, Equatable, Identifiable {
    let id: String
    let thread: String
    let route: String
    let draft: Draft
    let goalMode: Bool?
    let at: Double

    init(peer: Peer, thread: String, draft: Draft) {
        id = UUID().uuidString
        self.thread = thread
        route = peer.route
        self.draft = draft
        goalMode = draft.goal(for: peer) == nil ? nil : true
        at = .nowMS
    }

    private var body: Draft {
        guard goalMode == true else { return draft }
        var request = draft
        request.text = String(draft.text.dropFirst(5)).trimmed
        return request
    }

    var optimistic: Message {
        Message(id: "local-" + id, role: "user", kind: "text", text: body.text.trimmed, at: at,
                sendId: id, replyToId: draft.replyID, attachments: draft.files, channelMode: goalMode == true ? "goal" : nil)
    }

    func send(using server: Server) async throws -> Receipt {
        var fields: [String: any Sendable] = ["text": body.composed, "threadId": thread, "sendId": id]
        var endpoint = route + "/messages"
        if let edit = draft.editID {
            endpoint += "/\(edit)/edit"
        } else {
            if goalMode == true { fields["mode"] = "goal" }
            else if route.hasPrefix("groups/") { fields["mode"] = "chat" }
            fields["replyToId"] = draft.replyID
            let picks = body.pickedIDs
            if !picks.isEmpty { fields["mentions"] = picks }
        }
        return try await server.post(endpoint, fields)
    }
}

struct Transcript {
    private(set) var messages: [Message] = []
    private(set) var hasMore = false
    private(set) var live: [Message] = []
    private(set) var turnID: String?
    private var recent: Set<String> = []
    private var order: [String] = []
    private var skippedBeginning = false

    var openCards: [Message] { messages.filter { $0.card?.isOpen == true } }
    var lastID: String? { messages.last?.id }

    // The server marks the original request, which can precede a partial reply.
    var latestRequestStopped: Bool {
        messages.last?.requestCancelled == true || messages.last(where: \.isMine)?.requestCancelled == true
    }

    mutating func replace(_ page: Page, preservingChangesSince previous: [Message]? = nil) {
        let old = Dictionary((previous ?? []).map { ($0.id, $0) }, uniquingKeysWith: { _, new in new })
        let arrivals = messages.filter { !$0.id.hasPrefix("local-") && $0 != old[$0.id] }
        messages = []
        hasMore = page.hasMore ?? false
        var seen = Set<String>()
        for message in page.messages where seen.insert(message.rowID).inserted {
            messages.append(message)
        }
        if previous != nil {
            for change in arrivals { upsert(change, patch: old[change.id] != nil) }
        }
        settleLive()
    }

    mutating func prepend(_ page: Page) {
        var seen = Set(messages.map(\.rowID))
        let older = page.messages.filter { seen.insert($0.rowID).inserted }
        messages.insert(contentsOf: older, at: 0)
        hasMore = !older.isEmpty && page.hasMore == true
    }

    mutating func upsert(_ message: Message, patch: Bool = false) {
        if let i = messages.lastIndex(where: { $0.id == message.id || $0.rowID == message.rowID }) {
            messages[i] = message
        } else if !patch {
            if message.ordinaryStep && message.tool == nil { return }
            if let child = messages.firstIndex(where: { $0.parentId == message.id }) {
                if message.ordinaryStep && messages[child...].contains(where: \.isMine) { return }
                messages.insert(message, at: child)
            } else {
                if message.isMine { messages.removeAll(where: \.ordinaryStep) }
                messages.append(message)
            }
        }
        if !message.isMine, message.kind == "text" {
            live.removeAll {
                if message.itemId != nil { return $0.rowID == message.rowID }
                return $0.turnId == message.turnId && $0.text == message.text
            }
        }
    }

    mutating func gap() {
        skippedBeginning = true
        live = []
        turnID = nil
    }

    private mutating func settleLive() {
        guard !live.isEmpty else { return }
        let saved = Set(messages.map(\.rowID))
        live.removeAll { saved.contains($0.rowID) }
    }

    mutating func apply(_ update: RuntimeChange, sender: Peer?) {
        if let eventID = update.eventId {
            guard recent.insert(eventID).inserted else { return }
            order.append(eventID)
            if order.count > 4096 {
                recent.subtract(order.prefix(1024))
                order.removeFirst(1024)
            }
        }
        switch update.type {
        case "turn.started":
            turnID = update.turnId
            skippedBeginning = false
            live.removeAll { $0.turnId != update.turnId }
        case "item.started":
            skippedBeginning = false
        case "content.delta", "item.completed":
            let completed = update.type == "item.completed"
            guard (completed ? update.itemType : update.streamKind) == "assistant_text",
                  !skippedBeginning || completed, let fragment = completed ? update.text : update.delta,
                  !fragment.isEmpty else { return }
            if let i = live.lastIndex(where: { $0.itemId == update.itemId && $0.turnId == update.turnId }) {
                if completed { live[i].text = fragment }
                else { live[i].text?.append(fragment) }
            } else {
                if let item = update.itemId, messages.contains(where: {
                    $0.itemId == item && $0.turnId == update.turnId && !$0.isMine && $0.kind == "text"
                }) { return }
                let key = update.itemId ?? update.eventId ?? UUID().uuidString
                let author = sender.map { Message.Sender(name: $0.name, botId: $0.id) }
                live.append(Message(id: "stream-" + (update.turnId ?? "") + "-" + key, role: "bot", kind: "text", text: fragment,
                                    at: .nowMS, turnId: update.turnId, itemId: update.itemId, from: author))
            }
            if completed { skippedBeginning = false }
        case "turn.completed", "cap.exhausted", "session.exited", "runtime.error":
            guard update.type != "runtime.error" || update.terminal == true else { return }
            if turnID == update.turnId || update.turnId == nil { turnID = nil }
            live.removeAll { update.turnId == nil || $0.turnId == update.turnId }
            skippedBeginning = false
        default: break
        }
    }
}

enum TimelineRow: Identifiable {
    case message(Message)
    case work([Message])
    var id: String {
        switch self {
        case let .message(message): return message.rowID
        case let .work(steps): return "work:" + (steps.first?.id ?? "")
        }
    }
    func contains(_ messageID: String) -> Bool {
        switch self {
        case .message(let message): return message.id == messageID
        case .work(let steps): return steps.contains { $0.id == messageID }
        }
    }
    static func group(_ messages: [Message]) -> [TimelineRow] {
        var rows: [TimelineRow] = []
        var steps: [Message] = []
        for message in messages {
            if message.kind == "digest" || message.reaction != nil { continue }
            if message.ordinaryStep || message.kind == "compaction" {
                if let turn = steps.first?.turnId, turn != message.turnId {
                    rows.append(.work(steps))
                    steps = []
                }
                steps.append(message)
            } else {
                if !steps.isEmpty { rows.append(.work(steps)); steps = [] }
                rows.append(.message(message))
            }
        }
        if !steps.isEmpty { rows.append(.work(steps)) }
        return rows
    }
}
