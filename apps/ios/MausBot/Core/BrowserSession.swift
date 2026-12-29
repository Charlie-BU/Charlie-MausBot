import CoreGraphics
import Foundation
import ImageIO
import Observation

struct BrowserTab: Codable, Equatable, Identifiable, Sendable {
    let tabId: String
    var title: String
    var url: String
    var active: Bool

    var id: String { tabId }

    var displayTitle: String {
        if let clean = title.nonempty { return clean }
        if let host = BrowserAddress.hostLabel(url) { return host }
        return "新标签页"
    }
}

struct BrowserDialog: Codable, Equatable, Sendable {
    let type: String
    let message: String
    let defaultValue: String
}

struct BrowserControlState: Codable, Equatable, Sendable {
    var held: Bool
    var owned: Bool
    var controlling: Bool
    var dialog: BrowserDialog?
}

enum BrowserPillState: Equatable, Sendable {
    case connecting
    case watching
    case botActive
    case taking
    case waiting
    case yours
    case heldOnOtherView
    case heldElsewhere

    func label(botName: String) -> String {
        switch self {
        case .connecting: return "连接中…"
        case .watching: return "正在观看"
        case .botActive: return "\(botName) 正在使用"
        case .taking: return "正在接管…"
        case .waiting: return "等待 \(botName) 完成…"
        case .yours: return "你正在操作"
        case .heldOnOtherView: return "已在你的其他视图接管"
        case .heldElsewhere: return "其他人正在操作"
        }
    }

    var canTake: Bool {
        self == .watching || self == .botActive || self == .heldOnOtherView
    }

    var canHandBack: Bool {
        self == .yours || self == .heldOnOtherView
    }
}

enum BrowserUnavailable: Equatable, Sendable {
    case disabledOnBot
    case engineMissing
    case companionPermissionOff
    case tooManyViewers
    case disconnected(String)

    var symbol: String {
        switch self {
        case .disabledOnBot: return "globe"
        case .engineMissing: return "arrow.down.circle"
        case .companionPermissionOff: return "lock.laptopcomputer"
        case .tooManyViewers: return "rectangle.stack"
        case .disconnected: return "wifi.exclamationmark"
        }
    }

    var title: String {
        switch self {
        case .disabledOnBot: return "尚未启用内置浏览器"
        case .engineMissing: return "电脑端未安装浏览器组件"
        case .companionPermissionOff: return "尚未为此 iPhone 开启浏览器权限"
        case .tooManyViewers: return "打开的浏览器视图过多"
        case .disconnected: return "浏览器连接已断开"
        }
    }

    var detail: String {
        switch self {
        case .disabledOnBot:
            return "请先在电脑端该 Bot 的设置中开启内置浏览器。"
        case .engineMissing:
            return "请先在电脑或服务器上安装内置浏览器组件后再试。"
        case .companionPermissionOff:
            return "请在电脑的「设置 → 远程访问」中，为此设备打开「允许控制浏览器」。"
        case .tooManyViewers:
            return "请先关闭其他设备或窗口中的浏览器面板，再重新连接。"
        case .disconnected(let reason):
            return reason.nonempty ?? "请检查网络连接后重试。"
        }
    }

    var canRetry: Bool {
        switch self {
        case .tooManyViewers, .disconnected, .companionPermissionOff, .engineMissing:
            return true
        case .disabledOnBot:
            return false
        }
    }

    static func classify(_ error: Error, companion: Bool) -> Self {
        if case let ClientError.server(status, reason) = error {
            let lower = reason.lowercased()
            if status == 403 && (companion || lower.contains("browser control")) {
                return .companionPermissionOff
            }
            if status == 409 && (lower.contains("enable this bot's browser") || lower.contains("profile first")) {
                return .disabledOnBot
            }
            if status == 429 || lower.contains("too many browser views") {
                return .tooManyViewers
            }
            if status == 503 && (lower.contains("install the browser") || lower.contains("browser engine")) {
                return .engineMissing
            }
            return .disconnected(error.localizedDescription)
        }
        return .disconnected(error.localizedDescription)
    }
}

// Ported from t3code's resolveAddressBarInput (packages/shared/src/preview.ts, MIT, Copyright (c) 2026 T3 Tools Inc.).
enum BrowserAddress {
    private static let nonWebSchemes: Set<String> = [
        "about", "blob", "chrome", "data", "file", "ftp", "javascript",
        "mailto", "sms", "ssh", "tel", "view-source", "ws", "wss"
    ]

    static func resolve(_ raw: String) -> String? {
        let text = raw.trimmed
        guard !text.isEmpty else { return nil }
        if text.range(of: #"^[A-Za-z][A-Za-z0-9+.-]*://"#, options: .regularExpression) != nil {
            return webURL(text)
        }
        if !text.contains(where: \.isWhitespace) {
            if let colon = text.firstIndex(of: ":"),
               text[..<colon].range(of: #"^[A-Za-z][A-Za-z0-9+.-]*$"#, options: .regularExpression) != nil {
                let scheme = text[..<colon].lowercased()
                let isBareHostPort = text.range(of: #"^[^/?#:@]+:\d+(?:[/?#]|$)"#, options: .regularExpression) != nil
                if nonWebSchemes.contains(scheme) || !isBareHostPort {
                    return (scheme == "http" || scheme == "https") ? webURL(text) : nil
                }
            }
            let firstSegment = text.prefix { !["/", "?", "#"].contains($0) }
            let authority = firstSegment.split(separator: "@", maxSplits: 1).last.map(String.init) ?? String(firstSegment)
            let host: String
            let hasPort: Bool
            if let portRange = authority.range(of: #":\d+$"#, options: .regularExpression) {
                host = String(authority[..<portRange.lowerBound])
                hasPort = true
            } else {
                host = authority
                hasPort = false
            }
            let isIPOrLocal = host.caseInsensitiveCompare("localhost") == .orderedSame ||
                host.range(of: #"^\d{1,3}(?:\.\d{1,3}){3}$"#, options: .regularExpression) != nil ||
                host.range(of: #"^\[[\da-fA-F:.]+\]$"#, options: .regularExpression) != nil
            let isDomain = host.range(of: #"^[^.]+(?:\.[^.]+)+\.?$"#, options: .regularExpression) != nil
            if hasPort || isIPOrLocal || isDomain, let resolved = webURL(text) {
                return resolved
            }
        }
        var allowed = CharacterSet.urlQueryAllowed
        allowed.remove(charactersIn: "&+=?#/")
        let query = text.addingPercentEncoding(withAllowedCharacters: allowed) ?? text
        return webURL("https://duckduckgo.com/?q=" + query)
    }

    static func hostLabel(_ raw: String) -> String? {
        guard !raw.isEmpty, raw != "about:blank", let parts = URLComponents(string: raw),
              let host = parts.host?.nonempty else { return nil }
        let clean = host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
        if let port = parts.port { return "\(clean):\(port)" }
        return clean
    }

    static func displayAddress(_ raw: String) -> String {
        raw == "about:blank" ? "" : raw
    }

    private static func webURL(_ text: String) -> String? {
        guard text.utf8.count <= 8192,
              text.range(of: #"[\u0000-\u0020\u007f\\]"#, options: .regularExpression) == nil else { return nil }
        let candidate: String
        if text.contains("://") {
            candidate = text
        } else {
            let isLoopback = text.range(
                of: #"^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::|\/|$)"#,
                options: [.regularExpression, .caseInsensitive]
            ) != nil
            candidate = (isLoopback ? "http://" : "https://") + text
        }
        guard var parts = URLComponents(string: candidate),
              let scheme = parts.scheme?.lowercased(), ["http", "https"].contains(scheme),
              let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil else { return nil }
        parts.scheme = scheme
        if parts.path.isEmpty { parts.path = "/" }
        return parts.url?.absoluteString
    }
}

struct BrowserPagePoint: Equatable, Sendable {
    let x: Double
    let y: Double
    let scale: Double
}

enum BrowserGeometry {
    static func frameViewport(imageWidth: Int, imageHeight: Int, deviceWidth: Int, deviceHeight: Int) -> CGSize {
        guard imageWidth > 0, imageHeight > 0, deviceWidth > 0, deviceHeight > 0 else {
            return CGSize(width: max(1, deviceWidth), height: max(1, deviceHeight))
        }
        let depicted = Double(imageHeight) * Double(deviceWidth) / Double(imageWidth)
        let tolerance = max(1.0, Double(deviceWidth) / Double(imageWidth))
        let height = abs(depicted - Double(deviceHeight)) <= tolerance ? Double(deviceHeight) : depicted.rounded()
        return CGSize(width: Double(deviceWidth), height: max(1, height))
    }

    static func mapFromFittedImage(point: CGPoint, fittedSize: CGSize, viewport: CGSize, clamp: Bool) -> BrowserPagePoint? {
        guard fittedSize.width > 0, fittedSize.height > 0, viewport.width > 0, viewport.height > 0 else { return nil }
        let scaleX = Double(viewport.width / fittedSize.width)
        let scaleY = Double(viewport.height / fittedSize.height)
        let rawX = Double(point.x) * scaleX
        let rawY = Double(point.y) * scaleY
        let maxW = Double(viewport.width)
        let maxH = Double(viewport.height)
        let inside = rawX >= 0 && rawY >= 0 && rawX <= maxW && rawY <= maxH
        if !inside && !clamp { return nil }
        return BrowserPagePoint(
            x: min(max(rawX, 0), maxW),
            y: min(max(rawY, 0), maxH),
            scale: scaleX
        )
    }
}

enum BrowserKey: Sendable {
    case backspace
    case enter

    var key: String {
        switch self {
        case .backspace: return "Backspace"
        case .enter: return "Enter"
        }
    }

    var code: String { key }

    var virtualKeyCode: Int {
        switch self {
        case .backspace: return 8
        case .enter: return 13
        }
    }
}

struct BrowserActionPayload: Equatable, Sendable {
    var fields: [String: PhoneJSON]

    var type: String { fields.string("type") ?? "" }
    var eventType: String { fields.string("eventType") ?? "" }

    var isMovement: Bool {
        type == "input_mouse" && (eventType == "mouseMoved" || eventType == "mouseWheel")
    }

    var isBatchable: Bool {
        type == "input_mouse" || type == "input_keyboard"
    }

    var isRelease: Bool {
        (type == "input_mouse" && eventType == "mouseReleased") ||
        (type == "input_keyboard" && eventType == "keyUp")
    }

    var allowedAfterHalt: Bool {
        isRelease || !isBatchable
    }

    func encodedSize() -> Int {
        (try? JSONEncoder().encode(fields).count) ?? 256
    }

    func body(viewerId: String) throws -> Data {
        var merged = fields
        merged["viewerId"] = .string(viewerId)
        return try JSONEncoder().encode(merged)
    }
}

struct BrowserActionQueue {
    static let limit = 32
    static let maxBatchBytes = 24_000

    private(set) var items: [BrowserActionPayload] = []
    private(set) var halted = false

    var isEmpty: Bool { items.isEmpty }
    var count: Int { items.count }

    private static func clampDelta(_ value: Double) -> Double {
        min(10_000, max(-10_000, value.isFinite ? value : 0))
    }

    mutating func enqueue(_ item: BrowserActionPayload) -> Bool {
        if halted && !item.allowedAfterHalt { return true }
        if let last = items.last, last.isMovement, item.isMovement,
           last.eventType == item.eventType,
           last.fields["modifiers"] == item.fields["modifiers"],
           last.fields["button"] == item.fields["button"] {
            if item.eventType == "mouseWheel" {
                var combined = item
                let dx = Self.clampDelta((last.fields.double("deltaX") ?? 0) + (item.fields.double("deltaX") ?? 0))
                let dy = Self.clampDelta((last.fields.double("deltaY") ?? 0) + (item.fields.double("deltaY") ?? 0))
                combined.fields["deltaX"] = .double(dx)
                combined.fields["deltaY"] = .double(dy)
                items[items.count - 1] = combined
            } else {
                items[items.count - 1] = item
            }
            return true
        }
        if items.count >= Self.limit {
            if item.isMovement { return true }
            if let index = items.firstIndex(where: \.isMovement) {
                items.remove(at: index)
            } else {
                halt()
                guard item.allowedAfterHalt, items.count < Self.limit else { return false }
            }
        }
        items.append(item)
        return true
    }

    mutating func dequeueBatch(maxBatch: Int) -> (payload: BrowserActionPayload, raw: [BrowserActionPayload])? {
        guard !items.isEmpty else { return nil }
        let first = items.removeFirst()
        let limit = halted ? 1 : max(1, min(64, maxBatch))
        guard limit > 1, first.isBatchable else { return (first, [first]) }
        var batch = [first]
        var bytes = first.encodedSize()
        while batch.count < limit, let candidate = items.first, candidate.isBatchable {
            let nextBytes = candidate.encodedSize()
            if bytes + nextBytes > Self.maxBatchBytes { break }
            bytes += nextBytes
            batch.append(items.removeFirst())
        }
        if batch.count == 1 { return (first, batch) }
        let payload = BrowserActionPayload(fields: [
            "type": .string("input_batch"),
            "events": .array(batch.map { .object($0.fields) })
        ])
        return (payload, batch)
    }

    mutating func halt(failedBatch: [BrowserActionPayload] = []) {
        let salvaged = failedBatch.dropFirst().filter(\.isRelease)
        items.removeAll { !$0.allowedAfterHalt }
        if !salvaged.isEmpty {
            items.insert(contentsOf: salvaged, at: 0)
        }
        halted = true
    }

    mutating func resetHaltIfDrained() {
        if items.isEmpty { halted = false }
    }

    mutating func dropStaleAfterWait() -> Bool {
        let before = items
        items = before.filter { $0.type == "navigate" || $0.type == "tab-new" }
        return before.contains { $0.type != "navigate" && $0.type != "tab-new" && !$0.isMovement }
    }

    mutating func clear() {
        items.removeAll()
        halted = false
    }
}

enum BrowserLiveEvent: Equatable, Sendable {
    case waiting
    case ready(viewerId: String, inputBatch: Int)
    case heartbeat
    case frame(seq: Int, data: Data, deviceWidth: Int?, deviceHeight: Int?)
    case tabs([BrowserTab])
    case url(String)
    case status(viewportWidth: Int, viewportHeight: Int)
    case control(BrowserControlState)
    case error(retryable: Bool, asleep: Bool, message: String?)

    static func parse(name: String, data: Data) -> Self? {
        switch name {
        case "waiting":
            return .waiting
        case "heartbeat":
            return .heartbeat
        case "ready":
            guard let fields = try? JSONDecoder().decode([String: PhoneJSON].self, from: data),
                  let id = fields.string("viewerId")?.nonempty else { return nil }
            let rawBatch = fields.int("inputBatch") ?? 1
            return .ready(viewerId: id, inputBatch: max(1, min(64, rawBatch)))
        case "frame":
            struct WireFrame: Decodable {
                struct Meta: Decodable {
                    var deviceWidth: Int?
                    var deviceHeight: Int?
                }
                let seq: Int
                let data: String
                var metadata: Meta?
            }
            guard let wire = try? JSONDecoder().decode(WireFrame.self, from: data),
                  wire.seq >= 1,
                  let decoded = Data(base64Encoded: wire.data), !decoded.isEmpty else { return nil }
            return .frame(seq: wire.seq, data: decoded, deviceWidth: wire.metadata?.deviceWidth, deviceHeight: wire.metadata?.deviceHeight)
        case "tabs":
            struct WireTabs: Decodable { let tabs: [BrowserTab] }
            guard let wire = try? JSONDecoder().decode(WireTabs.self, from: data) else { return nil }
            return .tabs(wire.tabs)
        case "url":
            guard let fields = try? JSONDecoder().decode([String: PhoneJSON].self, from: data),
                  let url = fields.string("url") else { return nil }
            return .url(url)
        case "status":
            guard let fields = try? JSONDecoder().decode([String: PhoneJSON].self, from: data),
                  let w = fields.int("viewportWidth"), let h = fields.int("viewportHeight"),
                  w > 0, h > 0 else { return nil }
            return .status(viewportWidth: w, viewportHeight: h)
        case "control":
            struct WireControl: Decodable {
                var held: Bool?
                var owned: Bool?
                var controlling: Bool?
                var dialog: BrowserDialog?
            }
            guard let wire = try? JSONDecoder().decode(WireControl.self, from: data) else { return nil }
            return .control(BrowserControlState(
                held: wire.held == true,
                owned: wire.owned == true,
                controlling: wire.controlling == true,
                dialog: wire.dialog
            ))
        case "error":
            guard let fields = try? JSONDecoder().decode([String: PhoneJSON].self, from: data) else {
                return .error(retryable: true, asleep: false, message: nil)
            }
            return .error(
                retryable: fields.bool("retryable") == true,
                asleep: fields.bool("asleep") == true,
                message: fields.string("message")
            )
        default:
            return nil
        }
    }
}

private struct BrowserActionReply: Decodable, Sendable {
    var ok: Bool?
    var waited: Bool?
    var notice: String?
}

@MainActor @Observable
final class BrowserSession {
    enum Phase: Equatable {
        case connecting
        case starting
        case live
        case asleep
        case unavailable(BrowserUnavailable)
    }

    let botID: String
    var botName: String
    var botBusy: Bool
    let threadID: String?
    private let server: Server
    private let companion: Bool
    private let previewMode: Bool

    private(set) var phase: Phase = .connecting
    private(set) var frame: CGImage?
    private(set) var viewport = CGSize(width: 1280, height: 800)
    private(set) var tabs: [BrowserTab] = []
    private(set) var currentURL = ""
    private(set) var control: BrowserControlState?
    private(set) var takeState: TakeState = .none
    private(set) var banner: String?
    private(set) var isFullScreen = false
    private(set) var prefersLandscape = false
    private(set) var showingKeyboardBar = false
    private(set) var secretInputMode = false

    enum TakeState: Equatable {
        case none
        case pending
        case slow
        case staleNotice
    }

    private struct QueuedFrame {
        let viewer: String
        let seq: Int
        let data: Data
        let deviceW: Int?
        let deviceH: Int?
    }

    @ObservationIgnored private var streamTask: Task<Void, Never>?
    @ObservationIgnored private var silenceTask: Task<Void, Never>?
    @ObservationIgnored private var flushTask: Task<Void, Never>?
    @ObservationIgnored private var resizeTask: Task<Void, Never>?
    @ObservationIgnored private var decodeTask: Task<Void, Never>?
    @ObservationIgnored private var waitingDecode: QueuedFrame?
    @ObservationIgnored private var viewerID = ""
    @ObservationIgnored private var resumeViewerID = ""
    @ObservationIgnored private var inputBatch = 1
    @ObservationIgnored private var actionQueue = BrowserActionQueue()
    @ObservationIgnored private var connectionGeneration = 0
    @ObservationIgnored private var lastHeard = ContinuousClock.now
    @ObservationIgnored private var requestedPanelSize: CGSize?
    @ObservationIgnored private var sentPanelSize: CGSize?
    @ObservationIgnored private var resizeInFlight = false
    @ObservationIgnored private var ackInFlight = false
    @ObservationIgnored private var pendingAckSeq: Int?
    @ObservationIgnored private var stopped = false
    @ObservationIgnored private var takingTask: Task<Void, Never>?
    #if DEBUG || VERIFICATION
    @ObservationIgnored private var showcase: ShowcaseBrowser?
    #endif

    private static let reconnectDelaysMS = [1_000, 2_000, 4_000, 8_000, 15_000]

    init(peer: Peer, threadID: String?, workspace: Workspace) {
        self.botID = peer.id
        self.botName = peer.name
        self.botBusy = peer.active
        self.threadID = threadID?.nonempty
        self.server = workspace.server
        self.companion = workspace.companion
        #if DEBUG || VERIFICATION
        self.previewMode = workspace.preview
        #else
        self.previewMode = false
        #endif
    }

    init(botID: String, botName: String, botBusy: Bool = false, threadID: String? = nil, server: Server, companion: Bool = false, preview: Bool = false) {
        self.botID = botID
        self.botName = botName
        self.botBusy = botBusy
        self.threadID = threadID?.nonempty
        self.server = server
        self.companion = companion
        self.previewMode = preview
    }

    var pill: BrowserPillState {
        guard phase == .live, let control else { return .connecting }
        switch takeState {
        case .pending: return .taking
        case .slow: return .waiting
        case .none, .staleNotice: break
        }
        if control.controlling { return .yours }
        if control.owned { return .heldOnOtherView }
        if control.held { return .heldElsewhere }
        return botBusy ? .botActive : .watching
    }

    var isControlling: Bool {
        isFullScreen && phase == .live && control?.controlling == true
    }

    var activeDialog: BrowserDialog? {
        guard isControlling else { return nil }
        return control?.dialog
    }

    var activeTab: BrowserTab? {
        tabs.first(where: \.active) ?? tabs.first
    }

    var displayHost: String {
        BrowserAddress.hostLabel(currentURL) ?? activeTab?.title.nonempty ?? "空白页"
    }

    var editableAddress: String {
        BrowserAddress.displayAddress(currentURL)
    }

    func dismissBanner() {
        banner = nil
        if takeState == .staleNotice { takeState = .none }
    }

    func start() {
        guard streamTask == nil else { return }
        stopped = false
        connect()
    }

    func reconnect() {
        stopped = false
        banner = nil
        disconnectStream(keepResume: true)
        connect()
    }

    func suspend() {
        stopped = true
        showingKeyboardBar = false
        secretInputMode = false
        disconnectStream(keepResume: true)
    }

    func resume() {
        guard stopped || streamTask == nil else {
            if !viewerID.isEmpty && ContinuousClock.now - lastHeard > .seconds(25) {
                reconnect()
            }
            return
        }
        stopped = false
        connect()
    }

    func stop() {
        stopped = true
        showingKeyboardBar = false
        secretInputMode = false
        let shouldRelease = control?.controlling == true || control?.owned == true || takeState == .pending || takeState == .slow
        let releasingViewer = shouldRelease ? viewerID : ""
        disconnectStream(keepResume: false)
        if !releasingViewer.isEmpty && !previewMode {
            let server = self.server
            let path = actionPath
            let query = scopeQuery
            Task {
                let payload = try? BrowserActionPayload(fields: ["type": .string("release")]).body(viewerId: releasingViewer)
                if let payload {
                    let _: BrowserActionReply? = try? await server.sendJSON(path, query: query, body: payload, timeout: 10)
                }
            }
        }
    }

    func enterFullScreen(landscape: Bool = false, takeControlAfter: Bool = false) {
        isFullScreen = true
        if landscape { prefersLandscape = true }
        if phase == .asleep || (phase != .live && phase != .connecting && phase != .starting) {
            reconnect()
        }
        if takeControlAfter {
            takeControl()
        }
    }

    func exitFullScreen() {
        showingKeyboardBar = false
        secretInputMode = false
        prefersLandscape = false
        if control?.controlling == true || control?.owned == true || takeState == .pending || takeState == .slow {
            handBack()
        }
        isFullScreen = false
    }

    func setLandscape(_ enabled: Bool) {
        guard isFullScreen else {
            enterFullScreen(landscape: enabled, takeControlAfter: false)
            return
        }
        prefersLandscape = enabled
    }

    func toggleKeyboardBar(secret: Bool = false) {
        guard isFullScreen else { return }
        if showingKeyboardBar && secretInputMode == secret {
            showingKeyboardBar = false
            secretInputMode = false
            return
        }
        secretInputMode = secret
        showingKeyboardBar = true
        if !isControlling {
            takeControl()
        }
    }

    func closeKeyboardBar() {
        showingKeyboardBar = false
        secretInputMode = false
    }

    func updateViewportContainer(_ size: CGSize) {
        let w = Int(size.width.rounded())
        let h = Int(size.height.rounded())
        guard w >= 100, h >= 100 else { return }
        let target = CGSize(width: w, height: h)
        guard requestedPanelSize != target else { return }
        requestedPanelSize = target
        resizeTask?.cancel()
        resizeTask = Task { @MainActor [weak self] in
            try? await Task.sleep(for: .milliseconds(150))
            guard !Task.isCancelled, let self else { return }
            self.sendResizeIfNeeded()
        }
    }

    func takeControl() {
        guard isFullScreen else {
            enterFullScreen(landscape: prefersLandscape, takeControlAfter: true)
            return
        }
        guard phase == .live, control?.controlling != true else { return }
        if control?.held == true && control?.owned != true {
            banner = "其他人正在操作此浏览器。"
            return
        }
        #if DEBUG || VERIFICATION
        if let showcase {
            banner = nil
            takeState = .none
            showcase.take()
            applyShowcase(showcase)
            return
        }
        #endif
        guard takingTask == nil else { return }
        banner = nil
        takeState = .pending
        let slowNotice = Task { @MainActor [weak self] in
            try? await Task.sleep(for: .milliseconds(300))
            if !Task.isCancelled, self?.takeState == .pending {
                self?.takeState = .slow
            }
        }
        takingTask = Task { @MainActor [weak self] in
            guard let self else { return }
            defer {
                slowNotice.cancel()
                self.takingTask = nil
            }
            let currentViewer = self.viewerID
            guard !currentViewer.isEmpty else {
                self.takeState = .none
                return
            }
            do {
                let body = try BrowserActionPayload(fields: ["type": .string("take")]).body(viewerId: currentViewer)
                let reply = try await self.postAction(body: body, timeout: 25)
                guard currentViewer == self.viewerID else { return }
                self.control = BrowserControlState(held: true, owned: true, controlling: true, dialog: self.control?.dialog)
                let droppedStale = reply.waited == true && self.actionQueue.dropStaleAfterWait()
                self.takeState = droppedStale ? .staleNotice : .none
                self.flushQueue()
            } catch {
                guard !Task.isCancelled, currentViewer == self.viewerID else { return }
                self.takeState = .none
                self.actionQueue.clear()
                self.handleActionError(error, sentTo: currentViewer)
            }
        }
    }

    func handBack() {
        takingTask?.cancel()
        takingTask = nil
        takeState = .none
        showingKeyboardBar = false
        secretInputMode = false
        actionQueue.clear()
        #if DEBUG || VERIFICATION
        if let showcase {
            showcase.release()
            applyShowcase(showcase)
            return
        }
        #endif
        let currentViewer = viewerID
        guard !currentViewer.isEmpty else { return }
        if control != nil {
            control = BrowserControlState(held: false, owned: false, controlling: false, dialog: nil)
        }
        Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                let body = try BrowserActionPayload(fields: ["type": .string("release")]).body(viewerId: currentViewer)
                _ = try await self.postAction(body: body, timeout: 15)
            } catch {
                self.handleActionError(error, sentTo: currentViewer)
            }
        }
    }

    func restartBrowser() {
        banner = nil
        #if DEBUG || VERIFICATION
        if let showcase {
            showcase.restart()
            applyShowcase(showcase)
            return
        }
        #endif
        let currentViewer = viewerID
        guard !currentViewer.isEmpty else { reconnect(); return }
        Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                let body = try BrowserActionPayload(fields: ["type": .string("restart")]).body(viewerId: currentViewer)
                _ = try await self.postAction(body: body, timeout: 30)
                self.reconnect()
            } catch {
                self.handleActionError(error, sentTo: currentViewer)
            }
        }
    }

    func navigate(to rawInput: String) {
        guard isFullScreen else { return }
        guard let url = BrowserAddress.resolve(rawInput) else {
            if !rawInput.trimmed.isEmpty { banner = "请输入有效的网址或搜索词。" }
            return
        }
        banner = nil
        operate(BrowserActionPayload(fields: [
            "type": .string("navigate"),
            "url": .string(url)
        ]))
    }

    func goBack() {
        guard isFullScreen else { return }
        operate(BrowserActionPayload(fields: ["type": .string("back")]))
    }

    func goForward() {
        guard isFullScreen else { return }
        operate(BrowserActionPayload(fields: ["type": .string("forward")]))
    }

    func reload() {
        guard isFullScreen else { return }
        operate(BrowserActionPayload(fields: ["type": .string("reload")]))
    }

    func selectTab(_ id: String) {
        guard isFullScreen else { return }
        operate(BrowserActionPayload(fields: [
            "type": .string("tab-select"),
            "tabId": .string(id)
        ]))
    }

    func closeTab(_ id: String) {
        guard isFullScreen else { return }
        operate(BrowserActionPayload(fields: [
            "type": .string("tab-close"),
            "tabId": .string(id)
        ]))
    }

    func newTab(url: String? = nil) {
        guard isFullScreen else { return }
        var fields: [String: PhoneJSON] = ["type": .string("tab-new")]
        if let url = url?.nonempty, let resolved = BrowserAddress.resolve(url) {
            fields["url"] = .string(resolved)
        }
        operate(BrowserActionPayload(fields: fields))
    }

    func tapPage(at point: BrowserPagePoint, clickCount: Int = 1) {
        guard isControlling else { return }
        let x = min(8192, max(0, point.x))
        let y = min(8192, max(0, point.y))
        let clicks = max(1, min(3, clickCount))
        enqueueAction(BrowserActionPayload(fields: [
            "type": .string("input_mouse"),
            "eventType": .string("mouseMoved"),
            "x": .double(x),
            "y": .double(y),
            "button": .string("none"),
            "clickCount": .int(0),
            "modifiers": .int(0)
        ]))
        enqueueAction(BrowserActionPayload(fields: [
            "type": .string("input_mouse"),
            "eventType": .string("mousePressed"),
            "x": .double(x),
            "y": .double(y),
            "button": .string("left"),
            "clickCount": .int(clicks),
            "modifiers": .int(0)
        ]))
        enqueueAction(BrowserActionPayload(fields: [
            "type": .string("input_mouse"),
            "eventType": .string("mouseReleased"),
            "x": .double(x),
            "y": .double(y),
            "button": .string("left"),
            "clickCount": .int(clicks),
            "modifiers": .int(0)
        ]))
    }

    func scrollPage(at point: BrowserPagePoint, deltaX: Double, deltaY: Double) {
        guard isControlling else { return }
        guard abs(deltaX) >= 0.5 || abs(deltaY) >= 0.5 else { return }
        let x = min(8192, max(0, point.x))
        let y = min(8192, max(0, point.y))
        enqueueAction(BrowserActionPayload(fields: [
            "type": .string("input_mouse"),
            "eventType": .string("mouseWheel"),
            "x": .double(x),
            "y": .double(y),
            "button": .string("none"),
            "deltaX": .double(min(10_000, max(-10_000, deltaX))),
            "deltaY": .double(min(10_000, max(-10_000, deltaY))),
            "modifiers": .int(0)
        ]))
    }

    func sendText(_ value: String) {
        guard isControlling, !value.isEmpty else { return }
        var remaining = value[...]
        while !remaining.isEmpty {
            let chunk = String(remaining.prefix(4096))
            remaining = remaining.dropFirst(chunk.count)
            enqueueAction(BrowserActionPayload(fields: [
                "type": .string("input_keyboard"),
                "eventType": .string("char"),
                "text": .string(chunk)
            ]))
        }
    }

    func sendKey(_ key: BrowserKey) {
        guard isControlling else { return }
        var down: [String: PhoneJSON] = [
            "type": .string("input_keyboard"),
            "eventType": .string("keyDown"),
            "key": .string(key.key),
            "code": .string(key.code),
            "windowsVirtualKeyCode": .int(key.virtualKeyCode),
            "modifiers": .int(0)
        ]
        if key == .enter {
            down["text"] = .string("\r")
        }
        let up: [String: PhoneJSON] = [
            "type": .string("input_keyboard"),
            "eventType": .string("keyUp"),
            "key": .string(key.key),
            "code": .string(key.code),
            "windowsVirtualKeyCode": .int(key.virtualKeyCode),
            "modifiers": .int(0)
        ]
        enqueueAction(BrowserActionPayload(fields: down))
        enqueueAction(BrowserActionPayload(fields: up))
    }

    func answerDialog(accept: Bool, promptText: String? = nil) {
        guard isControlling else { return }
        #if DEBUG || VERIFICATION
        if let showcase {
            showcase.answerDialog()
            applyShowcase(showcase)
            return
        }
        #endif
        let currentViewer = viewerID
        guard !currentViewer.isEmpty else { return }
        var fields: [String: PhoneJSON] = [
            "type": .string("dialog"),
            "accept": .bool(accept)
        ]
        if let promptText {
            fields["promptText"] = .string(String(promptText.prefix(4096)))
        }
        Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                let body = try BrowserActionPayload(fields: fields).body(viewerId: currentViewer)
                _ = try await self.postAction(body: body, timeout: 20)
            } catch {
                self.handleActionError(error, sentTo: currentViewer)
            }
        }
    }

    private var livePath: String { "bots/\(botID)/browser/live" }
    private var actionPath: String { "bots/\(botID)/browser/action" }

    private var scopeQuery: [String: String] {
        if let threadID { return ["threadId": threadID] }
        return [:]
    }

    private func postAction(body: Data, timeout: TimeInterval = 120) async throws -> BrowserActionReply {
        try await server.sendJSON(actionPath, query: scopeQuery, body: body, timeout: timeout)
    }

    private func operate(_ payload: BrowserActionPayload) {
        guard isFullScreen else { return }
        #if DEBUG || VERIFICATION
        if showcase != nil {
            if control?.controlling != true { takeControl() }
            enqueueAction(payload)
            return
        }
        #endif
        if isControlling {
            enqueueAction(payload)
        } else {
            _ = actionQueue.enqueue(payload)
            takeControl()
        }
    }

    private func enqueueAction(_ payload: BrowserActionPayload) {
        if takeState == .staleNotice { takeState = .none }
        #if DEBUG || VERIFICATION
        if let showcase {
            showcase.handle(payload)
            applyShowcase(showcase)
            return
        }
        #endif
        if !actionQueue.enqueue(payload) {
            banner = "操作发送过快，请稍候再试。"
            return
        }
        flushQueue()
    }

    private func flushQueue() {
        guard flushTask == nil, !actionQueue.isEmpty, !viewerID.isEmpty, control?.controlling == true else { return }
        let generation = connectionGeneration
        let targetViewer = viewerID
        flushTask = Task { @MainActor [weak self] in
            guard let self else { return }
            defer {
                self.flushTask = nil
                if !self.actionQueue.isEmpty && self.viewerID == targetViewer && self.control?.controlling == true {
                    self.flushQueue()
                }
            }
            while !Task.isCancelled, self.connectionGeneration == generation,
                  self.viewerID == targetViewer,
                  let batch = self.actionQueue.dequeueBatch(maxBatch: self.inputBatch) {
                do {
                    let body = try batch.payload.body(viewerId: targetViewer)
                    let reply = try await self.postAction(body: body, timeout: 120)
                    if let notice = reply.notice?.nonempty {
                        self.banner = notice
                    }
                } catch {
                    guard self.connectionGeneration == generation else { return }
                    self.actionQueue.halt(failedBatch: batch.raw)
                    self.handleActionError(error, sentTo: targetViewer)
                }
            }
            if self.connectionGeneration == generation {
                self.actionQueue.resetHaltIfDrained()
            }
        }
    }

    private func sendResizeIfNeeded() {
        #if DEBUG || VERIFICATION
        if let showcase, let target = requestedPanelSize {
            sentPanelSize = target
            showcase.resize(target)
            applyShowcase(showcase)
            return
        }
        #endif
        guard !resizeInFlight, let wanted = requestedPanelSize, wanted != sentPanelSize, !viewerID.isEmpty else { return }
        resizeInFlight = true
        let targetViewer = viewerID
        Task { @MainActor [weak self] in
            guard let self else { return }
            defer {
                self.resizeInFlight = false
                if self.requestedPanelSize != wanted && self.viewerID == targetViewer {
                    self.sendResizeIfNeeded()
                }
            }
            guard let body = try? BrowserActionPayload(fields: [
                "type": .string("resize"),
                "width": .int(Int(wanted.width)),
                "height": .int(Int(wanted.height))
            ]).body(viewerId: targetViewer) else { return }
            if (try? await self.postAction(body: body, timeout: 20)) != nil, self.viewerID == targetViewer {
                self.sentPanelSize = wanted
            }
        }
    }

    private func handleActionError(_ error: Error, sentTo: String) {
        if case let ClientError.server(status, reason) = error {
            if status == 404, sentTo == viewerID, !sentTo.isEmpty {
                reconnect()
                return
            }
            if status == 403 && (companion || reason.lowercased().contains("browser control")) {
                phase = .unavailable(.companionPermissionOff)
                disconnectStream(keepResume: false)
                return
            }
            banner = reason.nonempty ?? error.localizedDescription
            return
        }
        if !(error is CancellationError) {
            banner = error.localizedDescription
        }
    }

    private func resetViewerState(keepResume: Bool) {
        takingTask?.cancel()
        takingTask = nil
        takeState = .none
        flushTask?.cancel()
        flushTask = nil
        decodeTask?.cancel()
        decodeTask = nil
        waitingDecode = nil
        if keepResume && !viewerID.isEmpty {
            resumeViewerID = viewerID
        } else if !keepResume {
            resumeViewerID = ""
        }
        viewerID = ""
        control = nil
        sentPanelSize = nil
        pendingAckSeq = nil
        actionQueue.clear()
    }

    private func disconnectStream(keepResume: Bool) {
        connectionGeneration += 1
        streamTask?.cancel()
        streamTask = nil
        silenceTask?.cancel()
        silenceTask = nil
        resizeTask?.cancel()
        resizeTask = nil
        resetViewerState(keepResume: keepResume)
    }

    private func connect() {
        guard !stopped else { return }
        #if DEBUG || VERIFICATION
        if previewMode {
            let demo = showcase ?? ShowcaseBrowser(botName: botName)
            showcase = demo
            if let size = requestedPanelSize { demo.resize(size) }
            applyShowcase(demo)
            return
        }
        #endif
        connectionGeneration += 1
        let generation = connectionGeneration
        phase = .connecting
        lastHeard = ContinuousClock.now

        silenceTask?.cancel()
        silenceTask = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                guard !Task.isCancelled, let self, self.connectionGeneration == generation else { return }
                if !self.viewerID.isEmpty && ContinuousClock.now - self.lastHeard > .seconds(25) {
                    self.reconnect()
                    return
                }
            }
        }

        streamTask = Task { @MainActor [weak self] in
            guard let self else { return }
            var attempt = 0
            while !Task.isCancelled && !self.stopped && self.connectionGeneration == generation {
                var query = self.scopeQuery
                if !self.resumeViewerID.isEmpty {
                    query["resume"] = self.resumeViewerID
                }
                let openingSize = self.requestedPanelSize
                if let size = openingSize {
                    query["width"] = String(Int(size.width))
                    query["height"] = String(Int(size.height))
                }
                var terminalStop = false
                do {
                    try await self.server.stream(self.livePath, query: query, timeout: 90) { [weak self] name, data in
                        guard let self, self.connectionGeneration == generation else { return }
                        self.lastHeard = ContinuousClock.now
                        if let event = BrowserLiveEvent.parse(name: name, data: data) {
                            if case let .error(retryable, asleep, message) = event {
                                if asleep {
                                    self.phase = .asleep
                                    terminalStop = true
                                } else if !retryable {
                                    self.phase = .unavailable(.disconnected(message ?? "浏览器连接已结束。"))
                                    terminalStop = true
                                } else if let message = message?.nonempty {
                                    self.banner = message
                                }
                                return
                            }
                            if case .heartbeat = event {
                                attempt = 0
                            }
                            self.apply(event, openingSize: openingSize, generation: generation)
                        }
                    }
                } catch is CancellationError {
                    return
                } catch let urlError as URLError where urlError.code == .cancelled {
                    return
                } catch {
                    guard self.connectionGeneration == generation, !self.stopped else { return }
                    if terminalStop { break }
                    let classified = BrowserUnavailable.classify(error, companion: self.companion)
                    switch classified {
                    case .disabledOnBot, .engineMissing, .companionPermissionOff, .tooManyViewers:
                        self.phase = .unavailable(classified)
                        terminalStop = true
                    case .disconnected:
                        break
                    }
                    if terminalStop { break }
                }

                guard self.connectionGeneration == generation, !self.stopped, !terminalStop else { break }
                self.resetViewerState(keepResume: true)

                guard attempt < Self.reconnectDelaysMS.count else {
                    self.phase = .unavailable(.disconnected("与浏览器的实时连接已中断，请点击重新连接。"))
                    break
                }
                self.phase = .connecting
                let delay = Self.reconnectDelaysMS[attempt]
                attempt += 1
                try? await Task.sleep(for: .milliseconds(delay))
            }
            if self.connectionGeneration == generation {
                self.streamTask = nil
                self.silenceTask?.cancel()
                self.silenceTask = nil
            }
        }
    }

    private func apply(_ event: BrowserLiveEvent, openingSize: CGSize?, generation: Int) {
        switch event {
        case .waiting:
            if viewerID.isEmpty { phase = .starting }
        case let .ready(id, batch):
            viewerID = id
            inputBatch = batch
            resumeViewerID = ""
            sentPanelSize = openingSize
            phase = .live
            banner = nil
            if requestedPanelSize != openingSize {
                sendResizeIfNeeded()
            }
        case .heartbeat:
            break
        case let .frame(seq, data, deviceW, deviceH):
            scheduleFrameDecode(seq: seq, data: data, deviceW: deviceW, deviceH: deviceH, generation: generation)
        case let .tabs(next):
            tabs = next
            if let active = next.first(where: \.active), !active.url.isEmpty {
                currentURL = active.url
            }
        case let .url(url):
            currentURL = url
        case let .status(w, h):
            if frame == nil {
                viewport = CGSize(width: w, height: h)
            }
        case let .control(next):
            let wasControlling = control?.controlling == true
            control = next
            if wasControlling && !next.controlling {
                showingKeyboardBar = false
                secretInputMode = false
            }
            if next.controlling && !isFullScreen {
                handBack()
            } else if next.controlling {
                flushQueue()
            }
        case .error:
            break
        }
    }

    private func enqueueAck(seq: Int, viewer: String) {
        guard !viewer.isEmpty, viewer == viewerID else { return }
        pendingAckSeq = max(pendingAckSeq ?? 0, seq)
        flushAckIfNeeded()
    }

    private func flushAckIfNeeded() {
        guard !ackInFlight, let seq = pendingAckSeq, !viewerID.isEmpty else { return }
        pendingAckSeq = nil
        ackInFlight = true
        let currentViewer = viewerID
        Task { @MainActor [weak self] in
            guard let self else { return }
            defer {
                self.ackInFlight = false
                if !self.viewerID.isEmpty {
                    self.flushAckIfNeeded()
                }
            }
            guard currentViewer == self.viewerID,
                  let body = try? BrowserActionPayload(fields: [
                      "type": .string("ack"),
                      "seq": .int(seq)
                  ]).body(viewerId: currentViewer) else { return }
            _ = try? await self.postAction(body: body, timeout: 15)
        }
    }

    private func scheduleFrameDecode(seq: Int, data: Data, deviceW: Int?, deviceH: Int?, generation: Int) {
        guard !viewerID.isEmpty else { return }
        let incoming = QueuedFrame(viewer: viewerID, seq: seq, data: data, deviceW: deviceW, deviceH: deviceH)
        if decodeTask != nil {
            waitingDecode = incoming
            return
        }
        decodeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            var next: QueuedFrame? = incoming
            while let item = next, !Task.isCancelled,
                  self.connectionGeneration == generation,
                  self.viewerID == item.viewer {
                next = nil
                let image = await Task.detached(priority: .userInitiated) {
                    guard let source = CGImageSourceCreateWithData(item.data as CFData, nil) else { return nil as CGImage? }
                    let options = [kCGImageSourceShouldCacheImmediately: true] as CFDictionary
                    return CGImageSourceCreateImageAtIndex(source, 0, options)
                }.value
                guard !Task.isCancelled,
                      self.connectionGeneration == generation,
                      self.viewerID == item.viewer else { break }
                if let image {
                    self.frame = image
                    if let dw = item.deviceW, let dh = item.deviceH, dw > 0, dh > 0 {
                        self.viewport = BrowserGeometry.frameViewport(
                            imageWidth: image.width,
                            imageHeight: image.height,
                            deviceWidth: dw,
                            deviceHeight: dh
                        )
                    }
                    if self.phase == .starting { self.phase = .live }
                }
                self.enqueueAck(seq: item.seq, viewer: item.viewer)
                if let waiting = self.waitingDecode {
                    self.waitingDecode = nil
                    next = waiting
                }
            }
            if self.connectionGeneration == generation {
                self.decodeTask = nil
            }
        }
    }

    #if DEBUG || VERIFICATION
    private func applyShowcase(_ demo: ShowcaseBrowser) {
        phase = .live
        tabs = demo.tabs
        currentURL = demo.currentURL
        viewport = demo.viewport
        control = BrowserControlState(held: demo.controlling, owned: demo.controlling, controlling: demo.controlling, dialog: demo.dialog)
        if let rendered = demo.renderFrame() {
            frame = rendered
        }
    }
    #endif
}

#if DEBUG || VERIFICATION
@MainActor
final class ShowcaseBrowser {
    struct TabState {
        let id: String
        var title: String
        var history: [String]
        var index: Int
        var typedText: String
        var clicks: Int
        var lastTap: CGPoint?
        var scrollY: Double

        var url: String { history[index] }
    }

    let botName: String
    var controlling = false
    var viewport = CGSize(width: 1280, height: 800)
    var dialog: BrowserDialog?
    private var nextID = 3
    private var items: [TabState] = [
        TabState(
            id: "t1",
            title: "携程安全中心 · secure.ctrip.com",
            history: ["https://secure.ctrip.com/"],
            index: 0,
            typedText: "",
            clicks: 0,
            lastTap: nil,
            scrollY: 0
        ),
        TabState(
            id: "t2",
            title: "走查清单 · example.org",
            history: ["https://example.org/review"],
            index: 0,
            typedText: "",
            clicks: 0,
            lastTap: nil,
            scrollY: 0
        )
    ]
    private var activeIndex = 0

    init(botName: String) {
        self.botName = botName
    }

    var tabs: [BrowserTab] {
        items.enumerated().map { index, tab in
            BrowserTab(tabId: tab.id, title: tab.title, url: tab.url, active: index == activeIndex)
        }
    }

    var currentURL: String {
        items[activeIndex].url
    }

    func take() { controlling = true }
    func release() { controlling = false; dialog = nil }
    func answerDialog() { dialog = nil }

    func restart() {
        controlling = false
        dialog = nil
        items = [items[0]]
        items[0].typedText = ""
        items[0].clicks = 0
        items[0].lastTap = nil
        items[0].scrollY = 0
        activeIndex = 0
    }

    func resize(_ panel: CGSize) {
        guard panel.width >= 100, panel.height >= 100 else { return }
        let width = max(1280.0, Double(panel.width).rounded())
        let height = min((Double(panel.height) * width / Double(panel.width)).rounded(), 2.0 * width)
        viewport = CGSize(width: width, height: max(360, height))
    }

    func handle(_ action: BrowserActionPayload) {
        switch action.type {
        case "navigate":
            guard let url = action.fields.string("url")?.nonempty else { return }
            var tab = items[activeIndex]
            if tab.index + 1 < tab.history.count {
                tab.history.removeSubrange((tab.index + 1)...)
            }
            tab.history.append(url)
            tab.index = tab.history.count - 1
            tab.title = BrowserAddress.hostLabel(url) ?? url
            tab.scrollY = 0
            items[activeIndex] = tab
        case "back":
            if items[activeIndex].index > 0 { items[activeIndex].index -= 1 }
        case "forward":
            if items[activeIndex].index + 1 < items[activeIndex].history.count { items[activeIndex].index += 1 }
        case "reload":
            items[activeIndex].lastTap = nil
        case "tab-select":
            if let id = action.fields.string("tabId"), let idx = items.firstIndex(where: { $0.id == id }) {
                activeIndex = idx
            }
        case "tab-close":
            guard items.count > 1, let id = action.fields.string("tabId"),
                  let idx = items.firstIndex(where: { $0.id == id }) else { return }
            items.remove(at: idx)
            activeIndex = min(activeIndex, items.count - 1)
        case "tab-new":
            let id = "t\(nextID)"
            nextID += 1
            let url = action.fields.string("url") ?? "about:blank"
            items.append(TabState(
                id: id,
                title: BrowserAddress.hostLabel(url) ?? "新标签页",
                history: [url],
                index: 0,
                typedText: "",
                clicks: 0,
                lastTap: nil,
                scrollY: 0
            ))
            activeIndex = items.count - 1
        case "input_mouse":
            let event = action.eventType
            if event == "mousePressed" {
                let x = action.fields.double("x") ?? 0
                let y = action.fields.double("y") ?? 0
                items[activeIndex].clicks += 1
                items[activeIndex].lastTap = CGPoint(x: x, y: y)
            } else if event == "mouseWheel" {
                let dy = action.fields.double("deltaY") ?? 0
                items[activeIndex].scrollY = max(0, min(1200, items[activeIndex].scrollY + dy))
            }
        case "input_keyboard":
            if action.eventType == "char", let text = action.fields.string("text") {
                items[activeIndex].typedText.append(text)
            } else if action.eventType == "keyDown" {
                switch action.fields.string("key") {
                case "Backspace":
                    if !items[activeIndex].typedText.isEmpty {
                        items[activeIndex].typedText.removeLast()
                    }
                case "Enter":
                    items[activeIndex].typedText.append("⏎")
                default:
                    break
                }
            }
        default:
            break
        }
    }

    func renderFrame() -> CGImage? {
        let w = max(640, Int(viewport.width.rounded()))
        let h = max(360, Int(viewport.height.rounded()))
        let space = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: nil,
            width: w,
            height: h,
            bitsPerComponent: 8,
            bytesPerRow: 0,
            space: space,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }

        let tab = items[activeIndex]
        ctx.setFillColor(red: 0.985, green: 0.986, blue: 0.990, alpha: 1)
        ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))

        let topBanner = CGRect(x: 0, y: h - 76, width: w, height: 76)
        ctx.setFillColor(red: 0.945, green: 0.950, blue: 0.960, alpha: 1)
        ctx.fill(topBanner)

        let cardY = max(36, h - 300 + Int(tab.scrollY * 0.15) % 90)
        let card = CGRect(x: 56, y: cardY, width: w - 112, height: 176)
        ctx.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
        ctx.fill(card)
        ctx.setStrokeColor(red: 0.85, green: 0.86, blue: 0.89, alpha: 1)
        ctx.setLineWidth(2)
        ctx.stroke(card)

        let accentR = controlling ? 0.07 : 0.12
        let accentG = controlling ? 0.48 : 0.44
        let accentB = controlling ? 0.27 : 0.83
        ctx.setFillColor(red: accentR, green: accentG, blue: accentB, alpha: 1)
        ctx.fill(CGRect(x: 84, y: cardY + 114, width: 180, height: 28))

        let inputBox = CGRect(x: 84, y: cardY + 34, width: max(220, w - 280), height: 52)
        ctx.setFillColor(red: 0.965, green: 0.968, blue: 0.975, alpha: 1)
        ctx.fill(inputBox)
        ctx.setStrokeColor(red: accentR, green: accentG, blue: accentB, alpha: controlling ? 0.85 : 0.35)
        ctx.stroke(inputBox)

        let typedCount = min(24, tab.typedText.count)
        if typedCount > 0 {
            ctx.setFillColor(red: 0.12, green: 0.13, blue: 0.16, alpha: 1)
            for i in 0..<typedCount {
                ctx.fill(CGRect(x: 102 + i * 16, y: cardY + 52, width: 11, height: 16))
            }
        }

        if let tap = tab.lastTap {
            let cx = CGFloat(tap.x)
            let cy = CGFloat(h) - CGFloat(tap.y)
            ctx.setStrokeColor(red: 0.07, green: 0.44, blue: 0.83, alpha: 0.9)
            ctx.setLineWidth(3)
            ctx.strokeEllipse(in: CGRect(x: cx - 18, y: cy - 18, width: 36, height: 36))
        }

        return ctx.makeImage()
    }
}
#endif
