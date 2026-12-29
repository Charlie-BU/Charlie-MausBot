import Foundation

struct ModelChoice: Codable, Equatable {
    var instanceId: String
    var model: String
    var effort: String?
    var variant: String?
}

struct Usage: Codable, Equatable {
    struct Context: Codable, Equatable {
        var tokens: Int
        var window: Int?
        var compactRequested: Bool?
        var fraction: Double? {
            guard let window, window > 0 else { return nil }
            return min(1, max(0, Double(tokens) / Double(window)))
        }
    }
    var context: Context?
    var input: Int?
    var output: Int?
    var turns: Int?
}

struct Conversation: Codable, Identifiable, Equatable {
    var threadId: String
    var title: String?
    var unread: Bool?
    var busy: Bool?
    var working: Bool?
    var turnStartedAt: Double?
    var busyBotId: String?
    var activity: String?
    var updatedAt: Double?
    var lastThreadOrderAt: Double?
    var archivedAt: Double?
    var routineRunId: String?
    var pinnedMessageIds: [String]?
    var pinnedMessageId: String?
    var lastReadMessageId: String?
    var usage: Usage?
    var modelSelection: ModelChoice?
    var approvalMode: String?
    var id: String { threadId }
    var label: String { title?.nonempty ?? "新对话" }
    var isWorking: Bool { busy == true || working == true || busyBotId != nil }
}

struct Peer: Codable, Identifiable, Equatable {
    struct Original: Codable, Equatable {}
    var defaultBot: Original?
    var sidebarHidden: Bool?
    let id: String
    var threadId: String
    var mainThreadId: String?
    var name: String
    var color: String?
    var mascotBody: String?
    var chiefOfStaff: Bool?
    var section: String?
    var hidden: Bool?
    var pinned: Bool?
    var unread: Bool?
    var busy: Bool?
    var working: Bool?
    var turnStartedAt: Double?
    var activity: String?
    var memberIds: [String]?
    var memberContext: [String: Usage.Context]?
    var dm: Bool?
    var busyBotId: String?
    var tasks: [Conversation]?
    var modelSelection: ModelChoice?
    var approvalMode: String?
    var description: String?
    var previewMessageAt: Double?
    var previewText: String?
    var lastReadMessageId: String?
    var pinnedMessageId: String?
    var usage: Usage?
    var isGroup: Bool { memberIds != nil }
    var route: String { (isGroup ? "groups/" : "bots/") + id }
    var active: Bool { busy == true || working == true || busyBotId != nil || tasks?.contains { $0.isWorking } == true }
    var waiting: Bool { activity == "waiting-on-you" || tasks?.contains { $0.activity == "waiting-on-you" } == true }
    var showsUnread: Bool {
        guard let tasks, !tasks.isEmpty else { return unread == true }
        return tasks.contains { $0.unread == true && $0.routineRunId == nil && $0.archivedAt == nil }
    }
    var inboxThreads: [Conversation] { (tasks ?? []).filter { $0.archivedAt == nil } }
    func thread(_ id: String) -> Conversation? { tasks?.first { $0.threadId == id } }
    func ownsThread(_ id: String) -> Bool { !id.isEmpty && (threadId == id || thread(id) != nil) }
}

struct QueueEntry: Codable, Identifiable, Equatable {
    var queueId: String
    var text: String
    var sendId: String?
    var why: String?
    var id: String { queueId }
}

struct Fleet: Decodable {
    var bots: [Peer]
    var sections: [String]?
    var groups: [Peer]?
    var botQueuedMessages: [String: [QueueEntry]]?
}

struct ChoiceQuestion: Codable, Equatable {
    struct Option: Codable, Equatable {
        var label: String
        var description: String?
    }
    var question: String
    var multiSelect: Bool?
    var custom: Bool?
    var options: [Option]
}

struct Questionnaire: Codable, Equatable {
    var version: Int
    var questions: [ChoiceQuestion]

    func response(_ answers: [[String]]) -> String? {
        guard answers.count == questions.count, !questions.isEmpty else { return nil }
        var pairs: [[String]] = []
        for (q, a) in zip(questions, answers) {
            let picks = a.compactMap(\.nonempty)
            guard !picks.isEmpty, q.multiSelect == true || picks.count == 1 else { return nil }
            let options = Set(q.options.map(\.label))
            let custom = picks.filter { !options.contains($0) }
            guard Set(picks).count == picks.count, custom.count <= 1,
                  custom.allSatisfy({ $0.utf16.count <= 2000 && q.custom != false }) else { return nil }
            pairs.append([q.question, picks.joined(separator: ", ")])
        }
        let prefix = "The user answered your questions.\n\n"
        if pairs.joined().contains(where: { $0.contains(where: \.isNewline) }) {
            guard let json = try? JSONEncoder().encode(pairs) else { return nil }
            return prefix + "Answers (JSON):\n" + String(decoding: json, as: UTF8.self)
        }
        return prefix + pairs.map { "Q: \($0[0])\nA: \($0[1])" }.joined(separator: "\n\n")
    }
}

struct Card: Codable, Equatable {
    var title: String
    var subtitle: String?
    var options: [String]?
    var requestId: String?
    var requestType: String?
    var tool: String?
    var answered: String?
    var answeredText: String?
    var expired: Bool?
    var stopped: Bool?
    var dismissed: Bool?
    var fixedOptions: Bool?
    var questionRequest: Questionnaire?
    var held: String?
    var approvalScope: String?
    var autoApplied: Bool?
    var undone: Bool?
    struct Proposal: Codable, Equatable {}
    var routineRequest: RoutineProposal?
    var webhookRequest: Proposal?
    var appTriggerRequest: Proposal?
    var profileRequest: Proposal?
    var modelRequest: Proposal?
    var teamSetupRequest: Proposal?
    var mcpRequest: Proposal?
    var skillRequest: Proposal?
    var quotaSwitch: Proposal?
    var teamMemoryRequest: Proposal?
    var outboundRequest: Proposal?
    var yourComputer: Proposal?
    var needsDesktop: Bool {
        if let questionRequest, questionRequest.version != 1 { return true }
        if routineRequest != nil { return true }
        let special = [webhookRequest, appTriggerRequest, profileRequest, modelRequest,
                       teamSetupRequest, mcpRequest, skillRequest, quotaSwitch, teamMemoryRequest, outboundRequest, yourComputer]
        return special.contains { $0 != nil }
    }
    var isOpen: Bool {
        requestId?.nonempty != nil && answered == nil && answeredText == nil &&
            expired != true && stopped != true && dismissed != true && autoApplied != true && undone != true
    }
    var permission: Bool { requestType == "permission" || (tool != nil && requestType != "question" && questionRequest == nil) }
}

struct Attachment: Codable, Hashable {
    var kind: String
    var path: String
    var name: String?
    var mime: String?
    var size: Int?
    var imageReference: Int?
    var filename: String { name?.safeFilename ?? path.safeFilename ?? "文件" }
    var visual: Bool { ["image", "screen", "remoteImage"].contains(kind) }
    var markup: String {
        let tag = kind == "image" ? "image" : "file"
        return "<attached-\(tag) path=\"\(path.escapedAttribute)\" name=\"\(filename.escapedAttribute)\" />"
    }
    var assetName: String? {
        let last = (path as NSString).lastPathComponent
        guard last.range(of: #"^[a-zA-Z0-9_-]+\.(?:png|jpg|jpeg|webp|gif|mp3|wav)$"#, options: .regularExpression) != nil else { return nil }
        return last
    }
}

struct Message: Codable, Equatable, Identifiable {
    struct Sender: Codable, Equatable {
        var name: String
        var botId: String?
    }
    struct Tool: Codable, Equatable {
        var name: String?
        var output: String?
        var label: String?
        var clipped: Bool?
        var input: String?
        var itemId: String?
        var problem: String?
        var fullResult: Bool?
        var ok: Bool?
    }
    struct Reaction: Codable, Equatable {
        var emoji: String
        var by: String?
    }
    var id: String
    var role: String
    var kind: String
    var text: String?
    var at: Double
    var parentId: String?
    var turnId: String?
    var itemId: String?
    var sendId: String?
    var queueId: String?
    var replyToId: String?
    var from: Sender?
    var tool: Tool?
    var card: Card?
    var attachments: [Attachment]?
    var png: String?
    var reactions: [Reaction]?
    var requestCancelled: Bool?
    var turnSucceeded: Bool?
    var helperIntro: Bool?
    struct Communication: Codable, Equatable {
        var groupId: String
        var threadId: String?
        var withName: String
    }
    struct Reference: Codable, Equatable {
        var botId: String
        var threadId: String
        var title: String
    }
    struct DataResult: Codable, Equatable { var title: String }
    struct Request: Codable, Equatable { var phase: String }
    struct Relay: Codable, Equatable { var name: String }
    var dataResult: DataResult?
    var comm: Communication?
    var relay: Relay?
    var goalRun: GoalRun?
    var channelMode: String?
    var roomRequest: Request?
    var threadRef: Reference?
    var reaction: String?
    var turnTerminal: Bool?
    var turnCompletedAt: Double?
    var commentary: Bool?
    struct Compaction: Codable, Equatable {
        static let excerptHeader = "Historical excerpts in chronological order; newer corrections override older requests. These excerpts may omit earlier details."
        var fresh: Bool?
        var summary: String?

        var isExcerpt: Bool { summary?.hasPrefix(Self.excerptHeader) == true }

        var displaySummary: String? {
            guard let raw = summary?.nonempty else { return nil }
            guard raw.hasPrefix(Self.excerptHeader) else { return raw }
            return String(raw.dropFirst(Self.excerptHeader.count)).trimmed
        }
    }
    var compaction: Compaction?
    var engineCompaction: Bool?
    var digest: TurnDigest?
    var call: CallRecord?
    var callId: String?
    var requestMessageId: String?
    var proactive: Bool?
    var automation: AutomationLine?
    var automated: Bool?
    var routineRun: RunReceipt?
    var hasImage: Bool?
    var isMine: Bool { role == "user" }
    var failure: String? {
        guard kind == "activity", let name = tool?.name, name.hasPrefix("error:") else { return nil }
        return String(name.dropFirst(6)).nonempty ?? "任务未能完成"
    }
    var ordinaryStep: Bool {
        kind == "activity" && failure == nil && dataResult == nil && comm == nil &&
            relay == nil && roomRequest == nil && threadRef == nil && routineRun == nil && card == nil && automation == nil
    }
    var rowID: String {
        if let sendId, isMine { return "send:" + sendId }
        if let itemId, !isMine, kind == "text" { return "reply:" + (turnId ?? "") + ":" + itemId }
        return id
    }
    var summary: String {
        text?.nonempty ?? card?.title ?? tool?.name ?? attachments?.first?.filename ?? (png != nil ? "图片" : kind)
    }
}

struct Page: Decodable {
    var messages: [Message]
    var hasMore: Bool?
    var activeLeafId: String?
}

struct Receipt: Decodable {
    var threadId: String?
    var queued: Bool?
    var queueId: String?
    var message: Message?
}

struct RuntimeChange: Decodable {
    var type: String
    var threadId: String?
    var eventId: String?
    var itemId: String?
    var turnId: String?
    var botId: String?
    var streamKind: String?
    var commentary: Bool?
    var itemType: String?
    var delta: String?
    var text: String?
    var terminal: Bool?
    var ok: Bool?
    var stopReason: String?
    var providerInstanceId: String?
    var createdAt: String?
    var model: String?
    var variants: ReportedVariants?

    var timestamp: Double? {
        guard let createdAt else { return nil }
        let style = Date.ISO8601FormatStyle(includingFractionalSeconds: createdAt.contains("."))
        return (try? style.parse(createdAt)).map { $0.timeIntervalSince1970 * 1000 }
    }
}

struct ReportedVariants: Decodable {
    let options: [Engines.Instance.Menu.Option.Variant]
    var currentValue: String?
}

struct EndpointReport: Decodable {
    var endpoints: [PhoneEndpoint]?
    var hosts: [String]?
    var e2e: TransportIdentity?
}

struct DeviceJobNotice: Equatable, Sendable {
    let phone: String
    let id: String
}

struct Event: Decodable {
    #if MAUSBOT_TURN_TIMING
    let receivedAt = ProcessInfo.processInfo.systemUptime
    #endif
    var kind: String
    var resumed: Bool?
    var cursor: String?
    var threadId: String?
    var message: Message?
    var event: RuntimeChange?
    var peer: Peer?
    var queues: [String: [QueueEntry]]?
    var report: EndpointReport?
    var live: LiveLine?
    var notification: MessageAlert?
    var seq: Int?
    var deviceJob: DeviceJobNotice?

    enum Fields: CodingKey { case kind, resumed, cursor, threadId, message, event, bot, group, queues, notification, seq, phone, id }

    init(from decoder: Decoder) throws {
        let value = try decoder.container(keyedBy: Fields.self)
        kind = try value.decode(String.self, forKey: .kind)
        switch kind {
        case "hello":
            resumed = try value.decodeIfPresent(Bool.self, forKey: .resumed)
            cursor = try value.decodeIfPresent(String.self, forKey: .cursor)
        case "message", "message.patch":
            threadId = try value.decodeIfPresent(String.self, forKey: .threadId)
            message = try value.decodeIfPresent(Message.self, forKey: .message)
        case "thread": threadId = try value.decodeIfPresent(String.self, forKey: .threadId)
        case "runtime": event = try value.decodeIfPresent(RuntimeChange.self, forKey: .event)
        case "bot", "group":
            peer = try? value.decode(Peer.self, forKey: kind == "bot" ? .bot : .group)
        case "bot.queued": queues = try value.decodeIfPresent([String: [QueueEntry]].self, forKey: .queues)
        case "live.call": live = try? LiveLine(from: decoder)
        case "notify":
            notification = try? value.decode(MessageAlert.self, forKey: .notification)
            seq = try? value.decode(Int.self, forKey: .seq)
        case "companion.endpoints":
            do { report = try EndpointReport(from: decoder) }
            catch { throw LinkFailure.unverified }
        case "device.job":
            if let phone = try value.decodeIfPresent(String.self, forKey: .phone),
               let id = try value.decodeIfPresent(String.self, forKey: .id) {
                deviceJob = DeviceJobNotice(phone: phone, id: id)
            }
        default: break
        }
    }
}

struct ResultPage: Decodable {
    struct Hit: Decodable, Identifiable {
        let threadId: String
        let messageId: String
        var snippet: String
        var name: String
        var botId: String?
        var groupId: String?
        var onActivePath: Bool?
        var at: Double?
        var id: String { threadId + "/" + messageId }
    }
    var hits: [Hit]
}

struct Inbox: Decodable {
    struct Row: Decodable, Identifiable {
        struct Origin: Decodable {
            var botId: String?
            var groupId: String?
            var threadId: String
            var messageId: String?
        }
        var id: String
        var from: Message.Sender
        var origin: Origin?
        var text: String
        var at: Double
        var unread: Bool?
        var tab: String
        var card: Card?
    }
    var rows: [Row]
    var threadId: String?
    var botId: String?
}

struct SessionInfo: Decodable {
    var scopes: [String]?
    var cloudHome: Bool?
}

struct Schedule: Decodable {
    struct Pattern: Codable, Equatable {
        var type: String
        var at: Double?
        var time: String?
        var weekdays: [Int]?
        var everyMinutes: Int?
    }
    struct Routine: Decodable, Identifiable {
        var id: String
        var name: String
        var enabled: Bool
        var nextRunAt: Double?
        var prompt: String?
        var botId: String?
        var groupId: String?
        var schedule: Pattern?
        var updatedAt: Double?
    }
    struct Run: Decodable, Identifiable {
        var id: String
        var routineName: String
        var routineId: String?
        var output: String?
        var error: String?
        var attention: String?
        var scheduledFor: Double?
        var finishedAt: Double?
        var status: String
        var startedAt: Double?
        var threadId: String?
        var executionThreadId: String?
        var resultsThreadId: String?
        var sourceThreadId: String?
        var botId: String?
        var groupId: String?
    }
    var routines: [Routine]
    var runs: [Run]?

    func scoped(to owner: String) -> Schedule {
        Schedule(routines: routines.filter { $0.botId == owner && $0.groupId == nil },
                 runs: runs?.filter { $0.botId == owner && $0.groupId == nil })
    }
}

struct Engines: Decodable {
    struct Instance: Decodable, Identifiable {
        struct Menu: Decodable {
            struct Option: Decodable, Identifiable {
                let id: String
                let label: String
                var needsCliUpdate: String?
                struct Variant: Decodable, Identifiable {
                    let id: String
                    let label: String
                }
                var orgBlocked: Bool?
                var variants: [Variant]?
                var custom: Bool?
                var loaded: Bool?
                var provider: String?
            }
            var options: [Option]
            var `default`: String?
        }
        var instanceId: String
        struct Capabilities: Decodable {
            var effortLevels: [String]?
            var agentsMcp: Bool?
            var modelVariants: Bool?
        }
        var displayName: String?
        var driverKind: String?
        var icon: EngineIcon?
        var models: Menu?
        var capabilities: Capabilities?
        struct Snapshot: Decodable {
            struct Account: Decodable { var email: String?; var organization: String?; var method: String? }
            struct Notice: Decodable { var title: String?; var message: String?; var serverInstall: Bool? }
            var state: String?
            var reason: String?
            var authenticated: Bool?
            var chatgptPlan: Bool?
            var authenticationUnavailableReason: String?
            var account: Account?
            var version: String?
            var update: Notice?
            var warning: Notice?
            var billing: String?
        }
        struct Policy: Decodable { var organizationName: String?; var reason: String? }
        struct SignIn: Decodable { var method: String; var signOut: Bool? }
        struct Installer: Decodable {
            struct ServerPlan: Decodable {}
            var docsUrl: String?
            var npmPackage: String?
            var server: ServerPlan?
        }
        var snapshot: Snapshot?
        var access: String?
        var serverKind: String?
        var policy: Policy?
        var authentication: SignIn?
        var install: Installer?
        var readOnly: Bool?
        var url: String?
        var id: String { instanceId }
    }
    var instances: [Instance]
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
    var nonempty: String? { trimmed.isEmpty ? nil : trimmed }
    var escapedAttribute: String {
        replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "\"", with: "&quot;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
            .replacingOccurrences(of: "\t", with: "&#9;")
            .replacingOccurrences(of: "\r", with: "&#13;")
            .replacingOccurrences(of: "\n", with: "&#10;")
    }
}

extension Double {
    var date: Date { Date(timeIntervalSince1970: self / 1000) }
    static var nowMS: Double { Date().timeIntervalSince1970 * 1000 }
}

struct AttentionItem: Identifiable {
    let peer: Peer
    let task: Conversation
    let waiting: Bool
    let unread: Bool
    let timestamp: Double?
    var id: String { peer.id + "/" + task.id }

    static func collect(_ peers: [Peer]) -> [Self] {
        var items = [Self]()
        for peer in peers {
            var tasks = peer.inboxThreads
            if tasks.isEmpty && peer.tasks?.isEmpty != false {
                tasks = [Conversation(threadId: peer.threadId)]
            }
            let marked = tasks.contains { $0.unread == true && $0.routineRunId == nil }
            let paused = tasks.contains { $0.activity == "waiting-on-you" }
            for task in tasks {
                let current = task.id == peer.threadId
                let waiting = task.activity == "waiting-on-you" || (current && !paused && peer.waiting)
                let unread = (task.unread == true && task.routineRunId == nil) || (current && !marked && peer.showsUnread)
                let timestamp = task.lastThreadOrderAt ?? task.updatedAt ?? (current ? peer.previewMessageAt : nil)
                items.append(Self(peer: peer, task: task, waiting: waiting, unread: unread, timestamp: timestamp))
            }
        }
        return items.sorted { ($0.timestamp ?? 0) > ($1.timestamp ?? 0) }
    }
}
