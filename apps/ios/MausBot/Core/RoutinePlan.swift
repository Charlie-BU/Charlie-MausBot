import Foundation

extension Schedule.Pattern {
    var label: String {
        switch type {
        case "daily":
            let days = Set(weekdays ?? Array(0...6))
            let names = ["日", "一", "二", "三", "四", "五", "六"]
            let selection = [1, 2, 3, 4, 5, 6, 0].filter(days.contains).map { names[$0] }
            let prefix = days.count == 7 ? "每天" : days == Set(1...5) ? "每个工作日" : "每周" + selection.joined(separator: "、")
            return prefix + " " + (time ?? "")
        case "once": return at?.date.formatted(date: .abbreviated, time: .shortened) ?? "仅一次"
        case "interval": return everyMinutes.map { "每 \($0) 分钟" } ?? "按间隔重复"
        case "limit_reset": return "额度恢复时"
        case "cron": return "自定义计划"
        default: return "定时任务"
        }
    }
}

struct RoutineProposal: Codable, Equatable {
    struct Definition: Codable, Equatable {
        var name: String?
        var instructions: String?
        var schedule: Schedule.Pattern?
    }
    struct Operation: Codable, Equatable {
        struct Target: Codable, Equatable { var botId: String }
        var action: String
        var routine: Definition?
        var changes: Definition?
        var routineId: String?
        var forBot: Target?
    }
    var version: Int?
    var botId: String?
    var operation: Operation?
    var resultId: String?
    var undo: Definition?
}

struct ChatRoutine: Equatable {
    let owner: String
    let id: String?
    var run: String?
    let name: String
    var status: String?
    var schedule: String?
    var instructions: String?
    var note: String?

    init?(_ card: Card) {
        guard let request = card.routineRequest, request.version == 1, let op = request.operation,
              let bot = (op.forBot?.botId ?? request.botId)?.nonempty else { return nil }
        let source = op.action == "create" ? op.routine : op.changes
        owner = bot
        name = source?.name?.nonempty ?? request.undo?.name?.nonempty ?? card.title
        schedule = (source?.schedule ?? request.undo?.schedule)?.label
        instructions = source?.instructions?.nonempty
        note = card.subtitle?.nonempty
        // Automatic approvals dismiss the prompt before the scheduler records its result.
        let approved = card.answered == "allow" || (card.answered == nil && card.autoApplied == true)
        guard approved, card.undone != true, card.expired != true, card.stopped != true else {
            id = nil
            if card.undone == true { status = "已撤销" }
            else if card.expired == true { status = "已过期" }
            else if card.stopped == true || card.dismissed == true { status = "已取消" }
            else { status = card.answered != nil ? "未批准" : "待确认" }
            return
        }
        status = op.action == "delete" ? "已删除" : "已确认"
        switch op.action {
        case "create": id = request.resultId?.nonempty
        case "update", "pause", "resume": id = op.routineId?.nonempty
        case "run_now":
            // A run_now resultId identifies the run. The task ID remains on the operation.
            id = op.routineId?.nonempty
            run = request.resultId?.nonempty
        default: id = nil
        }
    }

    init(_ receipt: RunReceipt, owner: String) {
        self.owner = owner
        id = receipt.routineId.nonempty
        run = receipt.runId
        name = receipt.routineName?.nonempty ?? "定时任务"
        status = receipt.status.map { Schedule.Run.statusLabel($0) }
        note = receipt.error?.nonempty ?? receipt.summary?.nonempty
    }

    init(_ line: AutomationLine, owner: String, text: String?) {
        self.owner = owner
        id = line.routineId.nonempty
        run = line.runId
        name = line.name
        note = text?.nonempty
    }
}

extension Schedule.Run {
    var label: String { Self.statusLabel(status) }

    static func statusLabel(_ status: String) -> String {
        switch status {
        case "running": "运行中"
        case "queued": "排队中"
        case "waiting": "等你确认"
        case "completed": "已完成"
        case "failed": "失败"
        case "missed": "已错过"
        case "cancelled": "已取消"
        default: status
        }
    }
}

struct RoutinePlan {
    enum Frequency: String, CaseIterable, Identifiable {
        case once = "仅一次", daily = "每天", weekly = "每周"
        var id: String { rawValue }
    }

    var name = ""
    var prompt = ""
    let owner: String
    var frequency: Frequency = .once
    var date: Date
    var weekdays = Set(1...5)
    let original: Schedule.Routine?

    init(owner: String, original: Schedule.Routine? = nil, now: Date = .now) {
        self.owner = owner
        self.original = original
        name = original?.name ?? ""
        prompt = original?.prompt ?? ""
        date = Date(timeIntervalSince1970: (now.timeIntervalSince1970 / 3600 + 1).rounded(.down) * 3600)
        guard let pattern = original?.schedule else { return }
        if pattern.type == "once", let at = pattern.at { date = at.date }
        if pattern.type == "daily", let time = pattern.time {
            let pieces = time.split(separator: ":").compactMap { Int($0) }
            if pieces.count == 2 {
                date = Calendar.current.date(bySettingHour: pieces[0], minute: pieces[1], second: 0, of: now) ?? date
            }
            if let days = pattern.weekdays, days.count < 7 {
                weekdays = Set(days)
                frequency = .weekly
            } else { frequency = .daily }
        }
    }

    var editableTime: Bool {
        guard let original else { return true }
        return original.schedule?.type == "once" || original.schedule?.type == "daily"
    }

    var pattern: Schedule.Pattern {
        if frequency == .once {
            return Schedule.Pattern(type: "once", at: (date.timeIntervalSince1970 * 1000).rounded())
        }
        let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
        let time = String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
        let days = frequency == .weekly ? weekdays.sorted() : Array(0...6)
        return Schedule.Pattern(type: "daily", time: time, weekdays: days)
    }

    var problem: String? {
        if name.trimmed.utf16.count > 80 { return "名称最多 80 个字符。" }
        if prompt.trimmed.utf16.count > 20_000 { return "任务内容最多 20,000 个字符。" }
        if editableTime {
            if frequency == .weekly && weekdays.isEmpty { return "至少选择一天。" }
            if frequency == .once && date <= .now && original?.schedule != pattern { return "请选择将来的时间。" }
        }
        return nil
    }

    var fields: [String: any Sendable] {
        var body = [String: any Sendable]()
        if original == nil { body["botId"] = owner }
        if original?.name != name.trimmed { body["name"] = name.trimmed }
        if original?.prompt != prompt.trimmed { body["prompt"] = prompt.trimmed }
        if editableTime && original?.schedule != pattern {
            var schedule: [String: any Sendable] = ["type": pattern.type]
            schedule["at"] = pattern.at
            schedule["time"] = pattern.time
            schedule["weekdays"] = pattern.weekdays
            body["schedule"] = schedule
        }
        return body
    }

    var ready: Bool {
        !owner.isEmpty && (original == nil || (original?.botId == owner && original?.groupId == nil)) && !name.trimmed.isEmpty && !prompt.trimmed.isEmpty && problem == nil && !fields.isEmpty
    }

    func save(on server: Server) async throws -> Schedule.Routine {
        guard ready else { throw ClientError.invalidResponse }
        struct Result: Decodable { var routine: Schedule.Routine }
        if let original {
            let snapshot: Schedule = try await server.get("routines")
            guard let latest = snapshot.routines.first(where: { $0.id == original.id }),
                  latest.updatedAt == original.updatedAt, latest.botId == owner, latest.groupId == nil,
                  latest.name == original.name, latest.prompt == original.prompt, latest.schedule == original.schedule
            else { throw ClientError.server(409, "") }
        }
        try Task.checkCancellation()
        let path = original.map { "routines/" + $0.id } ?? "routines"
        let result: Result = try await server.post(path, fields, method: original == nil ? "POST" : "PATCH")
        return result.routine
    }
}
