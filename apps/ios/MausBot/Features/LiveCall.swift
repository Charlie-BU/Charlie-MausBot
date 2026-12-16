#if os(iOS)
import AVFoundation
import SwiftUI

enum MediaEvent: Sendable {
    case connected, speaking(Bool), subtitle(String, mine: Bool, append: Bool)
    case disconnected(String?)
}

@MainActor protocol VoiceMedia: AnyObject {
    func offer() async throws -> String?
    func join(_ transport: LiveTransport) async throws
    func mute(_ muted: Bool) async throws
    @discardableResult func stop() -> Task<Void, Never>?
}

extension VoiceMedia {
    func offer() async throws -> String? { nil }
}

enum VoiceError: LocalizedError {
    case permission, occupied, notReady, unsupported, audio, failed, network, interrupted, stale
    var errorDescription: String? {
        switch self {
        case .permission: "麦克风已关闭。请在系统设置中允许访问麦克风。"
        case .occupied: "另一台设备正在通话，请在原设备上挂断后再试。"
        case .notReady: "请先在电脑端的实时通话设置中配置语音服务。"
        case .unsupported: "当前语音通道不可用，请检查应用与服务端版本。"
        case .audio: "音频设备不可用，请检查麦克风或重新连接耳机。"
        case .failed: "语音服务未能接通，请检查服务配置后重试。"
        case .network: "音频连接中断，请检查网络。"
        case .interrupted: "其他应用打断了通话，麦克风已关闭。"
        case .stale: "会话已更改，本次通话已结束。"
        }
    }
}

private actor CallAudioSession {
    static let shared = CallAudioSession()
    private let session = AVAudioSession.sharedInstance()
    private var owner: UUID?

    func activate(_ ticket: UUID) throws {
        do {
            try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP])
            try session.setActive(true)
            owner = ticket
        } catch { throw VoiceError.audio }
    }

    func speaker(_ value: Bool, ticket: UUID) throws {
        guard owner == ticket else { throw VoiceError.stale }
        try session.overrideOutputAudioPort(value ? .speaker : .none)
    }

    func release(_ ticket: UUID) {
        guard owner == ticket else { return }
        owner = nil
        try? session.overrideOutputAudioPort(.none)
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
    }
}

@MainActor @Observable
final class LiveCall {
    enum Phase: Equatable { case checking, permission, connecting, live, ended, failed }
    private(set) var phase = Phase.checking
    private(set) var muted = false
    private(set) var changing = false
    private(set) var speaker = false
    private(set) var speaking = false
    private(set) var began = Date()
    private(set) var subtitle = ""
    private(set) var mine = false
    private(set) var issue: String?
    private(set) var needsSettings = false
    private(set) var routeIssue: String?
    var finished: Bool { phase == .ended || phase == .failed }
    var label: String {
        switch phase {
        case .checking: "正在检查通话服务"
        case .permission: "等待麦克风权限"
        case .connecting: "正在接通"
        case .live: speaking ? "正在回答" : muted ? "麦克风已静音" : "正在聆听"
        case .ended: "通话已结束"
        case .failed: "通话未能继续"
        }
    }

    @ObservationIgnored private weak var model: Workspace?
    @ObservationIgnored private var callID: String?
    @ObservationIgnored private var media: VoiceMedia?
    @ObservationIgnored private var timeout: Task<Void, Never>?
    @ObservationIgnored private var finishingSpeech: Task<Void, Never>?
    @ObservationIgnored private var active: UUID?
    @ObservationIgnored private var audioActive = false
    @ObservationIgnored private var preview = false
    private let audio = CallAudioSession.shared

    func start(_ workspace: Workspace, peer: Peer, thread: String) {
        guard active == nil, !finished else { return }
        let ticket = UUID()
        active = ticket
        model = workspace
        #if DEBUG || VERIFICATION
        if workspace.preview {
            preview = true
            if CommandLine.arguments.contains("--ui-call-unavailable") { fail(.notReady); return }
            if CommandLine.arguments.contains("--ui-call-denied") { fail(.permission); return }
            phase = .connecting
            Task {
                try? await Task.sleep(for: .milliseconds(450))
                guard active == ticket else { return }
                event(.connected)
                event(.subtitle("你好，我们从哪里开始？", mine: false, append: false))
            }
            return
        }
        #endif
        Task {
            do {
                guard workspace.online, !peer.isGroup, workspace.thread == thread else { throw VoiceError.stale }
                async let config: ClientConfig = workspace.server.get("config")
                let line: LiveLine = try await workspace.server.get("live/call")
                guard line.call?.active != true else { throw VoiceError.occupied }
                guard let settings = try await config.live, settings.configured else { throw VoiceError.notReady }
                guard active == ticket else { return }
                phase = .permission
                let allowed = await AVAudioApplication.requestRecordPermission()
                guard active == ticket else { return }
                guard allowed else { throw VoiceError.permission }
                guard workspace.online, workspace.thread == thread else { throw VoiceError.stale }
                phase = .connecting
                armTimeout(ticket)
                let pipe = try makeMedia(settings, server: workspace.server, ticket: ticket)
                media = pipe
                let offer = try await pipe.offer()
                guard active == ticket else { return }
                let previous = workspace.liveLine?.revision
                let result = try await workspace.server.startLive(bot: peer.id, thread: thread, sdp: offer)
                guard active == ticket else {
                    try? await workspace.server.endLive(result.call.callId)
                    return
                }
                callID = result.call.callId
                guard result.call.status != "ended", result.call.threadId == thread, result.call.botId == peer.id,
                      result.transport.type == (settings.peerConnection ? "webrtc" : settings.name) else { throw VoiceError.stale }
                if previous != workspace.liveLine?.revision, workspace.liveLine?.call?.callId == callID { update(workspace.liveLine) }
                guard active == ticket else { return }
                try await audio.activate(ticket)
                guard active == ticket else { await audio.release(ticket); return }
                audioActive = true
                try await pipe.join(result.transport)
                if active != ticket { pipe.stop() }
            } catch {
                guard active == ticket else { return }
                if let reason = error as? VoiceError { fail(reason) }
                else if case ClientError.server(401, _) = error { finish(.stale); workspace.report(error) }
                else if case ClientError.server(402, _) = error { finish(message: "当前服务未开通实时通话，请在电脑端检查订阅。") }
                else if case ClientError.server(403, _) = error { finish(message: "此设备没有实时通话权限。请使用管理员配对。") }
                else if case ClientError.server(409, _) = error { fail(.occupied) }
                else if error is URLError { fail(.network) }
                else { fail(.failed) }
            }
        }
    }

    private func makeMedia(_ settings: LiveSettings, server: Server, ticket: UUID) throws -> VoiceMedia {
        let send: @MainActor (MediaEvent) -> Void = { [weak self] item in
            guard self?.active == ticket else { return }
            self?.event(item)
        }
        if settings.peerConnection {
            #if canImport(LiveKitWebRTC)
            return RTCVoice(events: send)
            #else
            throw VoiceError.unsupported
            #endif
        }
        return RelayedVoice(server: server, events: send)
    }

    private func armTimeout(_ ticket: UUID) {
        timeout?.cancel()
        timeout = Task {
            do { try await Task.sleep(for: .seconds(20)) } catch { return }
            if active == ticket && phase != .live { fail(.network) }
        }
    }

    private func event(_ item: MediaEvent) {
        guard active != nil else { return }
        switch item {
        case .connected:
            if phase != .live { began = Date() }
            phase = .live
            timeout?.cancel()
            routeChanged()
        case .speaking(let value):
            finishingSpeech?.cancel()
            speaking = value
        case let .subtitle(text, own, append):
            subtitle = String(((append && mine == own ? subtitle : "") + text).suffix(160))
            mine = own
            speaking = !own
            finishingSpeech?.cancel()
            if !own {
                finishingSpeech = Task {
                    do { try await Task.sleep(for: .seconds(1.4)) } catch { return }
                    speaking = false
                }
            }
        case .disconnected(let reason): finish(message: reason)
        }
    }

    func update(_ snapshot: LiveLine?) {
        guard let callID, let snapshot else { return }
        guard let call = snapshot.call, call.callId == callID else { finish(end: false); return }
        if !call.active {
            let lost = ["error", "sideband-lost", "connection-lost"].contains(call.endReason ?? "")
            finish(message: lost ? VoiceError.network.errorDescription : nil, end: false)
        }
    }

    func toggleMute() {
        guard phase == .live, !changing else { return }
        changing = true
        let value = !muted
        Task {
            defer { changing = false }
            do {
                try await media?.mute(value)
                if phase == .live { muted = value }
            } catch { fail(.audio) }
        }
    }

    func toggleSpeaker() {
        guard phase == .live, let ticket = active else { return }
        if preview { speaker.toggle(); return }
        let value = !speaker
        Task {
            guard ticket == active else { return }
            do {
                try await audio.speaker(value, ticket: ticket)
                routeChanged()
            } catch {
                if active == ticket { routeIssue = "无法切换音频输出，请检查已连接的耳机。" }
            }
        }
    }

    func routeChanged() {
        guard !preview, audioActive else { return }
        routeIssue = nil
        speaker = AVAudioSession.sharedInstance().currentRoute.outputs.contains { $0.portType == .builtInSpeaker }
    }

    func fail(_ error: VoiceError) {
        guard active != nil else { return }
        needsSettings = error == .permission
        finish(message: error.errorDescription)
    }

    private func finish(_ error: VoiceError) { finish(message: error.errorDescription) }

    func finish(message: String? = nil, end: Bool = true) {
        guard let ticket = active else { return }
        active = nil
        timeout?.cancel()
        finishingSpeech?.cancel()
        let draining = media?.stop()
        media = nil
        speaking = false
        if audioActive {
            audioActive = false
            Task { [audio] in
                await draining?.value
                await audio.release(ticket)
            }
        }
        issue = message
        phase = message == nil ? .ended : .failed
        guard let id = callID, let model else { return }
        callID = nil
        let server = model.server
        let thread = model.thread
        Task {
            if end {
                do { try await server.endLive(id) }
                catch {
                    try? await Task.sleep(for: .milliseconds(700))
                    do { try await server.endLive(id) }
                    catch { if !model.closed { model.notice = "本机已挂断，服务端尚未确认结束。" } }
                }
            }
            if model.thread == thread, model.online, !model.browsing, model.atBottom { model.reload() }
        }
    }
}
#endif
