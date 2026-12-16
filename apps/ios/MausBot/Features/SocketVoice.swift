#if os(iOS)
import Foundation

@MainActor final class SocketVoice: AgentVoice {
    private let gemini: Bool
    private let events: @MainActor (AgentEvent) -> Void
    private let session = Server.makeTransport(local: false)
    private let audio = VoiceAudio()
    private var socket: URLSessionWebSocketTask?
    private var receiver: Task<Void, Never>?
    private var writer: Task<Void, Never>?
    private var microphone: Task<Void, Never>?
    private var sendQueue: AsyncStream<String>.Continuation?
    private var interruptions = -1
    private var closed = false
    private var ready = false
    private var muted = false
    private var speaking = false
    private var held = [String]()
    private var quiet: Task<Void, Never>?
    private var limit: Task<Void, Never>?
    private var heard = ""
    private var said = ""
    private var afterAudio = [(String, Bool)]()
    private var resume: String?
    private var attempts = 0

    init(gemini: Bool, events: @escaping @MainActor (AgentEvent) -> Void) {
        self.gemini = gemini
        self.events = events
    }

    func start(_ info: LiveTransport.Session) async throws {
        let url = try info.socket(gemini ? "gemini" : "elevenlabs")
        guard !closed else { return }
        connect(url, info)
    }

    private func connect(_ url: URL, _ info: LiveTransport.Session) {
        let ws = session.webSocketTask(with: url)
        ws.maximumMessageSize = 2_097_152
        socket = ws
        ws.resume()
        let (stream, queue) = AsyncStream<String>.makeStream(bufferingPolicy: .bufferingOldest(48))
        sendQueue = queue
        writer = Task {
            do {
                for await packet in stream {
                    guard !Task.isCancelled else { return }
                    try await ws.send(.string(packet))
                }
            } catch { if !Task.isCancelled { ws.cancel() } }
        }
        if gemini {
            let options: [String: String] = resume.map { ["handle": $0] } ?? [:]
            send(["setup": ["model": info.model ?? "", "sessionResumption": options]])
        } else {
            send(["type": "conversation_initiation_client_data",
                  "conversation_config_override": ["agent": ["prompt": ["prompt": info.instructions ?? ""]]]])
        }
        receiver = Task { [weak self] in
            do {
                while !Task.isCancelled {
                    let value = try await ws.receive()
                    guard let self, !self.closed, self.socket === ws else { return }
                    let data: Data
                    switch value {
                    case .string(let text): data = Data(text.utf8)
                    case .data(let bytes): data = bytes
                    @unknown default: continue
                    }
                    try await self.packet(data)
                }
            } catch {
                guard let self, !self.closed, !Task.isCancelled else { return }
                if error is VoiceError { self.events(.failed(.audio)); return }
                if self.gemini && self.ready && self.resume != nil && self.attempts < 3 {
                    self.ready = false
                    self.attempts += 1
                    self.writer?.cancel()
                    self.sendQueue?.finish()
                    self.microphone?.cancel()
                    await self.audio.stop()
                    guard !self.closed else { return }
                    self.connect(url, info)
                } else {
                    self.events(ws.closeCode == .normalClosure && self.ready ? .ended : .failed(.network))
                }
            }
        }
    }

    private func activate(_ rate: Double) async throws {
        guard !ready, !closed else { return }
        let pcm: AsyncStream<Data>
        do { pcm = try await audio.start(rate: rate) } catch { throw VoiceError.audio }
        guard !closed else { await audio.stop(); return }
        ready = true
        events(.connected)
        microphone = Task { [weak self] in
            for await chunk in pcm {
                guard let self, !self.closed, !Task.isCancelled else { return }
                guard !self.muted, self.ready else { continue }
                let sample = chunk.base64EncodedString()
                if self.gemini {
                    self.send(["realtimeInput": ["audio": ["mimeType": "audio/pcm;rate=16000", "data": sample]]])
                } else { self.send(["user_audio_chunk": sample]) }
            }
        }
        flushUpdates()
    }

    func mute(_ muted: Bool) async throws {
        if gemini, muted, !self.muted { send(["realtimeInput": ["audioStreamEnd": true]]) }
        self.muted = muted
    }

    private func play(_ data: String) async throws {
        guard ready else { return }
        if !speaking { speaking = true; events(.speaking(true)) }
        try await audio.play(data) { [weak self] in Task { @MainActor in self?.idle() } }
    }

    private func idle() {
        guard !closed else { return }
        if speaking { speaking = false; events(.speaking(false)) }
        flushUpdates()
    }

    private func packet(_ data: Data) async throws {
        guard let packet = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
        if gemini { try await geminiPacket(packet) }
        else { try await elevenPacket(packet) }
    }

    private func geminiPacket(_ packet: [String: Any]) async throws {
        if packet["error"] != nil { events(.failed(.failed)); return }
        if packet["setupComplete"] != nil { try await activate(24_000); return }
        if let update = packet["sessionResumptionUpdate"] as? [String: Any] {
            resume = (update["resumable"] as? Bool) == true ? update["newHandle"] as? String : nil
        }
        if let content = packet["serverContent"] as? [String: Any] {
            if let text = (content["inputTranscription"] as? [String: Any])?["text"] as? String {
                heard = String((heard + text).suffix(4000))
                events(.heard(heard, final: false))
                if !held.isEmpty { afterQuiet() }
            }
            if let parts = (content["modelTurn"] as? [String: Any])?["parts"] as? [[String: Any]] {
                for part in parts {
                    guard let audio = part["inlineData"] as? [String: String],
                          audio["mimeType"]?.hasPrefix("audio/") == true, let sample = audio["data"] else { continue }
                    if held.isEmpty { finishHeard() }
                    try await play(sample)
                }
            }
            if let text = (content["outputTranscription"] as? [String: Any])?["text"] as? String {
                said = String((said + text).suffix(4000))
                events(.text(said))
            }
            if content["interrupted"] as? Bool == true {
                said = ""
                await audio.interrupt()
                idle()
            }
            if content["turnComplete"] as? Bool == true { said = ""; releaseTools() }
        }
        if let calls = (packet["toolCall"] as? [String: Any])?["functionCalls"] as? [[String: Any]] {
            for call in calls where call["name"] as? String == "delegate" {
                guard let id = call["id"] as? String, !held.contains(id) else { continue }
                held.append(id)
                if !heard.isEmpty { afterQuiet() }
                if limit == nil {
                    limit = Task {
                        do { try await Task.sleep(for: .seconds(2)) } catch { return }
                        releaseTools()
                    }
                }
            }
        }
        if let ids = (packet["toolCallCancellation"] as? [String: Any])?["ids"] as? [String] {
            held.removeAll { ids.contains($0) }
            for id in ids { events(.cancel(id)) }
        }
    }

    private func afterQuiet() {
        quiet?.cancel()
        quiet = Task {
            do { try await Task.sleep(for: .milliseconds(400)) } catch { return }
            releaseTools()
        }
    }

    private func finishHeard() {
        if !heard.isEmpty { events(.heard(heard, final: true)); heard = "" }
    }

    private func releaseTools() {
        quiet?.cancel()
        limit?.cancel()
        limit = nil
        finishHeard()
        for id in held { events(.delegate(id)) }
        held.removeAll()
    }

    private func elevenPacket(_ packet: [String: Any]) async throws {
        func field(_ name: String) -> [String: Any] { packet[name] as? [String: Any] ?? [:] }
        switch packet["type"] as? String {
        case "ping": send(["type": "pong", "event_id": field("ping_event")["event_id"] as? Int ?? 0])
        case "conversation_initiation_metadata":
            let format = field("conversation_initiation_metadata_event")["agent_output_audio_format"] as? String ?? "pcm_16000"
            guard format.hasPrefix("pcm_"), let rate = Double(format.dropFirst(4)) else { throw VoiceError.audio }
            try await activate(rate)
        case "audio":
            let chunk = field("audio_event")
            if let index = chunk["event_id"] as? Int, index <= interruptions { return }
            if let data = chunk["audio_base_64"] as? String { try await play(data) }
        case "user_transcript":
            if let text = field("user_transcription_event")["user_transcript"] as? String { events(.heard(text, final: true)) }
        case "agent_response":
            if let text = field("agent_response_event")["agent_response"] as? String { events(.text(text)) }
        case "agent_response_correction":
            if let text = field("agent_response_correction_event")["corrected_agent_response"] as? String { events(.text(text)) }
        case "interruption":
            interruptions = field("interruption_event")["event_id"] as? Int ?? interruptions
            await audio.interrupt()
            idle()
        case "client_tool_call":
            let tool = field("client_tool_call")
            if let id = tool["tool_call_id"] as? String {
                if tool["tool_name"] as? String == "delegate" { events(.delegate(id)) }
                else { send(["type": "client_tool_result", "tool_call_id": id, "result": "Unknown tool", "is_error": true]) }
            }
        case "error": events(.failed(.failed))
        default: break
        }
    }

    func respond(id: String?, content: String, audio: Bool) {
        if let id {
            if gemini {
                send(["toolResponse": ["functionResponses": [["id": id, "name": "delegate",
                      "response": ["result": content, "scheduling": "WHEN_IDLE"]]]]])
            } else { send(["type": "client_tool_result", "tool_call_id": id, "result": content, "is_error": false]) }
        } else {
            afterAudio.append((content, audio))
            flushUpdates()
        }
    }

    private func flushUpdates() {
        guard ready, !speaking, !closed else { return }
        for (text, answer) in afterAudio {
            if gemini {
                send(["clientContent": ["turns": [["role": "user", "parts": [["text": text]]]], "turnComplete": answer]])
            } else { send(["type": answer ? "user_message" : "contextual_update", "text": text]) }
        }
        afterAudio.removeAll()
    }

    private func send(_ payload: [String: Any]) {
        guard !closed, let data = try? JSONSerialization.data(withJSONObject: payload), let queue = sendQueue else { return }
        if case .dropped = queue.yield(String(decoding: data, as: UTF8.self)) { events(.failed(.network)) }
    }

    @discardableResult func stop() -> Task<Void, Never>? {
        guard !closed else { return nil }
        closed = true
        muted = true
        microphone?.cancel()
        quiet?.cancel()
        limit?.cancel()
        receiver?.cancel()
        sendQueue?.finish()
        writer?.cancel()
        socket?.cancel(with: .normalClosure, reason: nil)
        socket = nil
        session.invalidateAndCancel()
        return Task { [audio] in await audio.stop() }
    }
}
#endif
