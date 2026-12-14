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

struct RoutinePlan {
    enum Frequency: String, CaseIterable, Identifiable {
        case once = "仅一次", daily = "每天", weekly = "每周"
        var id: String { rawValue }
    }

    var name = ""
    var prompt = ""
    var owner: String
    var frequency: Frequency = .once
    var date: Date
    var weekdays = Set(1...5)
    let original: Schedule.Routine?

    init(owner: String, original: Schedule.Routine? = nil, now: Date = .now) {
        self.owner = original?.botId ?? owner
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
        !owner.isEmpty && !name.trimmed.isEmpty && !prompt.trimmed.isEmpty && problem == nil && !fields.isEmpty
    }

    func save(on server: Server) async throws -> Schedule.Routine {
        guard ready else { throw ClientError.invalidResponse }
        struct Result: Decodable { var routine: Schedule.Routine }
        if let original {
            let snapshot: Schedule = try await server.get("routines")
            guard let latest = snapshot.routines.first(where: { $0.id == original.id }),
                  latest.updatedAt == original.updatedAt, latest.botId == original.botId,
                  latest.name == original.name, latest.prompt == original.prompt, latest.schedule == original.schedule
            else { throw ClientError.server(409, "") }
        }
        try Task.checkCancellation()
        let path = original.map { "routines/" + $0.id } ?? "routines"
        let result: Result = try await server.post(path, fields, method: original == nil ? "POST" : "PATCH")
        return result.routine
    }
}
