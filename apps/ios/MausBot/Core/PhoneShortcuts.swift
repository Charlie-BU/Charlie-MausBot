import Foundation
import Observation
#if os(iOS)
import UIKit
#endif

struct PhoneShortcutRecord: Codable, Equatable, Identifiable, Sendable {
    let id: UUID
    var name: String
    var summary: String
    var inputHint: String
    var returnsOutput: Bool
    var confirmBeforeRun: Bool
    var enabled: Bool
    var updatedAt: Double

    func toJSON() -> PhoneJSON {
        var fields: [String: PhoneJSON] = [
            "id": .string(id.uuidString.lowercased()),
            "name": .string(name),
            "returnsOutput": .bool(returnsOutput),
            "confirmBeforeRun": .bool(confirmBeforeRun),
        ]
        if let desc = summary.nonempty {
            fields["description"] = .string(desc)
        }
        if let hint = inputHint.nonempty {
            fields["inputHint"] = .string(hint)
        }
        return .object(fields)
    }
}

enum PhoneShortcutError: LocalizedError, Equatable {
    case invalidInput(String)
    case notFound(String)
    case duplicateName(String)

    var errorDescription: String? {
        switch self {
        case .invalidInput(let msg), .notFound(let msg), .duplicateName(let msg):
            return msg
        }
    }
}

struct PhoneShortcutLedger: Sendable {
    let url: URL?
    private(set) var records: [PhoneShortcutRecord]

    init(url: URL?) {
        self.url = url
        if let url, let data = try? Data(contentsOf: url),
           let decoded = try? JSONDecoder().decode([PhoneShortcutRecord].self, from: data) {
            self.records = Self.sorted(decoded)
        } else {
            self.records = []
        }
    }

    mutating func upsert(_ record: PhoneShortcutRecord) throws {
        let normalized = record.name.trimmed.lowercased()
        if records.contains(where: { $0.id != record.id && $0.name.trimmed.lowercased() == normalized }) {
            throw PhoneShortcutError.duplicateName("快捷指令「\(record.name.trimmed)」已存在。")
        }
        var next = records.filter { $0.id != record.id }
        next.append(record)
        records = Self.sorted(next)
        try persist()
    }

    mutating func remove(id: UUID) throws -> Bool {
        let before = records.count
        records.removeAll { $0.id == id }
        guard records.count != before else { return false }
        try persist()
        return true
    }

    mutating func replace(_ items: [PhoneShortcutRecord]) throws {
        records = Self.sorted(items)
        try persist()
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

    private static func sorted(_ list: [PhoneShortcutRecord]) -> [PhoneShortcutRecord] {
        list.sorted { a, b in
            let order = a.name.localizedCaseInsensitiveCompare(b.name)
            if order != .orderedSame { return order == .orderedAscending }
            return a.id.uuidString < b.id.uuidString
        }
    }
}

@MainActor @Observable
final class PhoneShortcutsExecutor {
    private struct PendingRun {
        let runID: String
        let nonce: String
        let shortcutName: String
        let expiresAt: Double
        let continuation: CheckedContinuation<PhoneJobReply, Never>
        let timeoutTask: Task<Void, Never>
    }

    private var ledger: PhoneShortcutLedger

    @ObservationIgnored var canOpenShortcutsApp: (@MainActor () -> Bool)?
    @ObservationIgnored var urlOpener: (@MainActor (URL) async -> Bool)?
    @ObservationIgnored var confirmationHandler: (@MainActor (String, String?, TimeInterval) async -> Bool)?
    @ObservationIgnored private var pendingRun: PendingRun?
    @ObservationIgnored private var confirming = false

    var shortcuts: [PhoneShortcutRecord] { ledger.records }
    var hasInFlightRun: Bool { pendingRun != nil || confirming }

    init(ledgerURL: URL?) {
        self.ledger = PhoneShortcutLedger(url: ledgerURL)
    }

    func permissionState() -> PhonePermissionState {
        if let check = canOpenShortcutsApp {
            return check()
                ? .authorized(grant: "enabled")
                : .unsupported(reason: "未检测到系统「快捷指令」App，请先在 App Store 安装。")
        }
        #if os(iOS) && !targetEnvironment(simulator)
        if let probe = URL(string: "shortcuts://"), UIApplication.shared.canOpenURL(probe) {
            return .authorized(grant: "enabled")
        }
        return .unsupported(reason: "未检测到系统「快捷指令」App，请先在 App Store 安装。")
        #elseif os(iOS) && targetEnvironment(simulator)
        return .authorized(grant: "enabled")
        #else
        return .unsupported(reason: "当前平台不支持调用 iPhone 系统快捷指令。")
        #endif
    }

    func seedPreview(_ items: [PhoneShortcutRecord]) {
        try? ledger.replace(items)
    }

    func saveShortcut(
        id: UUID? = nil,
        name: String,
        summary: String,
        inputHint: String,
        returnsOutput: Bool,
        confirmBeforeRun: Bool,
        enabled: Bool = true
    ) throws {
        guard let cleanName = name.nonempty else {
            throw PhoneShortcutError.invalidInput("请输入与系统「快捷指令」中完全一致的名称。")
        }
        guard cleanName.count <= 200 else {
            throw PhoneShortcutError.invalidInput("快捷指令名称不能超过 200 个字符。")
        }
        let record = PhoneShortcutRecord(
            id: id ?? UUID(),
            name: cleanName,
            summary: String(summary.trimmed.prefix(300)),
            inputHint: String(inputHint.trimmed.prefix(200)),
            returnsOutput: returnsOutput,
            confirmBeforeRun: confirmBeforeRun,
            enabled: enabled,
            updatedAt: .nowMS
        )
        try ledger.upsert(record)
    }

    func setShortcutEnabled(_ enabled: Bool, id: UUID) throws {
        guard var existing = ledger.records.first(where: { $0.id == id }) else {
            throw PhoneShortcutError.notFound("未找到该快捷指令。")
        }
        existing.enabled = enabled
        existing.updatedAt = .nowMS
        try ledger.upsert(existing)
    }

    func removeShortcut(id: UUID) throws {
        guard try ledger.remove(id: id) else {
            throw PhoneShortcutError.notFound("未找到该快捷指令。")
        }
    }

    func execute(
        tool: String,
        arguments: [String: PhoneJSON],
        foreground: Bool,
        expiresAt: Double = .nowMS + 120_000
    ) async -> PhoneJobReply {
        switch tool {
        case "PHONE_LIST_SHORTCUTS":
            guard permissionState().isAuthorized else {
                return .failure("Shortcuts is not available on this iPhone.", code: "unsupported")
            }
            let allowed = ledger.records.filter(\.enabled).map { $0.toJSON() }
            return .success(.object(["shortcuts": .array(allowed)]))

        case "PHONE_RUN_SHORTCUT":
            return await runShortcut(arguments, foreground: foreground, expiresAt: expiresAt)

        default:
            return .failure("Unsupported shortcuts tool: \(tool)", code: "unsupported")
        }
    }

    private func runShortcut(
        _ arguments: [String: PhoneJSON],
        foreground: Bool,
        expiresAt: Double
    ) async -> PhoneJobReply {
        guard let wantedName = arguments.string("name")?.nonempty else {
            return .failure("Provide non-empty `name`.")
        }
        let inputText = arguments.string("input")
        if let inputText, inputText.count > 8000 {
            return .failure("`input` must be at most 8000 characters.")
        }
        guard permissionState().isAuthorized else {
            return .failure("Shortcuts is not available on this iPhone.", code: "unsupported")
        }
        guard let entry = ledger.records.first(where: {
            $0.enabled && $0.name.trimmed.compare(wantedName, options: [.caseInsensitive]) == .orderedSame
        }) else {
            return .failure(
                "Shortcut `\(wantedName)` is not enabled in MausBot on this iPhone. Ask the person to add and enable it under Apps & connections → Shortcuts.",
                code: "denied"
            )
        }
        guard foreground else {
            return .failure("Open MausBot on the iPhone to run shortcut `\(entry.name)`.", code: "foreground_required")
        }
        guard Double.nowMS + 1000 < expiresAt else {
            return .failure("The requesting turn ended before shortcut `\(entry.name)` could start.", code: "timeout")
        }
        guard !hasInFlightRun else {
            return .failure("Another shortcut is already running on this iPhone.", code: "foreground_required")
        }

        if entry.confirmBeforeRun {
            let budget = min(45.0, max(1.0, (expiresAt - Double.nowMS) / 1000.0 - 2.0))
            confirming = true
            let confirmer = confirmationHandler ?? Self.presentSystemConfirmation
            let approved = await confirmer(entry.name, inputText?.nonempty, budget)
            confirming = false
            guard approved else {
                if Double.nowMS + 1000 >= expiresAt {
                    return .failure("Timed out waiting to confirm shortcut `\(entry.name)` on the iPhone.", code: "timeout")
                }
                return .failure("The user declined running shortcut `\(entry.name)` on their iPhone.", code: "denied")
            }
            guard Double.nowMS + 1000 < expiresAt else {
                return .failure("The requesting turn ended before shortcut `\(entry.name)` could start.", code: "timeout")
            }
            #if os(iOS) && !targetEnvironment(macCatalyst)
            if urlOpener == nil && UIApplication.shared.applicationState != .active {
                return .failure("Open MausBot on the iPhone to run shortcut `\(entry.name)`.", code: "foreground_required")
            }
            #endif
        }

        let waitForResult = arguments.bool("waitForResult") ?? entry.returnsOutput
        let runID = UUID().uuidString.lowercased()
        let nonce = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
            + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        guard let url = Self.buildExecutionURL(
            shortcutName: entry.name,
            input: inputText,
            waitForResult: waitForResult,
            runID: runID,
            nonce: nonce
        ) else {
            return .failure("Could not construct shortcut URL.")
        }

        let opener = urlOpener ?? Self.defaultOpenURL
        if !waitForResult {
            let opened = await opener(url)
            guard opened else {
                return .failure("iOS could not open the Shortcuts app.", code: "unsupported")
            }
            return .success(.object([
                "status": .string("launched"),
                "name": .string(entry.name),
            ]))
        }

        let waitSeconds = max(1, min(95, Int(((expiresAt - Double.nowMS) / 1000.0).rounded(.down))))
        let runDeadline = min(expiresAt, .nowMS + 100_000)
        return await withCheckedContinuation { continuation in
            let timer = Task { @MainActor [weak self] in
                _ = try? await Task.sleep(for: .seconds(waitSeconds))
                self?.finishPending(
                    runID: runID,
                    reply: .failure("Shortcut `\(entry.name)` did not return to MausBot within \(waitSeconds) seconds.", code: "timeout")
                )
            }
            self.pendingRun = PendingRun(
                runID: runID,
                nonce: nonce,
                shortcutName: entry.name,
                expiresAt: runDeadline,
                continuation: continuation,
                timeoutTask: timer
            )
            Task { @MainActor [weak self] in
                let opened = await opener(url)
                if !opened {
                    self?.finishPending(
                        runID: runID,
                        reply: .failure("iOS could not open the Shortcuts app.", code: "unsupported")
                    )
                }
            }
        }
    }

    private static func presentSystemConfirmation(
        shortcutName: String,
        input: String?,
        timeoutSeconds: TimeInterval
    ) async -> Bool {
        #if os(iOS) && !targetEnvironment(macCatalyst)
        guard let presenter = PhoneUIKitHost.topViewController() else { return false }
        let message: String
        if let preview = input.map({ String($0.prefix(240)) })?.nonempty {
            message = "即将打开系统「快捷指令」运行「\(shortcutName)」，传入内容：\n\(preview)"
        } else {
            message = "即将打开系统「快捷指令」运行「\(shortcutName)」。"
        }
        return await withCheckedContinuation { continuation in
            let box = ShortcutConfirmationBox(continuation)
            let alert = UIAlertController(title: "运行快捷指令", message: message, preferredStyle: .alert)
            let timer = Task { @MainActor [weak alert] in
                _ = try? await Task.sleep(for: .seconds(timeoutSeconds))
                alert?.dismiss(animated: true)
                box.resume(false)
            }
            alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in
                timer.cancel()
                box.resume(false)
            })
            alert.addAction(UIAlertAction(title: "运行", style: .default) { _ in
                timer.cancel()
                box.resume(true)
            })
            presenter.present(alert, animated: true) { [weak alert] in
                if alert?.presentingViewController == nil {
                    timer.cancel()
                    box.resume(false)
                }
            }
        }
        #else
        return false
        #endif
    }

    @discardableResult
    func handleCallbackURL(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "openmausbot",
              url.host?.lowercased() == "shortcut-result",
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return false
        }
        var params: [String: String] = [:]
        for item in components.queryItems ?? [] {
            if let value = item.value { params[item.name] = value }
        }
        guard let current = pendingRun,
              let runID = params["job"],
              let nonce = params["nonce"],
              runID == current.runID,
              Self.constantTimeEquals(nonce, current.nonce),
              Double.nowMS <= current.expiresAt else {
            return false
        }
        let status = params["status"] ?? "ok"
        let reply: PhoneJobReply
        switch status {
        case "ok":
            var payload: [String: PhoneJSON] = [
                "status": .string("completed"),
                "name": .string(current.shortcutName),
            ]
            if let output = params["result"] {
                payload["output"] = .string(String(output.prefix(60_000)))
            }
            reply = .success(.object(payload))
        case "cancelled":
            reply = .failure("The user cancelled shortcut `\(current.shortcutName)` on their iPhone.", code: "denied")
        default:
            let detail = params["errorMessage"]?.nonempty ?? "Shortcut execution failed."
            reply = .failure("Shortcut `\(current.shortcutName)` failed: \(String(detail.prefix(500)))")
        }
        finishPending(runID: runID, reply: reply)
        return true
    }

    private func finishPending(runID: String, reply: PhoneJobReply) {
        guard let current = pendingRun, current.runID == runID else { return }
        pendingRun = nil
        current.timeoutTask.cancel()
        current.continuation.resume(returning: reply)
    }

    static func buildExecutionURL(
        shortcutName: String,
        input: String?,
        waitForResult: Bool,
        runID: String,
        nonce: String
    ) -> URL? {
        var outer = URLComponents()
        outer.scheme = "shortcuts"
        if waitForResult {
            outer.host = "x-callback-url"
            outer.path = "/run-shortcut"
        } else {
            outer.host = "run-shortcut"
        }
        var items: [URLQueryItem] = [URLQueryItem(name: "name", value: shortcutName)]
        if let input, !input.isEmpty {
            items.append(URLQueryItem(name: "input", value: "text"))
            items.append(URLQueryItem(name: "text", value: input))
        }
        if waitForResult {
            func callback(_ status: String) -> String {
                var cb = URLComponents()
                cb.scheme = "openmausbot"
                cb.host = "shortcut-result"
                cb.queryItems = [
                    URLQueryItem(name: "job", value: runID),
                    URLQueryItem(name: "nonce", value: nonce),
                    URLQueryItem(name: "status", value: status),
                ]
                return cb.url?.absoluteString ?? ""
            }
            items.append(URLQueryItem(name: "x-source", value: "MausBot"))
            items.append(URLQueryItem(name: "x-success", value: callback("ok")))
            items.append(URLQueryItem(name: "x-cancel", value: callback("cancelled")))
            items.append(URLQueryItem(name: "x-error", value: callback("error")))
        }
        outer.queryItems = items
        return outer.url
    }

    private static func constantTimeEquals(_ a: String, _ b: String) -> Bool {
        let lhs = Array(a.utf8)
        let rhs = Array(b.utf8)
        guard lhs.count == rhs.count else { return false }
        var diff: UInt8 = 0
        for i in lhs.indices { diff |= lhs[i] ^ rhs[i] }
        return diff == 0
    }

    private static func defaultOpenURL(_ url: URL) async -> Bool {
        #if os(iOS)
        return await UIApplication.shared.open(url)
        #else
        return false
        #endif
    }
}

private final class ShortcutConfirmationBox: @unchecked Sendable {
    private let lock = NSLock()
    private var continuation: CheckedContinuation<Bool, Never>?

    init(_ continuation: CheckedContinuation<Bool, Never>) {
        self.continuation = continuation
    }

    func resume(_ value: Bool) {
        lock.lock()
        let waiter = continuation
        continuation = nil
        lock.unlock()
        waiter?.resume(returning: value)
    }
}
