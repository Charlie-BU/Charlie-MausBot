#if os(iOS)
import Foundation

enum AgentEvent: Sendable {
    case connected, heard(String, final: Bool), text(String), speaking(Bool)
    case delegate(String), cancel(String), ended, failed(VoiceError)
}

@MainActor protocol AgentVoice: AnyObject {
    func start(_ session: LiveTransport.Session) async throws
    func respond(id: String?, content: String, audio: Bool)
    func mute(_ muted: Bool) async throws
    @discardableResult func stop() -> Task<Void, Never>?
}

@MainActor
final class RelayedVoice: VoiceMedia {
    private let server: Server
    private let events: @MainActor (MediaEvent) -> Void
    private var provider: AgentVoice?
    private var outbox = [RelayFields]()
    private var delivered = 0
    private var upload: Task<Void, Never>?
    private var poll: Task<Void, Never>?
    private var started = Date()
    private var speech: Int?
    private var heard: Int?
    private var closed = false
    private var token = ""
    private var sessionID = ""
    private var delegates: [String: (id: String, timeout: Task<Void, Never>)] = [:]

    init(server: Server, events: @escaping @MainActor (MediaEvent) -> Void) {
        self.server = server
        self.events = events
    }

    func join(_ transport: LiveTransport) async throws {
        guard let session = transport.session, let token = transport.relayToken,
              !token.isEmpty, !session.session_id.isEmpty, !closed else { throw VoiceError.failed }
        sessionID = session.session_id
        self.token = token
        let handler: @MainActor (AgentEvent) -> Void = { [weak self] in self?.handle($0) }
        let voice: AgentVoice
        switch transport.type {
        case "gemini", "elevenlabs": voice = SocketVoice(gemini: transport.type == "gemini", events: handler)
        #if canImport(LiveKit)
        case "fish": voice = FishVoice(events: handler)
        #endif
        default: throw VoiceError.unsupported
        }
        provider = voice
        started = .now
        try await voice.start(session)
        if closed { voice.stop() }
    }

    func mute(_ muted: Bool) async throws { try await provider?.mute(muted) }

    @discardableResult func stop() -> Task<Void, Never>? {
        guard !closed else { return nil }
        closed = true
        upload?.cancel()
        poll?.cancel()
        for pair in delegates.values { pair.timeout.cancel() }
        delegates.removeAll()
        outbox.removeAll()
        token = ""
        defer { provider = nil }
        return provider?.stop()
    }

    private var elapsed: Int { Int(max(0, min(86_400, -started.timeIntervalSinceNow)) * 1000) }

    private func handle(_ event: AgentEvent) {
        guard !closed else { return }
        switch event {
        case .connected:
            if poll == nil {
                enqueue(["type": "connected"])
                poll = Task { await pollCommands() }
            }
            events(.connected)
        case .heard(let text, let final):
            if heard == nil { heard = elapsed }
            events(.subtitle(text, mine: true, append: false))
            if final {
                let start = heard ?? elapsed
                heard = nil
                var value = String(text.trimmed.prefix(2000))
                if value.utf16.count > 2_000 { value = String(decoding: value.utf16.prefix(2_000), as: UTF16.self) }
                if !value.isEmpty { enqueue(["type": "heard", "text": value, "startMs": start, "endMs": max(start, elapsed)]) }
            }
        case .text(let text): events(.subtitle(text, mine: false, append: false))
        case .speaking(let talking):
            if talking, speech == nil { speech = elapsed }
            if !talking, let start = speech {
                speech = nil
                enqueue(["type": "spoke", "startMs": start, "endMs": max(start, elapsed)])
            }
            events(.speaking(talking))
        case .delegate(let id):
            let key = id.range(of: #"^[a-zA-Z0-9_.:-]{1,120}$"#, options: .regularExpression) != nil ? id : UUID().uuidString
            guard delegates[key] == nil else { return }
            let job = Task {
                do { try await Task.sleep(for: .seconds(8)) } catch { return }
                if let pending = delegates.removeValue(forKey: key), !closed {
                    provider?.respond(id: pending.id, content: "I am working on it; the result will follow as an update.", audio: true)
                }
            }
            delegates[key] = (id, job)
            enqueue(["type": "delegate", "id": key, "atMs": elapsed])
        case .cancel(let id):
            if let key = delegates.first(where: { $0.value.id == id })?.key {
                delegates.removeValue(forKey: key)?.timeout.cancel()
            }
        case .ended: events(.disconnected(nil))
        case .failed(let error): events(.disconnected(error.localizedDescription))
        }
    }

    private func enqueue(_ event: RelayFields) {
        guard !closed, outbox.count < 128 else { handle(.failed(.network)); return }
        outbox.append(event)
        guard upload == nil else { return }
        upload = Task {
            defer { upload = nil }
            var count = 0
            while !closed && !outbox.isEmpty {
                let batch = Array(outbox.prefix(20))
                do {
                    let answer = try await server.relay(session: sessionID, token: token, events: batch, from: delivered)
                    guard !closed else { return }
                    delivered += batch.count
                    outbox.removeFirst(batch.count)
                    apply(answer)
                    count = 0
                } catch {
                    count += 1
                    if count >= 5 { handle(.failed(.network)); return }
                    do { try await Task.sleep(for: .seconds(1)) } catch { return }
                }
            }
        }
    }

    private func pollCommands() async {
        var count = 0
        while !closed {
            do {
                let response = try await server.relay(session: sessionID, token: token, events: [], from: 0)
                guard !closed else { return }
                apply(response)
                count = 0
            } catch ClientError.server(404, _) {
                handle(.ended)
                return
            } catch {
                count += 1
                if count >= 5 { handle(.failed(.network)); return }
                do { try await Task.sleep(for: .seconds(count)) } catch { return }
            }
        }
    }

    private func apply(_ answer: VoiceRelay) {
        for command in answer.commands where !closed {
            if command.type == "close" { handle(.ended); return }
            guard command.type == "append", let text = command.content else { continue }
            if let key = command.delegationId, let waiting = delegates.removeValue(forKey: key) {
                waiting.timeout.cancel()
                provider?.respond(id: waiting.id, content: text, audio: true)
            } else {
                provider?.respond(id: nil, content: "[OpenMausBot] " + text, audio: command.kind != "thinking")
            }
        }
        if answer.closed { handle(.ended) }
    }
}
#endif
