#if os(iOS) && canImport(LiveKit)
import Foundation
import LiveKit

@MainActor final class FishVoice: NSObject, AgentVoice, RoomDelegate {
    private let events: @MainActor (AgentEvent) -> Void
    private lazy var room = Room(delegate: self)
    private var closed = false
    private var connected = false
    private let options = DataPublishOptions(topic: "client-event", reliable: true)

    init(events: @escaping @MainActor (AgentEvent) -> Void) { self.events = events }

    func start(_ session: LiveTransport.Session) async throws {
        guard let key = session.token, !key.isEmpty, !closed else { throw VoiceError.failed }
        let url = try session.socket("fish")
        let local = room.localParticipant
        try await room.registerTextStreamHandler(for: "lk.transcription") { [weak self] reader, identity in
            let mine = identity == local.identity
            var value = ""
            for try await fragment in reader {
                value = String((value + fragment).suffix(4000))
                await self?.receive(value, mine: mine, final: false)
            }
            if !value.isEmpty, !mine || reader.info.attributes["lk.transcription_final"] == "true" {
                await self?.receive(value, mine: mine, final: true)
            }
        }
        guard !closed else { return }
        try await room.connect(url: url.absoluteString, token: key)
        guard !closed else { await room.disconnect(); return }
        _ = try await local.setMicrophone(enabled: true)
        guard !closed else { await room.disconnect(); return }
        let stamp = Int64(Double.nowMS)
        try? await local.set(attributes: ["fish.client.audio_ready": String(stamp)])
        guard !closed else { return }
        send(["type": "client.audio_ready", "at": stamp])
        connected = true
        events(.connected)
    }

    private func receive(_ text: String, mine: Bool, final: Bool) {
        guard !closed else { return }
        if mine { events(.heard(text, final: final)) }
        else { events(.text(text)); events(.speaking(!final)) }
    }

    nonisolated func room(_ room: Room, participant: RemoteParticipant?, didReceiveData data: Data,
                          forTopic topic: String, encryptionType: EncryptionType) {
        guard topic == "agent-event", data.count <= 128_000 else { return }
        Task { @MainActor [weak self] in self?.handle(data) }
    }

    nonisolated func room(_ room: Room, didDisconnectWithError error: LiveKitError?) {
        let failed = error != nil
        Task { @MainActor [weak self] in
            guard let self, !self.closed else { return }
            self.events(failed ? .failed(.network) : .ended)
        }
    }

    private func handle(_ data: Data) {
        guard !closed, let packet = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
        switch packet["type"] as? String {
        case "session.ended": events(.ended)
        case "client_tool.call":
            guard let id = packet["callId"] as? String else { return }
            if (packet["toolName"] as? String) == "delegate" { events(.delegate(id)) }
            else { send(["type": "client_tool.result", "callId": id, "isError": true, "result": "Tool is not registered"]) }
        case "error":
            if (packet["recovered"] as? Bool) != true { events(.failed(.failed)) }
        default: break
        }
    }

    func respond(id: String?, content: String, audio: Bool) {
        if let id { send(["type": "client_tool.result", "callId": id, "result": content]) }
        else { send(["type": "user.message", "text": content, "audio": audio]) }
    }

    private func send(_ packet: [String: Any]) {
        guard !closed, let data = try? JSONSerialization.data(withJSONObject: packet) else { return }
        Task {
            guard !closed else { return }
            do { try await room.localParticipant.publish(data: data, options: options) }
            catch { if !closed { events(.failed(.network)) } }
        }
    }

    func mute(_ muted: Bool) async throws { _ = try await room.localParticipant.setMicrophone(enabled: !muted) }

    @discardableResult func stop() -> Task<Void, Never>? {
        guard !closed else { return nil }
        closed = true
        return Task { [room, options, connected] in
            if connected {
                _ = try? await room.localParticipant.setMicrophone(enabled: false)
                try? await room.localParticipant.publish(data: Data(#"{"type":"user.hangup"}"#.utf8), options: options)
            }
            await room.disconnect()
        }
    }
}
#endif
