import Foundation
import Observation
import SwiftUI
#if os(iOS) && !targetEnvironment(macCatalyst) && canImport(AlarmKit)
import AlarmKit
#endif

struct PhoneAlarmRecord: Codable, Equatable, Identifiable, Sendable {
    let id: UUID
    var title: String
    var hour: Int
    var minute: Int
    var weekdays: [String]
    var snoozeMinutes: Int
    var enabled: Bool
    var state: String
    var updatedAt: Double

    var timeLabel: String { String(format: "%02d:%02d", hour, minute) }

    var repeatSummary: String {
        if weekdays.isEmpty { return "单次" }
        let set = Set(weekdays)
        if set == ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] { return "每天" }
        if set == ["MO", "TU", "WE", "TH", "FR"] { return "工作日" }
        if set == ["SA", "SU"] { return "周末" }
        let labels: [String: String] = [
            "MO": "周一", "TU": "周二", "WE": "周三", "TH": "周四",
            "FR": "周五", "SA": "周六", "SU": "周日",
        ]
        let order = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]
        return order.filter { set.contains($0) }.compactMap { labels[$0] }.joined(separator: "、")
    }

    func toJSON() -> PhoneJSON {
        .object([
            "id": .string(id.uuidString.lowercased()),
            "title": .string(title),
            "hour": .int(hour),
            "minute": .int(minute),
            "time": .string(timeLabel),
            "weekdays": .array(weekdays.map(PhoneJSON.string)),
            "repeats": .bool(!weekdays.isEmpty),
            "snoozeMinutes": .int(snoozeMinutes),
            "enabled": .bool(enabled),
            "state": .string(state),
            "updatedAt": .double(updatedAt),
        ])
    }
}

struct SystemAlarmSnapshot: Equatable, Sendable {
    let id: UUID
    var hour: Int?
    var minute: Int?
    var weekdays: [String]?
    var state: String
}

@MainActor
protocol PhoneAlarmScheduler {
    func permissionState() -> PhonePermissionState
    func requestAccess() async -> Bool
    func liveAlarms() throws -> [SystemAlarmSnapshot]
    func schedule(_ record: PhoneAlarmRecord) async throws
    func cancel(id: UUID) throws
    func stop(id: UUID) throws
}

@MainActor
struct UnsupportedAlarmScheduler: PhoneAlarmScheduler {
    let reason: String

    func permissionState() -> PhonePermissionState { .unsupported(reason: reason) }
    func requestAccess() async -> Bool { false }
    func liveAlarms() throws -> [SystemAlarmSnapshot] { [] }
    func schedule(_ record: PhoneAlarmRecord) async throws {
        throw PhoneAlarmError.unsupported(reason)
    }
    func cancel(id: UUID) throws {}
    func stop(id: UUID) throws {}
}

enum PhoneAlarmError: LocalizedError, Equatable {
    case unsupported(String)
    case denied
    case notFound
    case invalidInput(String)

    var errorDescription: String? {
        switch self {
        case .unsupported(let reason): return reason
        case .denied: return "Alarm access is not enabled on this iPhone."
        case .notFound: return "Alarm not found."
        case .invalidInput(let text): return text
        }
    }
}

#if os(iOS) && !targetEnvironment(macCatalyst) && canImport(AlarmKit)
@available(iOS 26.0, *)
private struct MausAlarmMetadata: AlarmMetadata {}

@available(iOS 26.0, *)
@MainActor
struct AlarmKitSystemScheduler: PhoneAlarmScheduler {
    func permissionState() -> PhonePermissionState {
        switch AlarmManager.shared.authorizationState {
        case .authorized:
            return .authorized(grant: "full")
        case .notDetermined:
            return .notDetermined
        case .denied:
            return .denied
        @unknown default:
            return .denied
        }
    }

    func requestAccess() async -> Bool {
        (try? await AlarmManager.shared.requestAuthorization()) == .authorized
    }

    func liveAlarms() throws -> [SystemAlarmSnapshot] {
        try AlarmManager.shared.alarms.map { alarm in
            var hour: Int?
            var minute: Int?
            var weekdays: [String]?
            if case .relative(let relative)? = alarm.schedule {
                hour = relative.time.hour
                minute = relative.time.minute
                if case .weekly(let days) = relative.repeats {
                    weekdays = days.compactMap(Self.code(for:))
                } else {
                    weekdays = []
                }
            }
            return SystemAlarmSnapshot(
                id: alarm.id,
                hour: hour,
                minute: minute,
                weekdays: weekdays,
                state: Self.stateLabel(alarm.state)
            )
        }
    }

    func schedule(_ record: PhoneAlarmRecord) async throws {
        let repeats: Alarm.Schedule.Relative.Recurrence
        if record.weekdays.isEmpty {
            repeats = .never
        } else {
            repeats = .weekly(record.weekdays.compactMap(Self.weekday(for:)))
        }
        let schedule = Alarm.Schedule.relative(.init(
            time: .init(hour: record.hour, minute: record.minute),
            repeats: repeats
        ))
        let hasSnooze = record.snoozeMinutes > 0
        let snoozeButton = hasSnooze
            ? AlarmButton(text: "稍后提醒", textColor: .white, systemImageName: "zzz")
            : nil
        let secondaryBehavior: AlarmPresentation.Alert.SecondaryButtonBehavior? = hasSnooze ? .countdown : nil
        let alert: AlarmPresentation.Alert
        if #available(iOS 26.1, *) {
            alert = AlarmPresentation.Alert(
                title: LocalizedStringResource(stringLiteral: record.title),
                secondaryButton: snoozeButton,
                secondaryButtonBehavior: secondaryBehavior
            )
        } else {
            let stopButton = AlarmButton(text: "停止", textColor: .white, systemImageName: "stop.circle")
            alert = AlarmPresentation.Alert(
                title: LocalizedStringResource(stringLiteral: record.title),
                stopButton: stopButton,
                secondaryButton: snoozeButton,
                secondaryButtonBehavior: secondaryBehavior
            )
        }
        let countdown = hasSnooze
            ? Alarm.CountdownDuration(preAlert: nil, postAlert: TimeInterval(record.snoozeMinutes * 60))
            : nil
        let attributes = AlarmAttributes(
            presentation: AlarmPresentation(alert: alert),
            metadata: MausAlarmMetadata(),
            tintColor: Color(.sRGB, red: 0.09, green: 0.50, blue: 0.44, opacity: 1)
        )
        let config = AlarmManager.AlarmConfiguration(
            countdownDuration: countdown,
            schedule: schedule,
            attributes: attributes,
            sound: .default
        )
        _ = try await AlarmManager.shared.schedule(id: record.id, configuration: config)
    }

    func cancel(id: UUID) throws {
        try AlarmManager.shared.cancel(id: id)
    }

    func stop(id: UUID) throws {
        try AlarmManager.shared.stop(id: id)
    }

    private static func stateLabel(_ state: Alarm.State) -> String {
        switch state {
        case .scheduled: return "scheduled"
        case .countdown: return "snoozing"
        case .paused: return "paused"
        case .alerting: return "alerting"
        @unknown default: return "scheduled"
        }
    }

    private static func weekday(for code: String) -> Locale.Weekday? {
        switch code.uppercased() {
        case "MO": return .monday
        case "TU": return .tuesday
        case "WE": return .wednesday
        case "TH": return .thursday
        case "FR": return .friday
        case "SA": return .saturday
        case "SU": return .sunday
        default: return nil
        }
    }

    private static func code(for day: Locale.Weekday) -> String? {
        switch day {
        case .monday: return "MO"
        case .tuesday: return "TU"
        case .wednesday: return "WE"
        case .thursday: return "TH"
        case .friday: return "FR"
        case .saturday: return "SA"
        case .sunday: return "SU"
        @unknown default: return nil
        }
    }
}
#endif

struct PhoneAlarmLedger {
    private static let validWeekdays = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]
    private let url: URL?
    private(set) var records: [PhoneAlarmRecord] = []

    init(url: URL?) {
        self.url = url
        if let url, let data = try? Data(contentsOf: url),
           let loaded = try? JSONDecoder().decode([PhoneAlarmRecord].self, from: data) {
            records = Self.sorted(loaded)
        }
    }

    mutating func replace(_ updated: [PhoneAlarmRecord]) throws {
        records = Self.sorted(updated)
        try persist()
    }

    mutating func upsert(_ record: PhoneAlarmRecord) throws {
        if let index = records.firstIndex(where: { $0.id == record.id }) {
            records[index] = record
        } else {
            records.append(record)
        }
        records = Self.sorted(records)
        try persist()
    }

    mutating func remove(id: UUID) throws -> Bool {
        let before = records.count
        records.removeAll { $0.id == id }
        guard records.count != before else { return false }
        try persist()
        return true
    }

    mutating func reconcile(with snapshots: [SystemAlarmSnapshot]) throws {
        let liveByID = Dictionary(uniqueKeysWithValues: snapshots.map { ($0.id, $0) })
        var changed = false
        for i in records.indices {
            if let live = liveByID[records[i].id] {
                if !records[i].enabled { records[i].enabled = true; changed = true }
                if records[i].state != live.state { records[i].state = live.state; changed = true }
                if let hour = live.hour, records[i].hour != hour { records[i].hour = hour; changed = true }
                if let minute = live.minute, records[i].minute != minute { records[i].minute = minute; changed = true }
                if let days = live.weekdays, records[i].weekdays != days { records[i].weekdays = days; changed = true }
            } else if records[i].enabled {
                // One-time AlarmKit alarms disappear from AlarmManager.shared.alarms after firing or dismissal.
                records[i].enabled = false
                records[i].state = "inactive"
                changed = true
            }
        }
        for snapshot in snapshots where !records.contains(where: { $0.id == snapshot.id }) {
            records.append(PhoneAlarmRecord(
                id: snapshot.id,
                title: "闹钟",
                hour: snapshot.hour ?? 8,
                minute: snapshot.minute ?? 0,
                weekdays: Self.normalizeWeekdays(snapshot.weekdays ?? []) ?? [],
                snoozeMinutes: 9,
                enabled: true,
                state: snapshot.state,
                updatedAt: .nowMS
            ))
            changed = true
        }
        if changed {
            records = Self.sorted(records)
            try persist()
        }
    }

    private func persist() throws {
        guard let url else { return }
        let folder = url.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let data = try JSONEncoder().encode(records)
        #if os(iOS)
        try data.write(to: url, options: [.atomic, .completeFileProtection])
        #else
        try data.write(to: url, options: .atomic)
        #endif
        var target = url
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try target.setResourceValues(values)
    }

    static func normalizeWeekdays(_ raw: [String]) -> [String]? {
        var chosen = Set<String>()
        for entry in raw {
            let code = entry.trimmed.uppercased()
            guard validWeekdays.contains(code) else { return nil }
            chosen.insert(code)
        }
        return validWeekdays.filter { chosen.contains($0) }
    }

    private static func sorted(_ list: [PhoneAlarmRecord]) -> [PhoneAlarmRecord] {
        list.sorted { a, b in
            if a.hour != b.hour { return a.hour < b.hour }
            if a.minute != b.minute { return a.minute < b.minute }
            return a.id.uuidString < b.id.uuidString
        }
    }
}

@MainActor @Observable
final class PhoneAlarmsExecutor {
    private let scheduler: any PhoneAlarmScheduler
    private var ledger: PhoneAlarmLedger

    var alarms: [PhoneAlarmRecord] { ledger.records }

    init(ledgerURL: URL?, scheduler: (any PhoneAlarmScheduler)? = nil) {
        self.ledger = PhoneAlarmLedger(url: ledgerURL)
        if let scheduler {
            self.scheduler = scheduler
        } else {
            #if os(iOS) && !targetEnvironment(macCatalyst) && canImport(AlarmKit)
            if #available(iOS 26.0, *) {
                self.scheduler = AlarmKitSystemScheduler()
            } else {
                self.scheduler = UnsupportedAlarmScheduler(reason: "系统闹钟需要 iOS 26 或更新版本。")
            }
            #else
            self.scheduler = UnsupportedAlarmScheduler(reason: "当前平台不支持 iPhone 系统闹钟。")
            #endif
        }
    }

    func permissionState() -> PhonePermissionState {
        scheduler.permissionState()
    }

    func requestAccess() async -> Bool {
        let granted = await scheduler.requestAccess()
        if granted { refresh() }
        return granted
    }

    func refresh() {
        guard case .authorized = scheduler.permissionState(),
              let snapshots = try? scheduler.liveAlarms() else { return }
        try? ledger.reconcile(with: snapshots)
    }

    func seedPreview(_ items: [PhoneAlarmRecord]) {
        try? ledger.replace(items)
    }

    func setEnabled(_ enabled: Bool, id: UUID) async throws {
        guard let existing = ledger.records.first(where: { $0.id == id }) else {
            throw PhoneAlarmError.notFound
        }
        var updated = existing
        updated.enabled = enabled
        updated.state = enabled ? "scheduled" : "inactive"
        updated.updatedAt = .nowMS
        if enabled {
            try await scheduler.schedule(updated)
        } else {
            try? scheduler.cancel(id: id)
        }
        try ledger.upsert(updated)
        refresh()
    }

    func remove(id: UUID) throws {
        try? scheduler.cancel(id: id)
        guard try ledger.remove(id: id) else { throw PhoneAlarmError.notFound }
    }

    func execute(tool: String, arguments: [String: PhoneJSON]) async -> PhoneJobReply {
        switch scheduler.permissionState() {
        case .authorized:
            break
        case .unsupported(let reason):
            return .failure(reason, code: "unsupported")
        case .denied, .notDetermined:
            return .failure("Alarm access is not enabled on this iPhone.", code: "denied")
        }
        refresh()
        switch tool {
        case "PHONE_LIST_ALARMS":
            let onlyEnabled = arguments.bool("onlyEnabled") == true
            let items = ledger.records.filter { !onlyEnabled || $0.enabled }.map { $0.toJSON() }
            return .success(.object(["alarms": .array(items)]))
        case "PHONE_GET_ALARM":
            guard let idText = arguments.string("id")?.nonempty, let uuid = UUID(uuidString: idText),
                  let record = ledger.records.first(where: { $0.id == uuid }) else {
                return .failure("Alarm not found.", code: "not_found")
            }
            return .success(.object(["alarm": record.toJSON()]))
        case "PHONE_CREATE_ALARM":
            return await createAlarm(arguments)
        case "PHONE_UPDATE_ALARM":
            return await updateAlarm(arguments)
        case "PHONE_DELETE_ALARM":
            return deleteAlarm(arguments)
        default:
            return .failure("Unsupported alarm tool: \(tool)", code: "unsupported")
        }
    }

    private func createAlarm(_ arguments: [String: PhoneJSON]) async -> PhoneJobReply {
        guard let hour = arguments.int("hour"), (0...23).contains(hour),
              let minute = arguments.int("minute"), (0...59).contains(minute) else {
            return .failure("Provide `hour` (0-23) and `minute` (0-59).")
        }
        let weekdays: [String]
        if let rawDays = arguments.strings("weekdays") {
            guard let normalized = PhoneAlarmLedger.normalizeWeekdays(rawDays) else {
                return .failure("`weekdays` entries must be MO, TU, WE, TH, FR, SA, or SU.")
            }
            weekdays = normalized
        } else {
            weekdays = []
        }
        let title = String((arguments.string("title")?.nonempty ?? "闹钟").prefix(80))
        let snooze = min(60, max(0, arguments.int("snoozeMinutes") ?? 9))
        let enabled = arguments.bool("enabled") ?? true
        let record = PhoneAlarmRecord(
            id: UUID(),
            title: title,
            hour: hour,
            minute: minute,
            weekdays: weekdays,
            snoozeMinutes: snooze,
            enabled: enabled,
            state: enabled ? "scheduled" : "inactive",
            updatedAt: .nowMS
        )
        do {
            if enabled { try await scheduler.schedule(record) }
            try ledger.upsert(record)
            refresh()
            let saved = ledger.records.first(where: { $0.id == record.id }) ?? record
            return .success(.object(["alarm": saved.toJSON()]))
        } catch {
            return .failure("Could not schedule alarm: \(error.localizedDescription)")
        }
    }

    private func updateAlarm(_ arguments: [String: PhoneJSON]) async -> PhoneJobReply {
        guard let idText = arguments.string("id")?.nonempty, let uuid = UUID(uuidString: idText),
              var record = ledger.records.first(where: { $0.id == uuid }) else {
            return .failure("Alarm not found.", code: "not_found")
        }
        let hasFieldUpdates = ["hour", "minute", "title", "weekdays", "snoozeMinutes", "enabled"]
            .contains { arguments[$0] != nil }
        if arguments.bool("stopAlerting") == true {
            do {
                try scheduler.stop(id: uuid)
                refresh()
                if !hasFieldUpdates {
                    let updated = ledger.records.first(where: { $0.id == uuid }) ?? record
                    return .success(.object(["alarm": updated.toJSON()]))
                }
                if let refreshed = ledger.records.first(where: { $0.id == uuid }) {
                    record = refreshed
                }
            } catch {
                return .failure("Could not stop alerting alarm: \(error.localizedDescription)")
            }
        }
        var needsReschedule = false
        if let hour = arguments.int("hour") {
            guard (0...23).contains(hour) else { return .failure("`hour` must be 0-23.") }
            if record.hour != hour { record.hour = hour; needsReschedule = true }
        } else if arguments["hour"] != nil {
            return .failure("`hour` must be an integer 0-23.")
        }
        if let minute = arguments.int("minute") {
            guard (0...59).contains(minute) else { return .failure("`minute` must be 0-59.") }
            if record.minute != minute { record.minute = minute; needsReschedule = true }
        } else if arguments["minute"] != nil {
            return .failure("`minute` must be an integer 0-59.")
        }
        if let title = arguments.string("title")?.nonempty {
            let trimmed = String(title.prefix(80))
            if record.title != trimmed { record.title = trimmed; needsReschedule = true }
        }
        if arguments["weekdays"] != nil {
            guard let rawDays = arguments.strings("weekdays"),
                  let normalized = PhoneAlarmLedger.normalizeWeekdays(rawDays) else {
                return .failure("`weekdays` must be an array of MO, TU, WE, TH, FR, SA, SU.")
            }
            if record.weekdays != normalized { record.weekdays = normalized; needsReschedule = true }
        }
        if let snooze = arguments.int("snoozeMinutes") {
            let clamped = min(60, max(0, snooze))
            if record.snoozeMinutes != clamped { record.snoozeMinutes = clamped; needsReschedule = true }
        }
        let targetEnabled = arguments.bool("enabled") ?? record.enabled
        record.updatedAt = .nowMS
        do {
            if targetEnabled && (!record.enabled || needsReschedule) {
                if record.enabled { try? scheduler.cancel(id: uuid) }
                record.enabled = true
                record.state = "scheduled"
                try await scheduler.schedule(record)
            } else if !targetEnabled && record.enabled {
                try? scheduler.cancel(id: uuid)
                record.enabled = false
                record.state = "inactive"
            }
            try ledger.upsert(record)
            refresh()
            let saved = ledger.records.first(where: { $0.id == uuid }) ?? record
            return .success(.object(["alarm": saved.toJSON()]))
        } catch {
            return .failure("Could not update alarm: \(error.localizedDescription)")
        }
    }

    private func deleteAlarm(_ arguments: [String: PhoneJSON]) -> PhoneJobReply {
        guard let idText = arguments.string("id")?.nonempty, let uuid = UUID(uuidString: idText) else {
            return .failure("Alarm not found.", code: "not_found")
        }
        do {
            try remove(id: uuid)
            return .success(.object(["deleted": .bool(true), "id": .string(uuid.uuidString.lowercased())]))
        } catch PhoneAlarmError.notFound {
            return .failure("Alarm not found.", code: "not_found")
        } catch {
            return .failure("Could not delete alarm: \(error.localizedDescription)")
        }
    }
}
