import Foundation

struct TurnDigest: Codable, Equatable {
    let turnId: String
    let durationMs: Double
}

struct AutomationLine: Codable, Equatable {
    let routineId: String
    let name: String
    let scheduledFor: Double
    var runId: String?
    var trigger: String?
    var oneShot: Bool?
    var needsYou: Bool?
    var failed: Bool?
    var partial: Bool?
    var copyOf: String?
}

struct RunReceipt: Codable, Equatable {
    let routineId: String
    var oneShot: Bool?
    var routineName: String?
    var runId: String?
    var summary: String?
    var error: String?
    var status: String?
}

struct MessageOrigin: Equatable {
    var name: String
    var at: Double
    var symbol: String
    var status: String?
    var failed = false
}

extension Message {
    func origin(hidden: Set<String>, lastUserAt: Double?) -> MessageOrigin? {
        if let line = automation, line.oneShot != true, !hidden.contains(line.routineId) {
            let asking = line.needsYou == true && (card?.isOpen ?? (line.copyOf != nil || (lastUserAt ?? 0) <= at))
            let label = line.partial == true ? "部分完成" : line.failed == true ? "未完成" : asking ? "需要你处理" : nil
            return MessageOrigin(name: line.name, at: line.scheduledFor, symbol: "clock", status: label,
                                 failed: line.failed == true && line.partial != true)
        }
        if proactive == true { return MessageOrigin(name: "主动式", at: at, symbol: "sparkles") }
        return nil
    }

    struct ChatLink: Equatable {
        let owner: String
        let thread: String?
        let title: String
    }

    var chatLink: ChatLink? {
        if let ref = threadRef {
            return ChatLink(owner: ref.botId, thread: ref.threadId, title: ref.title)
        }
        if let comm {
            return ChatLink(owner: comm.groupId, thread: comm.threadId, title: "与 " + comm.withName + " 的协作")
        }
        return nil
    }

    var isToolStep: Bool {
        guard kind == "activity", let tool, failure == nil, relay == nil, threadRef == nil, comm == nil, dataResult == nil else { return false }
        return !["recovery:", "notice:", "stopped:"].contains { tool.name?.hasPrefix($0) == true }
    }

    var stepLabel: String {
        if kind == "compaction" { return "已整理上下文" }
        if let title = dataResult?.title { return title }
        if let comm { return "与 " + comm.withName + " 的协作" }
        return tool?.label?.nonempty ?? tool?.name?.nonempty ?? summary
    }
}

enum WorkTime {
    static func seconds(_ milliseconds: Double) -> Int {
        Int(max(0, min(3_155_760_000, milliseconds / 1000)))
    }

    static func clock(_ seconds: Int) -> String {
        if seconds >= 3600 {
            return String(format: "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60)
        }
        return String(format: "%d:%02d", seconds / 60, seconds % 60)
    }

    static func label(_ duration: Double?) -> String {
        let n = seconds(duration ?? 0)
        if n == 0 { return "已工作" }
        if n < 60 { return "已工作 \(n) 秒" }
        return String(format: "已工作 %d 分 %02d 秒", n / 60, n % 60)
    }
}

struct WorkRun: Identifiable {
    var id: String
    let turn: String
    enum State { case active, ended, finished, stopped, failed }
    let state: State
    var active: Bool { state == .active }
    let duration: Double?
    var steps: [Message]
}

indirect enum TimelineRow: Identifiable {
    case message(Message)
    case work(WorkRun)
    var id: String {
        switch self {
        case let .message(message): message.rowID
        case let .work(run): run.id
        }
    }
    var anchor: String {
        switch self {
        case .message(let message): message.id
        case .work(let run): run.steps.last?.id ?? id
        }
    }
    func contains(_ messageID: String) -> Bool {
        switch self {
        case .message(let message): message.id == messageID
        case .work(let run): run.steps.contains { $0.id == messageID }
        }
    }

    static func group(_ messages: [Message], busy: Bool = false, completion: TurnEnd? = nil, focus: String? = nil,
                      hidden: Set<String> = [], calendar: Calendar = .current) -> [TimelineRow] {
        let latest = messages.lastIndex(where: \.isMine)
        let latestTurn = messages.suffix(from: latest.map { $0 + 1 } ?? 0).last(where: { $0.turnId != nil })?.turnId
        var terminal: [String: Message] = [:]
        var reply: [String: String] = [:]
        var failed = Set<String>()
        for message in messages {
            if let turn = message.turnId, message.turnSucceeded == false || message.failure != nil { failed.insert(turn) }
            if let turn = message.turnId, message.role == "bot" && message.kind == "text" {
                reply[turn] = message.id
                if message.turnTerminal == true { terminal[turn] = message }
            }
            if busy, let turn = message.turnId, message.isToolStep { reply[turn] = nil }
            if let digest = message.digest, terminal[digest.turnId]?.turnTerminal != true { terminal[digest.turnId] = message }
        }
        var rows: [TimelineRow] = []
        rows.reserveCapacity(messages.count)
        var current: WorkRun?
        var folded = Set<String>()
        var request: Int?
        func flush() {
            if let current { rows.append(.work(current)) }
            current = nil
        }
        for (i, message) in messages.enumerated() {
            if message.reaction != nil || message.kind == "digest" { continue }
            if message.isMine { request = i }
            if message.isMine && message.automated == true && message.text?.hasPrefix("[Wait finished: ") == true { continue }
            if let run = message.routineRun, run.oneShot == true || hidden.contains(run.routineId) { continue }
            let end = message.turnId.flatMap { terminal[$0] }
            let narration = message.turnId.map {
                message.role == "bot" && message.kind == "text" && message.turnTerminal != true &&
                    message.attachments?.isEmpty != false && message.from == nil && message.helperIntro != true &&
                    message.card == nil && message.automation == nil && message.proactive != true &&
                    (end?.turnTerminal == true || reply[$0] != message.id || (busy && message.commentary == true))
            } ?? false
            let step = message.card == nil && (message.isToolStep || (message.ordinaryStep && message.tool == nil))
            guard narration || step else {
                flush()
                rows.append(.message(message))
                continue
            }
            if request != latest || (message.turnId != nil && latestTurn != nil && message.turnId != latestTurn) {
                if message.id == focus {
                    flush()
                    rows.append(.message(message))
                }
                continue
            }
            let prompt = request.map { messages[$0] }
            let key = message.turnId ?? latestTurn ?? message.requestMessageId ?? prompt?.id ?? "unassigned"
            let resolvedEnd = end ?? terminal[key]
            if current?.turn != key || current?.steps.first.map({ !calendar.isDate($0.at.date, inSameDayAs: message.at.date) }) == true {
                flush()
                let result = completion?.id == key ? completion : nil
                let ended = result?.at ?? resolvedEnd?.turnCompletedAt ?? resolvedEnd?.at ?? message.at
                let elapsed = resolvedEnd?.digest?.durationMs ?? max(0, ended - (prompt?.at ?? message.at))
                let id = folded.insert(key).inserted ? "work:" + key : "work-step:" + message.id
                let state: WorkRun.State
                if prompt?.requestCancelled == true || resolvedEnd?.requestCancelled == true || result?.state == .stopped { state = .stopped }
                else if failed.contains(key) { state = .failed }
                else if let result { state = result.state }
                else if busy && resolvedEnd == nil && key == latestTurn { state = .active }
                else { state = .finished }
                current = WorkRun(id: id, turn: key, state: state,
                                  duration: elapsed, steps: [])
            }
            current?.steps.append(message)
        }
        flush()
        return rows
    }
}

struct TimelineIndex {
    private struct StreamIdentity: Equatable {
        let id: String
        let commentary: Bool
    }
    private struct Signature: Equatable {
        var revision: UUID
        var pending: [String]
        var live: [StreamIdentity]
        var busy: Bool
        var completion: TurnEnd?
        var focus: String?
        var hidden: Set<String>
    }
    private var key: Signature?
    private var cached: [TimelineRow] = []
    private enum Location {
        case message(Int)
        case step(Int, Int)
    }
    private var streamLocations = [String: Location]()

    mutating func rows(_ source: Transcript, pending: [Outgoing], busy: Bool, focus: String?, hidden: Set<String>) -> [TimelineRow] {
        let identities = source.live.map { StreamIdentity(id: $0.id, commentary: $0.commentary == true) }
        let signature = Signature(revision: source.revision, pending: pending.map(\.id), live: identities,
                                  busy: busy, completion: source.completion, focus: focus, hidden: hidden)
        if signature != key {
            var items = source.messages
            if !pending.isEmpty { items += pending.map(\.optimistic) }
            if !source.live.isEmpty { items += source.live }
            cached = TimelineRow.group(items, busy: busy, completion: source.completion, focus: focus, hidden: hidden)
            streamLocations.removeAll(keepingCapacity: true)
            if !source.live.isEmpty {
                for (index, row) in cached.enumerated() {
                    switch row {
                    case .message(let message):
                        if message.id.hasPrefix("stream-") { streamLocations[message.id] = .message(index) }
                    case .work(let run):
                        for (step, item) in run.steps.enumerated() where item.id.hasPrefix("stream-") {
                            streamLocations[item.id] = .step(index, step)
                        }
                    }
                }
            }
            key = signature
        } else {
            for message in source.live {
                switch streamLocations[message.id] {
                case .message(let index):
                    if case .message(let old) = cached[index], old.text != message.text { cached[index] = .message(message) }
                case .step(let index, let step):
                    guard case .work(var run) = cached[index], run.steps[step].text != message.text else { continue }
                    run.steps[step] = message
                    cached[index] = .work(run)
                case nil: break
                }
            }
        }
        return cached
    }
}
