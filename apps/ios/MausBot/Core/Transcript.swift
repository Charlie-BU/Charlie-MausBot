import Foundation

struct Draft: Codable, Equatable {
    var text = ""
    var files: [Attachment] = []
    var replyID: String?
    var editID: String?
    var nodes: [MentionNode]?
    var citations: [Citation]?
    var ready: Bool { text.nonempty != nil || !files.isEmpty || citations?.isEmpty == false }
    var composed: String {
        ([text.trimmed] + files.map(\.markup) + (citations ?? []).map(\.markup)).filter { !$0.isEmpty }.joined(separator: "\n\n")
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
        Message(id: "local-" + id, role: "user", kind: "text", text: body.citations == nil ? body.text.trimmed : body.composed, at: at,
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
            let picks = draft.pickedIDs
            if !picks.isEmpty { fields["mentions"] = picks }
        }
        return try await server.post(endpoint, fields)
    }
}

struct Transcript {
    let identity = UUID()
    private(set) var revision = UUID()
    private(set) var messages: [Message] = [] {
        didSet {
            revision = UUID()
            openCards = messages.filter { $0.card?.isOpen == true }
            let request = messages.last(where: \.isMine)
            latestUserAt = request?.at
            activeGoalAt = messages.last(where: { $0.goalRun?.running == true })?.at
            latestRequestStopped = messages.last?.requestCancelled == true || request?.requestCancelled == true
        }
    }
    private(set) var hasMore = false
    private(set) var live: [Message] = []
    private(set) var turnID: String? {
        didSet {
            if turnID != oldValue { observedTurnStart = turnID == nil ? nil : .nowMS }
        }
    }
    private(set) var observedTurnStart: Double?
    private(set) var activeGoalAt: Double?
    private var recent: Set<String> = []
    private var order: [String] = []
    private var skippedBeginning = false

    private(set) var openCards: [Message] = []
    private(set) var latestUserAt: Double?
    private(set) var latestRequestStopped = false
    var lastID: String? { messages.last?.id }

    mutating func replace(_ page: Page, preservingChangesSince previous: [Message]? = nil) {
        let old = Dictionary((previous ?? []).map { ($0.id, $0) }, uniquingKeysWith: { _, new in new })
        let arrivals = previous == nil ? [] : messages.filter { !$0.id.hasPrefix("local-") && $0 != old[$0.id] }
        hasMore = page.hasMore ?? false
        var seen = Set<String>()
        messages = page.messages.filter { seen.insert($0.rowID).inserted }
        for change in arrivals { upsert(change, patch: old[change.id] != nil) }
        settleLive()
    }

    mutating func prepend(_ page: Page) {
        var seen = Set(messages.map(\.rowID))
        let older = page.messages.filter { seen.insert($0.rowID).inserted }
        if !older.isEmpty { messages.insert(contentsOf: older, at: 0) }
        hasMore = !older.isEmpty && page.hasMore == true
    }

    mutating func upsert(_ message: Message, patch: Bool = false) {
        let key = message.rowID
        if let i = messages.lastIndex(where: { $0.id == message.id || $0.rowID == key }) {
            if messages[i] != message { messages[i] = message }
        } else if !patch {
            if message.ordinaryStep && message.tool == nil && message.text?.nonempty == nil { return }
            if let child = messages.firstIndex(where: { $0.parentId == message.id }) {
                if message.ordinaryStep && messages[child...].contains(where: \.isMine) { return }
                messages.insert(message, at: child)
            } else {
                if message.isMine, messages.contains(where: \.ordinaryStep) { messages.removeAll(where: \.ordinaryStep) }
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
            if update.itemType == "tool", let turn = update.turnId {
                for i in live.indices where live[i].turnId == turn { live[i].commentary = true }
            }
        case "content.delta", "item.completed":
            let completed = update.type == "item.completed"
            guard (completed ? update.itemType : update.streamKind) == "assistant_text",
                  !skippedBeginning || completed, let fragment = completed ? update.text : update.delta,
                  !fragment.isEmpty else { return }
            if let i = live.lastIndex(where: { $0.itemId == update.itemId && $0.turnId == update.turnId }) {
                if update.commentary == true { live[i].commentary = true }
                if completed { live[i].text = fragment }
                else { live[i].text?.append(fragment) }
            } else {
                if let item = update.itemId, messages.contains(where: {
                    $0.itemId == item && $0.turnId == update.turnId && !$0.isMine && $0.kind == "text"
                }) { return }
                let key = update.itemId ?? update.eventId ?? UUID().uuidString
                let author = sender.map { Message.Sender(name: $0.name, botId: $0.id) }
                live.append(Message(id: "stream-" + (update.turnId ?? "") + "-" + key, role: "bot", kind: "text", text: fragment,
                                    at: .nowMS, turnId: update.turnId, itemId: update.itemId, from: author, commentary: update.commentary))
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
