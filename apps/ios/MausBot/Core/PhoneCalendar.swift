import CoreGraphics
import EventKit
import Foundation

@MainActor
final class PhoneCalendarExecutor {
    private lazy var store = EKEventStore()

    func permissionState() -> PhonePermissionState {
        switch EKEventStore.authorizationStatus(for: .event) {
        case .fullAccess:
            return .authorized(grant: "full")
        case .writeOnly:
            // EventKit write-only access cannot read events or free/busy slots.
            return .denied
        case .notDetermined:
            return .notDetermined
        case .denied, .restricted:
            return .denied
        @unknown default:
            return .denied
        }
    }

    func requestAccess() async -> Bool {
        (try? await store.requestFullAccessToEvents()) == true
    }

    func execute(tool: String, arguments: [String: PhoneJSON]) -> PhoneJobReply {
        switch tool {
        case "PHONE_LIST_CALENDARS":
            guard case .authorized = permissionState() else { return Self.deniedReply() }
            return listCalendars()
        case "PHONE_LIST_EVENTS":
            return listEvents(arguments)
        case "PHONE_GET_EVENT":
            return getEvent(arguments)
        case "PHONE_FIND_FREE_TIME":
            return findFreeTime(arguments)
        case "PHONE_CREATE_EVENT":
            return createEvent(arguments)
        case "PHONE_UPDATE_EVENT":
            return updateEvent(arguments)
        case "PHONE_DELETE_EVENT":
            return deleteEvent(arguments)
        default:
            return .failure("Unsupported calendar tool: \(tool)", code: "unsupported")
        }
    }

    private static func deniedReply() -> PhoneJobReply {
        .failure("Calendar full access is not enabled on this iPhone.", code: "denied")
    }

    private func listCalendars() -> PhoneJobReply {
        let defaultID = store.defaultCalendarForNewEvents?.calendarIdentifier
        let items: [PhoneJSON] = store.calendars(for: .event).map { calendar in
            var fields: [String: PhoneJSON] = [
                "id": .string(calendar.calendarIdentifier),
                "title": .string(calendar.title),
                "source": .string(calendar.source?.title ?? ""),
                "writable": .bool(calendar.allowsContentModifications),
                "isDefault": .bool(calendar.calendarIdentifier == defaultID),
            ]
            if let hex = Self.hexColor(calendar.cgColor) {
                fields["color"] = .string(hex)
            }
            return .object(fields)
        }
        return .success(.object(["calendars": .array(items)]))
    }

    private func listEvents(_ arguments: [String: PhoneJSON]) -> PhoneJobReply {
        guard let fromText = arguments.string("from"), let start = Self.parseISODate(fromText),
              let toText = arguments.string("to"), let end = Self.parseISODate(toText),
              end >= start else {
            return .failure("Provide valid ISO-8601 `from` and `to` timestamps with `to >= from`.")
        }
        guard case .authorized = permissionState() else { return Self.deniedReply() }
        let filter = resolveCalendars(arguments)
        if filter.specified && filter.calendars?.isEmpty == true {
            return .success(.object(["events": .array([]), "truncated": .bool(false)]))
        }
        let query = arguments.string("query")?.trimmed.lowercased()
        let limit = min(200, max(1, arguments.int("limit") ?? 100))
        let matched = fetchEvents(from: start, to: end, calendars: filter.calendars).filter { event in
            guard let query, !query.isEmpty else { return true }
            let haystacks = [event.title, event.location, event.notes]
            return haystacks.contains { ($0?.lowercased().contains(query)) == true }
        }
        let slice = matched.prefix(limit).map { serializeEvent($0, detailed: false) }
        return .success(.object([
            "events": .array(Array(slice)),
            "truncated": .bool(matched.count > limit),
        ]))
    }

    private func getEvent(_ arguments: [String: PhoneJSON]) -> PhoneJobReply {
        guard let rawID = arguments.string("id")?.nonempty else {
            return .failure("Provide `id`.")
        }
        let lookup = Self.parseTargetLookup(id: rawID, occurrenceStart: arguments.string("occurrenceStart"))
        if lookup == .invalidOccurrenceStart {
            return .failure("`occurrenceStart` is not a valid ISO-8601 timestamp.")
        }
        guard case .authorized = permissionState() else { return Self.deniedReply() }
        guard let event = resolveEvent(lookup) else {
            return .failure("Calendar event not found.", code: "not_found")
        }
        return .success(.object(["event": serializeEvent(event, detailed: true)]))
    }

    private func findFreeTime(_ arguments: [String: PhoneJSON]) -> PhoneJobReply {
        guard let fromText = arguments.string("from"), let start = Self.parseISODate(fromText),
              let toText = arguments.string("to"), let end = Self.parseISODate(toText),
              end > start else {
            return .failure("Provide valid ISO-8601 `from` and `to` timestamps with `to > from`.")
        }
        if arguments["minutes"] != nil, arguments.int("minutes") == nil {
            return .failure("`minutes` must be an integer between 5 and 1440.")
        }
        let minMinutes = min(1440, max(5, arguments.int("minutes") ?? 30))
        let ignoreAllDay = arguments.bool("ignoreAllDay") ?? true
        guard case .authorized = permissionState() else { return Self.deniedReply() }
        let filter = resolveCalendars(arguments)
        let events = (filter.specified && filter.calendars?.isEmpty == true)
            ? []
            : fetchEvents(from: start, to: end, calendars: filter.calendars)
        let busy: [(start: Date, end: Date)] = events.compactMap { event in
            if event.availability == .free { return nil }
            if ignoreAllDay && event.isAllDay { return nil }
            guard let s = event.startDate, let e = event.endDate, e > s else { return nil }
            return (s, e)
        }
        let slots = Self.freeSlots(
            windowStart: start,
            windowEnd: end,
            busyIntervals: busy,
            minDuration: TimeInterval(minMinutes * 60)
        )
        let encoded: [PhoneJSON] = slots.map { slot in
            let minutes = Int((slot.end.timeIntervalSince(slot.start) / 60).rounded(.down))
            return .object([
                "start": .string(Self.formatISO(slot.start)),
                "end": .string(Self.formatISO(slot.end)),
                "durationMinutes": .int(minutes),
            ])
        }
        return .success(.object(["slots": .array(encoded)]))
    }

    private func createEvent(_ arguments: [String: PhoneJSON]) -> PhoneJobReply {
        guard let title = arguments.string("title")?.nonempty else {
            return .failure("Provide a non-empty `title`.")
        }
        guard let startText = arguments.string("start"), let start = Self.parseISODate(startText),
              let endText = arguments.string("end"), let end = Self.parseISODate(endText),
              end >= start else {
            return .failure("Provide valid ISO-8601 `start` and `end` timestamps with `end >= start`.")
        }
        var parsedURL: URL?
        if let rawURL = arguments.string("url")?.nonempty {
            guard let candidate = URL(string: rawURL) else {
                return .failure("`url` is not a valid URL.")
            }
            parsedURL = candidate
        }
        var parsedRecurrence: EKRecurrenceRule?
        if arguments["recurrence"] != nil {
            guard let recurrenceSpec = arguments.object("recurrence") else {
                return .failure("`recurrence` must be an object.")
            }
            switch Self.parseRecurrence(recurrenceSpec) {
            case .success(let rule): parsedRecurrence = rule
            case .failure(let problem): return .failure(problem.message)
            }
        }
        guard case .authorized = permissionState() else { return Self.deniedReply() }
        let targetCalendar: EKCalendar?
        if let requestedID = arguments.string("calendarId")?.nonempty {
            targetCalendar = store.calendar(withIdentifier: requestedID)
            if targetCalendar == nil {
                return .failure("Calendar `\(requestedID)` was not found.", code: "not_found")
            }
        } else if let requestedTitle = arguments.string("calendar")?.nonempty {
            targetCalendar = findCalendar(named: requestedTitle)
            if targetCalendar == nil {
                return .failure("Calendar `\(requestedTitle)` was not found.", code: "not_found")
            }
        } else {
            targetCalendar = store.defaultCalendarForNewEvents
                ?? store.calendars(for: .event).first(where: \.allowsContentModifications)
        }
        guard let calendar = targetCalendar else {
            return .failure("No calendar is available on this iPhone.", code: "not_found")
        }
        guard calendar.allowsContentModifications else {
            return .failure("Calendar `\(calendar.title)` is read-only.", code: "denied")
        }

        let event = EKEvent(eventStore: store)
        event.calendar = calendar
        event.title = title
        event.isAllDay = arguments.bool("allDay") ?? false
        event.startDate = start
        event.endDate = end
        event.location = arguments.string("location")?.nonempty
        event.notes = arguments.string("notes")?.nonempty
        event.url = parsedURL
        if let availability = arguments.string("availability") {
            event.availability = Self.parseAvailability(availability)
        }
        if let alerts = arguments.ints("alertMinutesBefore") {
            event.alarms = alerts.filter { $0 >= 0 && $0 <= 40_320 }.map { EKAlarm(relativeOffset: TimeInterval(-$0 * 60)) }
        }
        if let rule = parsedRecurrence {
            event.recurrenceRules = [rule]
        }
        do {
            try store.save(event, span: .thisEvent, commit: true)
            return .success(.object(["event": serializeEvent(event, detailed: true)]))
        } catch {
            return .failure("Could not save calendar event: \(error.localizedDescription)")
        }
    }

    private func updateEvent(_ arguments: [String: PhoneJSON]) -> PhoneJobReply {
        guard let rawID = arguments.string("id")?.nonempty else {
            return .failure("Provide `id`.")
        }
        let lookup = Self.parseTargetLookup(id: rawID, occurrenceStart: arguments.string("occurrenceStart"))
        if lookup == .invalidOccurrenceStart {
            return .failure("`occurrenceStart` is not a valid ISO-8601 timestamp.")
        }
        let newStart = arguments.string("start").flatMap(Self.parseISODate)
        let newEnd = arguments.string("end").flatMap(Self.parseISODate)
        if arguments["start"] != nil && newStart == nil { return .failure("`start` is not a valid ISO-8601 timestamp.") }
        if arguments["end"] != nil && newEnd == nil { return .failure("`end` is not a valid ISO-8601 timestamp.") }
        if let s = newStart, let e = newEnd, e < s { return .failure("`end` must not be earlier than `start`.") }
        var updatedURL: URL??
        if let value = arguments["url"] {
            if let text = value.stringValue?.nonempty {
                guard let parsed = URL(string: text) else { return .failure("`url` is not a valid URL.") }
                updatedURL = .some(parsed)
            } else {
                updatedURL = .some(nil)
            }
        }
        var updatedRecurrence: EKRecurrenceRule?
        if arguments.bool("clearRecurrence") != true, arguments["recurrence"] != nil {
            guard let recurrenceSpec = arguments.object("recurrence") else {
                return .failure("`recurrence` must be an object.")
            }
            switch Self.parseRecurrence(recurrenceSpec) {
            case .success(let rule): updatedRecurrence = rule
            case .failure(let problem): return .failure(problem.message)
            }
        }
        guard case .authorized = permissionState() else { return Self.deniedReply() }
        guard let event = resolveEvent(lookup) else {
            return .failure("Calendar event not found.", code: "not_found")
        }
        guard event.calendar.allowsContentModifications else {
            return .failure("Calendar `\(event.calendar.title)` is read-only.", code: "denied")
        }
        if let calendarID = arguments.string("calendarId")?.nonempty {
            guard let destination = store.calendar(withIdentifier: calendarID) else {
                return .failure("Calendar `\(calendarID)` was not found.", code: "not_found")
            }
            guard destination.allowsContentModifications else {
                return .failure("Calendar `\(destination.title)` is read-only.", code: "denied")
            }
            event.calendar = destination
        } else if let calendarTitle = arguments.string("calendar")?.nonempty {
            guard let destination = findCalendar(named: calendarTitle) else {
                return .failure("Calendar `\(calendarTitle)` was not found.", code: "not_found")
            }
            guard destination.allowsContentModifications else {
                return .failure("Calendar `\(destination.title)` is read-only.", code: "denied")
            }
            event.calendar = destination
        }
        if let title = arguments.string("title")?.nonempty { event.title = title }
        if let allDay = arguments.bool("allDay") { event.isAllDay = allDay }
        let finalStart = newStart ?? event.startDate ?? .now
        let finalEnd = newEnd ?? event.endDate ?? finalStart
        guard finalEnd >= finalStart else {
            return .failure("`end` must not be earlier than `start`.")
        }
        if newStart != nil { event.startDate = finalStart }
        if newEnd != nil { event.endDate = finalEnd }
        if let value = arguments["location"] {
            event.location = value.stringValue?.nonempty
        }
        if let value = arguments["notes"] {
            event.notes = value.stringValue?.nonempty
        }
        if let nextURL = updatedURL {
            event.url = nextURL
        }
        if let availability = arguments.string("availability") {
            event.availability = Self.parseAvailability(availability)
        }
        if let alerts = arguments.ints("alertMinutesBefore") {
            event.alarms = alerts.filter { $0 >= 0 && $0 <= 40_320 }.map { EKAlarm(relativeOffset: TimeInterval(-$0 * 60)) }
        }
        if arguments.bool("clearRecurrence") == true {
            event.recurrenceRules = nil
        } else if let rule = updatedRecurrence {
            event.recurrenceRules = [rule]
        }
        let span: EKSpan = arguments.string("span") == "future_events" ? .futureEvents : .thisEvent
        do {
            try store.save(event, span: span, commit: true)
            return .success(.object(["event": serializeEvent(event, detailed: true)]))
        } catch {
            return .failure("Could not update calendar event: \(error.localizedDescription)")
        }
    }

    private func deleteEvent(_ arguments: [String: PhoneJSON]) -> PhoneJobReply {
        guard let rawID = arguments.string("id")?.nonempty else {
            return .failure("Provide `id`.")
        }
        let lookup = Self.parseTargetLookup(id: rawID, occurrenceStart: arguments.string("occurrenceStart"))
        if lookup == .invalidOccurrenceStart {
            return .failure("`occurrenceStart` is not a valid ISO-8601 timestamp.")
        }
        guard case .authorized = permissionState() else { return Self.deniedReply() }
        guard let event = resolveEvent(lookup) else {
            return .failure("Calendar event not found.", code: "not_found")
        }
        guard event.calendar.allowsContentModifications else {
            return .failure("Calendar `\(event.calendar.title)` is read-only.", code: "denied")
        }
        let span: EKSpan = arguments.string("span") == "future_events" ? .futureEvents : .thisEvent
        do {
            try store.remove(event, span: span, commit: true)
            return .success(.object(["deleted": .bool(true), "id": .string(rawID)]))
        } catch {
            return .failure("Could not delete calendar event: \(error.localizedDescription)")
        }
    }

    private func findCalendar(named title: String) -> EKCalendar? {
        let wanted = title.trimmed
        let all = store.calendars(for: .event)
        return all.first(where: { $0.allowsContentModifications && $0.title.compare(wanted, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame })
            ?? all.first(where: { $0.title.compare(wanted, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame })
    }

    private func resolveCalendars(_ arguments: [String: PhoneJSON]) -> (calendars: [EKCalendar]?, specified: Bool) {
        if let ids = arguments.strings("calendarIds") {
            guard !ids.isEmpty else { return (nil, false) }
            let wanted = Set(ids)
            return (store.calendars(for: .event).filter { wanted.contains($0.calendarIdentifier) }, true)
        }
        if let singleID = arguments.string("calendarId")?.nonempty {
            if let found = store.calendar(withIdentifier: singleID) {
                return ([found], true)
            }
            return ([], true)
        }
        if let title = arguments.string("calendar")?.nonempty {
            let matches = store.calendars(for: .event).filter {
                $0.title.compare(title, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame
            }
            return (matches, true)
        }
        return (nil, false)
    }

    // EventKit caps a single predicate window at four years; chunk wider ranges into three-year slices.
    private func fetchEvents(from start: Date, to end: Date, calendars: [EKCalendar]?) -> [EKEvent] {
        let maxChunk: TimeInterval = 3 * 365 * 86_400
        var cursor = start
        var collected: [EKEvent] = []
        var seen = Set<String>()
        while cursor < end {
            let chunkEnd = min(end, cursor.addingTimeInterval(maxChunk))
            let predicate = store.predicateForEvents(withStart: cursor, end: chunkEnd, calendars: calendars)
            for event in store.events(matching: predicate) {
                let key = occurrenceID(for: event)
                if seen.insert(key).inserted {
                    collected.append(event)
                }
            }
            if chunkEnd >= end { break }
            cursor = chunkEnd
        }
        return collected.sorted { ($0.startDate ?? .distantPast) < ($1.startDate ?? .distantPast) }
    }

    private func occurrenceID(for event: EKEvent) -> String {
        let base = event.eventIdentifier ?? event.calendarItemIdentifier
        guard event.hasRecurrenceRules, let start = event.startDate else { return base }
        let ms = Int64((start.timeIntervalSince1970 * 1000).rounded())
        return "\(base)#\(ms)"
    }

    enum TargetLookup: Equatable {
        case master(String)
        case occurrence(String, Date)
        case invalidOccurrenceStart
        case notFound
    }

    static func parseTargetLookup(id: String, occurrenceStart: String?) -> TargetLookup {
        let parts = id.split(separator: "#", maxSplits: 1).map(String.init)
        let base = parts[0]
        guard !base.isEmpty else { return .notFound }
        if let occurrenceText = occurrenceStart?.nonempty {
            guard let parsed = parseISODate(occurrenceText) else { return .invalidOccurrenceStart }
            return .occurrence(base, parsed)
        }
        if parts.count == 2 {
            guard let ms = Int64(parts[1]) else { return .notFound }
            return .occurrence(base, Date(timeIntervalSince1970: Double(ms) / 1000))
        }
        return .master(base)
    }

    private func resolveEvent(_ lookup: TargetLookup) -> EKEvent? {
        switch lookup {
        case .master(let base):
            return store.event(withIdentifier: base)
        case .occurrence(let base, let target):
            let predicate = store.predicateForEvents(
                withStart: target.addingTimeInterval(-60),
                end: target.addingTimeInterval(86_400),
                calendars: nil
            )
            return store.events(matching: predicate).first { candidate in
                let matchesID = candidate.eventIdentifier == base || candidate.calendarItemIdentifier == base
                guard matchesID, let start = candidate.startDate else { return false }
                return abs(start.timeIntervalSince(target)) < 1
            }
        case .invalidOccurrenceStart, .notFound:
            return nil
        }
    }

    private func serializeEvent(_ event: EKEvent, detailed: Bool) -> PhoneJSON {
        var object: [String: PhoneJSON] = [
            "id": .string(occurrenceID(for: event)),
            "calendarId": .string(event.calendar.calendarIdentifier),
            "calendarTitle": .string(event.calendar.title),
            "title": .string(event.title ?? ""),
            "allDay": .bool(event.isAllDay),
            "availability": .string(Self.availabilityLabel(event.availability)),
            "hasRecurrence": .bool(event.hasRecurrenceRules),
            "writable": .bool(event.calendar.allowsContentModifications),
        ]
        if let start = event.startDate { object["start"] = .string(Self.formatISO(start)) }
        if let end = event.endDate { object["end"] = .string(Self.formatISO(end)) }
        if let location = event.location?.nonempty { object["location"] = .string(location) }
        if detailed {
            if let tz = event.timeZone?.identifier { object["timeZone"] = .string(tz) }
            if let notes = event.notes?.nonempty { object["notes"] = .string(notes) }
            if let url = event.url?.absoluteString { object["url"] = .string(url) }
            let alerts: [PhoneJSON] = (event.alarms ?? []).compactMap { alarm in
                guard alarm.absoluteDate == nil else { return nil }
                return .int(max(0, Int((-alarm.relativeOffset / 60).rounded())))
            }
            object["alertMinutesBefore"] = .array(alerts)
            if let rule = event.recurrenceRules?.first {
                object["recurrence"] = Self.serializeRecurrence(rule)
            }
            if let organizer = event.organizer {
                object["organizer"] = .object([
                    "name": .string(organizer.name ?? ""),
                    "isCurrentUser": .bool(organizer.isCurrentUser),
                ])
            }
            if let attendees = event.attendees, !attendees.isEmpty {
                object["attendees"] = .array(attendees.map { person in
                    .object([
                        "name": .string(person.name ?? ""),
                        "status": .string(Self.participantStatusLabel(person.participantStatus)),
                        "isCurrentUser": .bool(person.isCurrentUser),
                    ])
                })
            }
        }
        return .object(object)
    }

    nonisolated static func freeSlots(
        windowStart: Date,
        windowEnd: Date,
        busyIntervals: [(start: Date, end: Date)],
        minDuration: TimeInterval
    ) -> [(start: Date, end: Date)] {
        guard windowEnd > windowStart else { return [] }
        let minimum = max(60, minDuration)
        let clipped = busyIntervals.compactMap { interval -> (start: Date, end: Date)? in
            let s = max(windowStart, interval.start)
            let e = min(windowEnd, interval.end)
            return e > s ? (s, e) : nil
        }.sorted { $0.start < $1.start }

        var merged: [(start: Date, end: Date)] = []
        for block in clipped {
            if let last = merged.last, block.start <= last.end {
                merged[merged.count - 1].end = max(last.end, block.end)
            } else {
                merged.append(block)
            }
        }

        var gaps: [(start: Date, end: Date)] = []
        var cursor = windowStart
        for block in merged {
            if block.start.timeIntervalSince(cursor) >= minimum {
                gaps.append((cursor, block.start))
            }
            cursor = max(cursor, block.end)
        }
        if windowEnd.timeIntervalSince(cursor) >= minimum {
            gaps.append((cursor, windowEnd))
        }
        return gaps
    }

    nonisolated static func parseISODate(_ value: String) -> Date? {
        let text = value.trimmed
        guard !text.isEmpty else { return nil }
        if let fractional = try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(text) {
            return fractional
        }
        if let standard = try? Date.ISO8601FormatStyle(includingFractionalSeconds: false).parse(text) {
            return standard
        }
        let dateOnly = DateFormatter()
        dateOnly.locale = Locale(identifier: "en_US_POSIX")
        dateOnly.timeZone = .current
        dateOnly.dateFormat = "yyyy-MM-dd"
        return dateOnly.date(from: text)
    }

    nonisolated static func formatISO(_ date: Date, timeZone: TimeZone = .current) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.timeZone = timeZone
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.string(from: date)
    }

    private struct RuleError: Error { let message: String }

    nonisolated private static func parseRecurrence(_ spec: [String: PhoneJSON]) -> Result<EKRecurrenceRule, RuleError> {
        let frequency: EKRecurrenceFrequency
        switch spec.string("frequency")?.lowercased() {
        case "daily": frequency = .daily
        case "weekly": frequency = .weekly
        case "monthly": frequency = .monthly
        case "yearly": frequency = .yearly
        default:
            return .failure(RuleError(message: "`recurrence.frequency` must be daily, weekly, monthly, or yearly."))
        }
        let interval = max(1, min(99, spec.int("interval") ?? 1))
        var days: [EKRecurrenceDayOfWeek]?
        if let codes = spec.strings("daysOfWeek"), !codes.isEmpty {
            var parsed: [EKRecurrenceDayOfWeek] = []
            for code in codes {
                guard let weekday = ekWeekday(code) else {
                    return .failure(RuleError(message: "Invalid weekday code `\(code)` in `recurrence.daysOfWeek`."))
                }
                parsed.append(EKRecurrenceDayOfWeek(weekday))
            }
            days = parsed
        }
        var recurrenceEnd: EKRecurrenceEnd?
        if let untilText = spec.string("until")?.nonempty {
            guard let untilDate = parseISODate(untilText) else {
                return .failure(RuleError(message: "`recurrence.until` must be an ISO-8601 timestamp."))
            }
            recurrenceEnd = EKRecurrenceEnd(end: untilDate)
        } else if let count = spec.int("count"), count > 0 {
            recurrenceEnd = EKRecurrenceEnd(occurrenceCount: min(999, count))
        }
        return .success(EKRecurrenceRule(
            recurrenceWith: frequency,
            interval: interval,
            daysOfTheWeek: days,
            daysOfTheMonth: nil,
            monthsOfTheYear: nil,
            weeksOfTheYear: nil,
            daysOfTheYear: nil,
            setPositions: nil,
            end: recurrenceEnd
        ))
    }

    nonisolated private static func serializeRecurrence(_ rule: EKRecurrenceRule) -> PhoneJSON {
        let freq: String
        switch rule.frequency {
        case .daily: freq = "daily"
        case .weekly: freq = "weekly"
        case .monthly: freq = "monthly"
        case .yearly: freq = "yearly"
        @unknown default: freq = "daily"
        }
        var fields: [String: PhoneJSON] = [
            "frequency": .string(freq),
            "interval": .int(rule.interval),
        ]
        if let days = rule.daysOfTheWeek, !days.isEmpty {
            fields["daysOfWeek"] = .array(days.map { .string(weekdayCode($0.dayOfTheWeek)) })
        }
        if let end = rule.recurrenceEnd {
            if let endDate = end.endDate {
                fields["until"] = .string(formatISO(endDate))
            } else if end.occurrenceCount > 0 {
                fields["count"] = .int(end.occurrenceCount)
            }
        }
        return .object(fields)
    }

    nonisolated private static func ekWeekday(_ code: String) -> EKWeekday? {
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

    nonisolated private static func weekdayCode(_ day: EKWeekday) -> String {
        switch day {
        case .monday: return "MO"
        case .tuesday: return "TU"
        case .wednesday: return "WE"
        case .thursday: return "TH"
        case .friday: return "FR"
        case .saturday: return "SA"
        case .sunday: return "SU"
        @unknown default: return "MO"
        }
    }

    nonisolated private static func parseAvailability(_ raw: String) -> EKEventAvailability {
        switch raw.lowercased() {
        case "free": return .free
        case "tentative": return .tentative
        case "unavailable": return .unavailable
        default: return .busy
        }
    }

    nonisolated private static func availabilityLabel(_ value: EKEventAvailability) -> String {
        switch value {
        case .free: return "free"
        case .tentative: return "tentative"
        case .unavailable: return "unavailable"
        case .busy, .notSupported: return "busy"
        @unknown default: return "busy"
        }
    }

    nonisolated private static func participantStatusLabel(_ status: EKParticipantStatus) -> String {
        switch status {
        case .accepted: return "accepted"
        case .declined: return "declined"
        case .tentative: return "tentative"
        case .pending: return "pending"
        case .delegated: return "delegated"
        case .completed: return "completed"
        case .inProcess: return "in_process"
        case .unknown: return "unknown"
        @unknown default: return "unknown"
        }
    }

    nonisolated private static func hexColor(_ color: CGColor?) -> String? {
        guard let color, let srgb = CGColorSpace(name: CGColorSpace.sRGB),
              let converted = color.converted(to: srgb, intent: .defaultIntent, options: nil),
              let comps = converted.components, comps.count >= 3 else { return nil }
        let r = Int((min(1, max(0, comps[0])) * 255).rounded())
        let g = Int((min(1, max(0, comps[1])) * 255).rounded())
        let b = Int((min(1, max(0, comps[2])) * 255).rounded())
        return String(format: "#%02X%02X%02X", r, g, b)
    }
}
