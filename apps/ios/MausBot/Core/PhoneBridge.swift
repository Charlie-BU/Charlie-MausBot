import Foundation
import Observation
#if os(iOS)
import UIKit
#endif

enum PhoneJSON: Codable, Equatable, Sendable {
    case null
    case bool(Bool)
    case int(Int)
    case double(Double)
    case string(String)
    case array([PhoneJSON])
    case object([String: PhoneJSON])

    init(from decoder: Decoder) throws {
        let single = try decoder.singleValueContainer()
        if single.decodeNil() { self = .null; return }
        if let value = try? single.decode(Bool.self) { self = .bool(value); return }
        if let value = try? single.decode(Int.self) { self = .int(value); return }
        if let value = try? single.decode(Double.self) { self = .double(value); return }
        if let value = try? single.decode(String.self) { self = .string(value); return }
        if let value = try? single.decode([String: PhoneJSON].self) { self = .object(value); return }
        if let value = try? single.decode([PhoneJSON].self) { self = .array(value); return }
        throw DecodingError.dataCorruptedError(in: single, debugDescription: "Unsupported JSON value")
    }

    func encode(to encoder: Encoder) throws {
        var single = encoder.singleValueContainer()
        switch self {
        case .null: try single.encodeNil()
        case .bool(let value): try single.encode(value)
        case .int(let value): try single.encode(value)
        case .double(let value): try single.encode(value)
        case .string(let value): try single.encode(value)
        case .array(let value): try single.encode(value)
        case .object(let value): try single.encode(value)
        }
    }

    var stringValue: String? {
        if case .string(let value) = self { return value }
        return nil
    }

    var intValue: Int? {
        switch self {
        case .int(let value): return value
        case .double(let value) where value.rounded() == value && abs(value) < Double(Int.max): return Int(value)
        default: return nil
        }
    }

    var doubleValue: Double? {
        switch self {
        case .double(let value): return value
        case .int(let value): return Double(value)
        default: return nil
        }
    }

    var boolValue: Bool? {
        if case .bool(let value) = self { return value }
        return nil
    }
}

extension Dictionary where Key == String, Value == PhoneJSON {
    func string(_ key: String) -> String? { self[key]?.stringValue }
    func int(_ key: String) -> Int? { self[key]?.intValue }
    func double(_ key: String) -> Double? { self[key]?.doubleValue }
    func bool(_ key: String) -> Bool? { self[key]?.boolValue }

    func strings(_ key: String) -> [String]? {
        guard case .array(let items) = self[key] else { return nil }
        var output: [String] = []
        for item in items {
            guard let text = item.stringValue else { return nil }
            output.append(text)
        }
        return output
    }

    func ints(_ key: String) -> [Int]? {
        guard case .array(let items) = self[key] else { return nil }
        var output: [Int] = []
        for item in items {
            guard let number = item.intValue else { return nil }
            output.append(number)
        }
        return output
    }

    func object(_ key: String) -> [String: PhoneJSON]? {
        if case .object(let fields) = self[key] { return fields }
        return nil
    }
}

enum PhoneCapabilityKind: String, CaseIterable, Codable, Identifiable, Sendable {
    case calendar
    case alarms
    case location
    case messages
    case photos
    case shortcuts

    var id: String { rawValue }

    var title: String {
        switch self {
        case .calendar: return "日历"
        case .alarms: return "闹钟"
        case .location: return "精确位置"
        case .messages: return "短信与 iMessage"
        case .photos: return "照片"
        case .shortcuts: return "快捷指令"
        }
    }

    var symbol: String {
        switch self {
        case .calendar: return "calendar"
        case .alarms: return "alarm"
        case .location: return "location.fill"
        case .messages: return "message.fill"
        case .photos: return "photo.on.rectangle.angled"
        case .shortcuts: return "bolt.horizontal.fill"
        }
    }

    var summary: String {
        switch self {
        case .calendar: return "读取日程、查找空闲时间，创建或更新安排"
        case .alarms: return "查看、设定、开关和删除系统闹钟"
        case .location: return "回答位置相关问题时获取当前精确 GPS 位置"
        case .messages: return "调起系统信息编辑页，由你亲自点按发送"
        case .photos: return "检索相簿与截图、查看指定照片或保存图片回相册"
        case .shortcuts: return "运行你授权的快捷指令，或从操作按钮与 Siri 唤醒 Bot"
        }
    }
}

enum PhonePermissionState: Equatable, Sendable {
    case notDetermined
    case authorized(grant: String, degradedNote: String? = nil)
    case denied
    case unsupported(reason: String)

    var isAuthorized: Bool {
        if case .authorized = self { return true }
        return false
    }
}

struct ConnectionsOverview: Codable, Equatable, Sendable {
    struct ExternalApp: Codable, Equatable, Identifiable, Sendable {
        let id: String
        let name: String
        let kind: String
        let status: String
        var detail: String?

        var isConnected: Bool { status == "connected" }

        var symbol: String {
            let slug = id.split(separator: ":", maxSplits: 1).last.map(String.init)?.lowercased() ?? id.lowercased()
            switch slug {
            case "github", "gitlab": return "chevron.left.forwardslash.chevron.right"
            case "gmail", "email", "outlook", "agentmail": return "envelope"
            case "x", "twitter": return "at"
            case "postiz": return "megaphone"
            case "notion": return "doc.text"
            case "linear", "jira", "asana", "trello": return "line.3.horizontal.decrease.circle"
            case "figma", "higgsfield": return "paintbrush"
            case "vapi", "telnyx", "agentphone": return "phone"
            case "whop", "stripe", "agentcard": return "creditcard"
            default: return "app.connected.to.app.below.fill"
            }
        }
    }

    struct CustomMcp: Codable, Equatable, Identifiable, Sendable {
        let name: String
        let enabled: Bool
        let status: String
        let transport: String
        let scope: String
        var botName: String?

        var id: String { "\(scope):\(botName ?? ""):\(name)" }

        var transportLabel: String {
            transport == "http" ? "远程 HTTP" : "本地进程"
        }

        var scopeLabel: String {
            if let bot = botName?.nonempty { return "仅 \(bot)" }
            return scope == "person" ? "个人" : "工作区"
        }

        var statusLabel: String {
            switch status {
            case "connected": return "已启用"
            case "needs_sign_in": return "待在电脑登录"
            default: return "已停用"
            }
        }
    }

    var externalApps: [ExternalApp]
    var customMcp: [CustomMcp]
}

struct PhoneJobDelivery: Decodable, Equatable, Sendable {
    let id: String
    let tool: String
    let arguments: [String: PhoneJSON]
    let expiresAt: Double
}

struct PhoneJobEnvelope: Decodable, Sendable {
    let job: PhoneJobDelivery?
}

struct PhoneLeaseEnvelope: Decodable, Sendable {
    let active: Bool
}

struct PhoneRegistrationPayload: Encodable, Equatable, Sendable {
    let installId: String
    let name: String
    let platform: String
    let appVersion: String
    let timeZone: String
    let capabilities: [String: String]
}

struct PhoneJobReply: Encodable, Equatable, Sendable {
    let ok: Bool
    var result: PhoneJSON?
    var error: String?
    var code: String?

    static func success(_ result: PhoneJSON) -> Self {
        Self(ok: true, result: result, error: nil, code: nil)
    }

    static func failure(_ error: String, code: String? = nil) -> Self {
        Self(ok: false, result: nil, error: String(error.prefix(1800)), code: code)
    }
}

@MainActor @Observable
final class PhoneBridge {
    let calendar = PhoneCalendarExecutor()
    let alarms: PhoneAlarmsExecutor
    let location = PhoneLocationExecutor()
    let photos: PhonePhotosExecutor
    let shortcuts: PhoneShortcutsExecutor

    @ObservationIgnored var messageSender: (@MainActor ([String], String) async -> PhoneJobReply)?
    @ObservationIgnored var canSendMessages: (@MainActor () -> Bool)?

    private(set) var permissions: [PhoneCapabilityKind: PhonePermissionState] = [:]
    private(set) var overview: ConnectionsOverview?
    private(set) var overviewError: String?
    private(set) var loadingOverview = false
    private(set) var busyCapability: PhoneCapabilityKind?
    private(set) var syncIssue: String?
    private(set) var phoneNotOffered = false

    @ObservationIgnored private var pollTask: Task<Void, Never>?
    @ObservationIgnored private var activeJobTask: Task<Void, Never>?
    @ObservationIgnored private var pollGeneration = 0
    @ObservationIgnored private var syncTask: Task<Void, Never>?
    @ObservationIgnored private var syncDirty = false
    @ObservationIgnored private var serverMayHaveRegistration = false
    @ObservationIgnored private var sleepTask: Task<Void, Never>?
    @ObservationIgnored private var permissionOverrides: [PhoneCapabilityKind: PhonePermissionState] = [:]

    init(
        ledgerURL: URL?,
        shortcutsURL: URL? = nil,
        alarmScheduler: (any PhoneAlarmScheduler)? = nil,
        photoBackend: (any PhonePhotoBackend)? = nil
    ) {
        self.alarms = PhoneAlarmsExecutor(ledgerURL: ledgerURL, scheduler: alarmScheduler)
        self.photos = PhonePhotosExecutor(backend: photoBackend)
        self.shortcuts = PhoneShortcutsExecutor(ledgerURL: shortcutsURL)
    }

    func bind(to workspace: Workspace) {
        location.observeChanges { [weak self, weak workspace] in
            guard let self, let workspace else { return }
            self.refreshPermissions()
            if workspace.hasLiveServer {
                self.scheduleSync(in: workspace)
            }
        }
    }

    func setPermissionOverride(_ state: PhonePermissionState?, for kind: PhoneCapabilityKind) {
        permissionOverrides[kind] = state
        refreshPermissions()
    }

    func refreshPermissions() {
        var next: [PhoneCapabilityKind: PhonePermissionState] = [:]
        next[.calendar] = permissionOverrides[.calendar] ?? calendar.permissionState()
        next[.alarms] = permissionOverrides[.alarms] ?? alarms.permissionState()
        next[.location] = permissionOverrides[.location] ?? location.permissionState()
        if let override = permissionOverrides[.messages] {
            next[.messages] = override
        } else if let check = canSendMessages {
            next[.messages] = check()
                ? .authorized(grant: "send")
                : .unsupported(reason: "此设备未配置短信或 iMessage 发送功能。")
        } else {
            #if os(iOS) && targetEnvironment(simulator)
            next[.messages] = .unsupported(reason: "模拟器不支持发送系统短信或 iMessage。")
            #else
            next[.messages] = .unsupported(reason: "此平台不支持系统信息编辑页。")
            #endif
        }
        next[.photos] = permissionOverrides[.photos] ?? photos.permissionState()
        next[.shortcuts] = permissionOverrides[.shortcuts] ?? shortcuts.permissionState()
        permissions = next
        alarms.refresh()
    }

    func permission(for kind: PhoneCapabilityKind) -> PhonePermissionState {
        permissions[kind] ?? .notDetermined
    }

    func isEnabled(_ kind: PhoneCapabilityKind, in workspace: Workspace) -> Bool {
        guard permission(for: kind).isAuthorized else { return false }
        return workspace.local.phoneApps.contains(kind.rawValue)
    }

    func activeCapabilities(in workspace: Workspace) -> [String: String] {
        var active: [String: String] = [:]
        for kind in PhoneCapabilityKind.allCases where workspace.local.phoneApps.contains(kind.rawValue) {
            if case .authorized(let grant, _) = permission(for: kind) {
                active[kind.rawValue] = grant
            }
        }
        return active
    }

    func toggleAuthorized(_ enabled: Bool, for kind: PhoneCapabilityKind, in workspace: Workspace) {
        guard permission(for: kind).isAuthorized else { return }
        if enabled {
            workspace.local.phoneApps.insert(kind.rawValue)
        } else {
            workspace.local.phoneApps.remove(kind.rawValue)
        }
        workspace.scheduleSave()
        scheduleSync(in: workspace)
    }

    func setEnabled(_ enabled: Bool, for kind: PhoneCapabilityKind, in workspace: Workspace) async {
        guard busyCapability == nil else { return }
        refreshPermissions()
        if enabled {
            switch permission(for: kind) {
            case .notDetermined:
                busyCapability = kind
                let granted: Bool
                switch kind {
                case .calendar: granted = await calendar.requestAccess()
                case .alarms: granted = await alarms.requestAccess()
                case .location: granted = await location.requestAccess()
                case .messages: granted = permission(for: .messages).isAuthorized
                case .photos: granted = await photos.requestAccess()
                case .shortcuts: granted = permission(for: .shortcuts).isAuthorized
                }
                busyCapability = nil
                refreshPermissions()
                guard granted, permission(for: kind).isAuthorized else { return }
            case .authorized:
                break
            case .denied, .unsupported:
                return
            }
            workspace.local.phoneApps.insert(kind.rawValue)
        } else {
            workspace.local.phoneApps.remove(kind.rawValue)
        }
        workspace.scheduleSave()
        await syncNow(in: workspace)
    }

    func scheduleSync(in workspace: Workspace) {
        syncDirty = true
        guard syncTask == nil else { return }
        syncTask = Task { [weak self, weak workspace] in
            guard let self else { return }
            defer { self.syncTask = nil }
            while self.syncDirty && !Task.isCancelled {
                self.syncDirty = false
                guard let workspace else { return }
                await self.performSync(in: workspace)
            }
        }
    }

    func syncNow(in workspace: Workspace) async {
        scheduleSync(in: workspace)
        await syncTask?.value
    }

    private func performSync(in workspace: Workspace) async {
        refreshPermissions()
        #if DEBUG || VERIFICATION
        if workspace.preview { return }
        #endif
        guard !workspace.closed, workspace.online else {
            stopPolling()
            return
        }
        let active = activeCapabilities(in: workspace)
        if active.isEmpty {
            stopPolling()
            guard workspace.local.phoneRegistered || serverMayHaveRegistration else { return }
            do {
                try await workspace.server.delete("phones/self")
                serverMayHaveRegistration = false
                workspace.local.phoneRegistered = false
                workspace.scheduleSave()
                syncIssue = nil
                phoneNotOffered = false
            } catch is CancellationError {
                return
            } catch let urlError as URLError where urlError.code == .cancelled {
                return
            } catch ClientError.server(401, _) {
                workspace.report(ClientError.server(401, ""))
            } catch {
                syncIssue = error.localizedDescription
            }
            return
        }
        let installID: String
        if let existing = workspace.local.phoneInstallId?.nonempty {
            installID = existing
        } else {
            let created = UUID().uuidString.lowercased()
            workspace.local.phoneInstallId = created
            workspace.scheduleSave()
            installID = created
        }
        let payload = PhoneRegistrationPayload(
            installId: installID,
            name: Self.deviceName(),
            platform: "ios",
            appVersion: (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String)?.nonempty ?? "1.0",
            timeZone: TimeZone.current.identifier,
            capabilities: active
        )
        do {
            struct Registered: Decodable { struct Record: Decodable { let key: String }; let phone: Record? }
            let body = try JSONEncoder().encode(payload)
            serverMayHaveRegistration = true
            let _: Registered = try await workspace.server.sendJSON("phones/self", body: body, method: "PUT")
            syncIssue = nil
            phoneNotOffered = false
            if !workspace.local.phoneRegistered {
                workspace.local.phoneRegistered = true
                workspace.scheduleSave()
            }
            if workspace.foreground && !syncDirty {
                ensurePolling(in: workspace)
            } else if !workspace.foreground {
                stopPolling()
            }
        } catch is CancellationError {
            return
        } catch let urlError as URLError where urlError.code == .cancelled {
            return
        } catch let ClientError.server(403, reason) {
            serverMayHaveRegistration = false
            stopPolling()
            if reason.localizedCaseInsensitiveContains("removed") {
                phoneNotOffered = false
                syncIssue = "此 iPhone 已在电脑上移除，请重新配对后再启用本机能力。"
            } else if !workspace.admin && !workspace.companion {
                phoneNotOffered = false
                syncIssue = "当前设备为普通访客配对，仅管理员设备可共享 iPhone 原生能力。"
            } else {
                phoneNotOffered = true
                syncIssue = nil
            }
        } catch ClientError.server(401, _) {
            stopPolling()
            workspace.report(ClientError.server(401, ""))
        } catch {
            syncIssue = error.localizedDescription
            stopPolling()
        }
    }

    func suspend() {
        syncDirty = false
        syncTask?.cancel()
        syncTask = nil
        stopPolling()
    }

    func stopPolling() {
        pollGeneration += 1
        pollTask?.cancel()
        pollTask = nil
        sleepTask?.cancel()
        sleepTask = nil
    }

    func wake(in workspace: Workspace) {
        sleepTask?.cancel()
        sleepTask = nil
        if workspace.online && workspace.foreground && !activeCapabilities(in: workspace).isEmpty {
            ensurePolling(in: workspace)
        }
    }

    func loadOverview(in workspace: Workspace) async {
        guard !loadingOverview else { return }
        loadingOverview = true
        defer { loadingOverview = false }
        do {
            let result: ConnectionsOverview = try await workspace.server.get("connections/overview")
            guard !Task.isCancelled else { return }
            overview = result
            overviewError = nil
        } catch {
            guard !Task.isCancelled else { return }
            if case ClientError.server(401, _) = error { workspace.report(error) }
            overviewError = error.localizedDescription
        }
    }

    private func ensurePolling(in workspace: Workspace) {
        guard pollTask == nil, !workspace.closed, workspace.online else { return }
        pollGeneration += 1
        let generation = pollGeneration
        pollTask = Task { [weak self, weak workspace] in
            guard let self else { return }
            defer {
                if self.pollGeneration == generation {
                    self.pollTask = nil
                }
            }
            var backoff = 1
            while !Task.isCancelled && self.pollGeneration == generation {
                if let inFlight = self.activeJobTask {
                    await inFlight.value
                }
                guard !Task.isCancelled, self.pollGeneration == generation,
                      let workspace, !workspace.closed, workspace.online, workspace.foreground,
                      !self.activeCapabilities(in: workspace).isEmpty else { return }
                do {
                    let envelope: PhoneJobEnvelope = try await workspace.server.get("phones/self/jobs", timeout: 35)
                    backoff = 1
                    guard !Task.isCancelled, self.pollGeneration == generation else { return }
                    if let job = envelope.job {
                        await self.handle(job, in: workspace)
                    }
                } catch is CancellationError {
                    return
                } catch let urlError as URLError where urlError.code == .cancelled {
                    return
                } catch ClientError.server(404, _) {
                    await self.syncNow(in: workspace)
                    await self.sleepOrWake(seconds: 1, generation: generation)
                } catch ClientError.server(401, _) {
                    workspace.report(ClientError.server(401, ""))
                    return
                } catch ClientError.server(403, _) {
                    self.phoneNotOffered = true
                    return
                } catch {
                    await self.sleepOrWake(seconds: backoff, generation: generation)
                    backoff = min(15, backoff * 2)
                }
            }
        }
    }

    private func sleepOrWake(seconds: Int, generation: Int) async {
        guard pollGeneration == generation, !Task.isCancelled else { return }
        let sleeper = Task<Void, Never> {
            _ = try? await Task.sleep(for: .seconds(seconds))
        }
        sleepTask = sleeper
        await sleeper.value
        if sleepTask == sleeper {
            sleepTask = nil
        }
    }

    func handle(_ job: PhoneJobDelivery, in workspace: Workspace) async {
        guard job.expiresAt > Double.nowMS else { return }
        let runner = Task { @MainActor [weak self, weak workspace] in
            guard let self, let workspace else { return }
            #if os(iOS)
            var taskID: UIBackgroundTaskIdentifier = .invalid
            taskID = UIApplication.shared.beginBackgroundTask(withName: "MausBotPhoneJob") {
                if taskID != .invalid {
                    UIApplication.shared.endBackgroundTask(taskID)
                    taskID = .invalid
                }
            }
            defer {
                if taskID != .invalid {
                    UIApplication.shared.endBackgroundTask(taskID)
                }
            }
            #endif

            do {
                let lease: PhoneLeaseEnvelope = try await workspace.server.post("phones/self/jobs/\(job.id)/lease", [:])
                guard lease.active else { return }
            } catch {
                return
            }

            let reply = await self.execute(job, in: workspace)
            guard let body = try? JSONEncoder().encode(reply) else { return }
            for _ in 0..<25 {
                if workspace.online || workspace.closed || Double.nowMS >= job.expiresAt { break }
                _ = try? await Task.sleep(for: .milliseconds(200))
            }
            struct Ack: Decodable { let ok: Bool }
            for delayMS in [0, 500, 1500, 3000] {
                if workspace.closed || Double.nowMS >= job.expiresAt { break }
                if delayMS > 0 {
                    _ = try? await Task.sleep(for: .milliseconds(delayMS))
                    if workspace.closed || Double.nowMS >= job.expiresAt { break }
                }
                do {
                    let _: Ack = try await workspace.server.sendJSON("phones/self/jobs/\(job.id)/result", body: body)
                    break
                } catch let ClientError.server(status, _) where (400..<500).contains(status) {
                    break
                } catch {
                    continue
                }
            }
        }
        activeJobTask = runner
        await runner.value
        if activeJobTask == runner {
            activeJobTask = nil
        }
    }

    func execute(_ job: PhoneJobDelivery, in workspace: Workspace) async -> PhoneJobReply {
        let cap: PhoneCapabilityKind?
        switch job.tool {
        case "PHONE_LIST_CALENDARS", "PHONE_LIST_EVENTS", "PHONE_GET_EVENT", "PHONE_FIND_FREE_TIME",
             "PHONE_CREATE_EVENT", "PHONE_UPDATE_EVENT", "PHONE_DELETE_EVENT":
            cap = .calendar
        case "PHONE_LIST_ALARMS", "PHONE_GET_ALARM", "PHONE_CREATE_ALARM", "PHONE_UPDATE_ALARM", "PHONE_DELETE_ALARM":
            cap = .alarms
        case "PHONE_READ_LOCATION":
            cap = .location
        case "PHONE_SEND_MESSAGE":
            cap = .messages
        case "PHONE_LIST_ALBUMS", "PHONE_LIST_PHOTOS", "PHONE_GET_PHOTO",
             "PHONE_SAVE_PHOTO", "PHONE_UPDATE_PHOTO", "PHONE_DELETE_PHOTOS":
            cap = .photos
        case "PHONE_LIST_SHORTCUTS", "PHONE_RUN_SHORTCUT":
            cap = .shortcuts
        default:
            cap = nil
        }
        guard let cap else {
            return .failure("Unsupported phone tool: \(job.tool)", code: "unsupported")
        }
        guard isEnabled(cap, in: workspace) else {
            return .failure("\(cap.title) is turned off in MausBot on this iPhone.", code: "denied")
        }
        switch cap {
        case .calendar:
            return calendar.execute(tool: job.tool, arguments: job.arguments)
        case .alarms:
            return await alarms.execute(tool: job.tool, arguments: job.arguments)
        case .location:
            return await location.readCurrentLocation()
        case .messages:
            return await executeMessage(job.arguments, in: workspace)
        case .photos:
            let server = workspace.server
            struct MediaAck: Decodable { let ok: Bool }
            return await photos.execute(
                tool: job.tool,
                arguments: job.arguments,
                foreground: workspace.foreground,
                uploadMedia: { path, bytes, mime in
                    let _: MediaAck = try await server.sendRaw(path, body: bytes, mime: mime, timeout: 90)
                },
                downloadMedia: { path in
                    try await server.getRaw(path, timeout: 90)
                }
            )
        case .shortcuts:
            return await shortcuts.execute(
                tool: job.tool,
                arguments: job.arguments,
                foreground: workspace.foreground,
                expiresAt: job.expiresAt
            )
        }
    }

    private func executeMessage(_ arguments: [String: PhoneJSON], in workspace: Workspace) async -> PhoneJobReply {
        guard let text = arguments.string("text")?.nonempty else {
            return .failure("Provide non-empty `text`.")
        }
        guard workspace.foreground else {
            return .failure("Open MausBot on the iPhone to review and tap Send on this message.", code: "foreground_required")
        }
        var recipients = arguments.strings("recipients")?.map(\.trimmed).filter { !$0.isEmpty } ?? []
        if recipients.isEmpty, let single = arguments.string("to")?.nonempty {
            recipients = [single]
        }
        guard let sender = messageSender else {
            return .failure("This device cannot send SMS or iMessage.", code: "unsupported")
        }
        return await sender(recipients, text)
    }

    private static func deviceName() -> String {
        #if os(iOS)
        let raw = UIDevice.current.name.trimmed
        return raw.isEmpty ? "iPhone" : String(raw.prefix(120))
        #else
        let raw = Host.current().localizedName?.trimmed ?? ""
        return raw.isEmpty ? "iPhone" : String(raw.prefix(120))
        #endif
    }
}

#if os(iOS) && !targetEnvironment(macCatalyst)
enum PhoneUIKitHost {
    @MainActor
    static func topViewController() -> UIViewController? {
        guard UIApplication.shared.applicationState == .active else { return nil }
        let scenes = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .filter { $0.activationState == .foregroundActive }
        let root = scenes
            .flatMap(\.windows)
            .first(where: \.isKeyWindow)?.rootViewController
            ?? scenes.flatMap(\.windows).first?.rootViewController
        var current = root
        while let presented = current?.presentedViewController {
            if presented.isBeingDismissed { return nil }
            current = presented
        }
        guard let candidate = current,
              !candidate.isBeingDismissed,
              !candidate.isBeingPresented,
              candidate.presentedViewController == nil,
              candidate.viewIfLoaded?.window != nil else {
            return nil
        }
        return candidate
    }
}
#endif
