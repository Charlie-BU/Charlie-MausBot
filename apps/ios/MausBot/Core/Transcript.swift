import Foundation

struct Draft: Codable, Equatable {
    var text = ""
    var files: [Attachment] = []
    var replyID: String?
    var replyPreview: String?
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

struct TurnEnd: Equatable {
    let id: String
    let state: WorkRun.State
    let at: Double?
    let speaker: String?

    func covers(start: Double?, speaker next: String?) -> Bool {
        if let start, let at, start > at { return false }
        if let speaker, let next, next != speaker { return false }
        return true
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
    private(set) var completion: TurnEnd?
    private var retired: [String] = []
    private var serverStart: Double?
    var streaming: Bool {
        turnID != nil || live.contains { item in
            guard let id = item.turnId else { return true }
            return !retired.contains(id)
        }
    }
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
        let next = page.messages.filter { seen.insert($0.rowID).inserted }
        if messages != next { messages = next }
        for change in arrivals { upsert(change, patch: old[change.id] != nil) }
        settleLive()
        if let last = tail, last.turnId == turnID || last.turnCompletedAt != nil {
            settle(last)
        }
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
                if message.isMine { completion = nil }
                messages.append(message)
            }
        }
        if message.turnTerminal == true || message.turnSucceeded != nil || message.digest != nil {
            settle(message)
        }
        if !message.isMine, message.kind == "text" {
            live.removeAll {
                if message.itemId != nil { return $0.rowID == message.rowID }
                return $0.turnId == message.turnId && $0.text == message.text
            }
        }
    }

    private var tail: Message? {
        messages.last { $0.isMine || $0.turnId != nil || $0.digest != nil }
    }

    private mutating func retire(_ turn: String) {
        if retired.contains(turn) { return }
        retired.append(turn)
        if retired.count > 32 { retired.removeFirst() }
    }

    private mutating func settle(_ message: Message) {
        guard message.turnTerminal == true || message.turnSucceeded != nil || message.digest != nil,
              let turn = message.digest?.turnId ?? message.turnId,
              let latest = tail, !latest.isMine, (latest.digest?.turnId ?? latest.turnId) == turn else { return }
        let state: WorkRun.State
        if message.requestCancelled == true { state = .stopped }
        else if let ok = message.turnSucceeded { state = ok ? .finished : .failed }
        else { state = message.digest == nil ? .ended : .finished }
        finish(turn, state: state, at: message.turnCompletedAt ?? message.digest.map { _ in message.at },
               speaker: message.from?.botId)
    }

    // A runtime terminal can precede the saved answer and the roster's idle frame.
    private mutating func finish(_ turn: String, state: WorkRun.State, at: Double?, speaker: String?) {
        if let current = turnID ?? live.last?.turnId, turn != current { return }
        if let start = serverStart, let at, at < start { return }
        if retired.contains(turn) && completion?.id != turn { return }
        let previous = completion.flatMap { $0.id == turn ? $0 : nil }
        let final: WorkRun.State
        if latestRequestStopped || state == .stopped || previous?.state == .stopped { final = .stopped }
        else if state == .failed || previous?.state == .failed { final = .failed }
        else if state == .finished || previous?.state == .finished { final = .finished }
        else { final = .ended }
        completion = TurnEnd(id: turn, state: final, at: previous?.at ?? at, speaker: previous?.speaker ?? speaker)
        retire(turn)
        turnID = nil
        serverStart = nil
        live.removeAll { $0.turnId == turn && (final == .failed || final == .stopped || $0.commentary == true) }
        skippedBeginning = false
    }

    mutating func gap() {
        skippedBeginning = true
        completion = nil
        serverStart = nil
        retired.removeAll()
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
        let turn = update.turnId
        let ending = ["turn.completed", "cap.exhausted", "session.exited", "runtime.error"].contains(update.type)
        if let turn, retired.contains(turn), !(ending && completion?.id == turn) { return }
        if let turn, let current = turnID, current != turn && update.type != "turn.started" { return }
        switch update.type {
        case "turn.started":
            let start = update.timestamp
            if let start, let prior = serverStart ?? completion?.at, start < prior { return }
            if let current = turnID, current != turn {
                guard turn != nil else { return }
                retire(current)
            }
            if turn == nil { completion = nil }
            serverStart = start ?? (turnID == turn ? serverStart : nil)
            turnID = turn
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
            let source = update.turnId ?? turnID
            if source == nil && completion != nil { return }
            if let i = live.lastIndex(where: { $0.itemId == update.itemId && $0.turnId == source }) {
                if update.commentary == true { live[i].commentary = true }
                if completed { live[i].text = fragment }
                else { live[i].text?.append(fragment) }
            } else {
                if let item = update.itemId, messages.contains(where: {
                    $0.itemId == item && $0.turnId == source && !$0.isMine && $0.kind == "text"
                }) { return }
                let key = update.itemId ?? update.eventId ?? UUID().uuidString
                let author = sender.map { Message.Sender(name: $0.name, botId: $0.id) }
                live.append(Message(id: "stream-" + (source ?? "") + "-" + key, role: "bot", kind: "text", text: fragment,
                                    at: .nowMS, turnId: source, itemId: update.itemId, from: author, commentary: update.commentary))
            }
            if completed { skippedBeginning = false }
        case "turn.completed", "cap.exhausted", "session.exited", "runtime.error":
            guard update.type != "runtime.error" || update.terminal == true else { return }
            if update.type == "session.exited", turnID == nil, completion != nil { return }
            let at = update.timestamp
            let current = turnID ?? live.last?.turnId
            guard let id = turn ?? current else {
                live.removeAll { $0.turnId == nil }
                skippedBeginning = false
                return
            }
            if turn == nil && (serverStart == nil || at == nil) { return }
            if current == nil, completion?.id != id, let last = tail,
               last.isMine || (last.digest?.turnId ?? last.turnId) != id { return }
            let superseded = tail.map { $0.isMine && $0.requestCancelled != true && $0.turnId != id } == true
            let stopped = ["interrupted", "cancelled", "canceled"].contains(update.stopReason ?? "")
            let state: WorkRun.State
            if update.stopReason == "steered" || (stopped && superseded) { state = .ended }
            else if stopped { state = .stopped }
            else if update.type != "turn.completed" || update.ok == false { state = .failed }
            else { state = update.ok == true ? .finished : .ended }
            finish(id, state: state, at: at ?? .nowMS, speaker: update.botId)
        default: break
        }
    }
}
