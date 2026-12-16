#if os(iOS) && canImport(LiveKitWebRTC)
import Foundation
@preconcurrency import LiveKitWebRTC

@MainActor final class RTCVoice: VoiceMedia {
    private let peer: AudioPeer
    private var reader: Task<Void, Never>?

    init(events: @escaping @MainActor (MediaEvent) -> Void) {
        let stream = AsyncStream<MediaEvent>.makeStream(bufferingPolicy: .bufferingNewest(256))
        peer = AudioPeer(events: stream.continuation)
        reader = Task {
            for await event in stream.stream {
                guard !Task.isCancelled else { return }
                events(event)
            }
        }
    }

    func offer() async throws -> String? { try await peer.negotiate() }
    func join(_ transport: LiveTransport) async throws {
        guard let sdp = transport.sdp else { throw VoiceError.failed }
        try await peer.apply(sdp)
    }
    func mute(_ muted: Bool) async throws { await peer.mute(muted) }
    @discardableResult func stop() -> Task<Void, Never>? {
        reader?.cancel()
        reader = nil
        return Task { [peer] in await peer.shutdown() }
    }
}

actor AudioPeer {
    private static let factory: LKRTCPeerConnectionFactory = {
        LKRTCInitializeSSL()
        return LKRTCPeerConnectionFactory()
    }()
    private let bridge: Delegate
    private var connection: LKRTCPeerConnection?
    private var channel: LKRTCDataChannel?
    private var microphone: LKRTCAudioTrack?
    private var closed = false

    init(events: AsyncStream<MediaEvent>.Continuation) {
        bridge = Delegate(events: events)
    }

    func negotiate() async throws -> String {
        guard !closed, connection == nil else { throw CancellationError() }
        let config = LKRTCConfiguration()
        config.sdpSemantics = .unifiedPlan
        let options = LKRTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        guard let pc = Self.factory.peerConnection(with: config, constraints: options, delegate: bridge) else { throw VoiceError.audio }
        connection = pc
        let source = Self.factory.audioSource(with: options)
        let track = Self.factory.audioTrack(with: source, trackId: "voice")
        track.isEnabled = false
        microphone = track
        guard pc.add(track, streamIds: ["maus"]) != nil,
              let data = pc.dataChannel(forLabel: "oai-events", configuration: LKRTCDataChannelConfiguration()) else { throw VoiceError.audio }
        channel = data
        data.delegate = bridge
        let local = try await pc.offer(for: options)
        guard !closed else { throw CancellationError() }
        try await pc.setLocalDescription(local)
        return try await gathered(pc)
    }

    private func gathered(_ pc: LKRTCPeerConnection) async throws -> String {
        for _ in 0..<200 {
            guard !closed else { throw CancellationError() }
            if pc.iceGatheringState == .complete { break }
            try await Task.sleep(for: .milliseconds(50))
        }
        guard let sdp = pc.localDescription?.sdp, !closed else { throw VoiceError.network }
        return sdp
    }

    func apply(_ sdp: String) async throws {
        guard !closed, let connection else { throw CancellationError() }
        try await connection.setRemoteDescription(LKRTCSessionDescription(type: .answer, sdp: sdp))
        if !closed { microphone?.isEnabled = true }
    }

    func mute(_ value: Bool) { microphone?.isEnabled = !value }

    func shutdown() {
        guard !closed else { return }
        closed = true
        microphone?.isEnabled = false
        microphone = nil
        bridge.events.finish()
        if let channel, channel.readyState == .open {
            _ = channel.sendData(LKRTCDataBuffer(data: Data(#"{"type":"session.close"}"#.utf8), isBinary: false))
        }
        channel?.delegate = nil
        channel?.close()
        channel = nil
        connection?.delegate = nil
        connection?.close()
        connection = nil
    }

    private final class Delegate: NSObject, LKRTCPeerConnectionDelegate, LKRTCDataChannelDelegate, Sendable {
        let events: AsyncStream<MediaEvent>.Continuation
        init(events: AsyncStream<MediaEvent>.Continuation) { self.events = events }

        func peerConnection(_: LKRTCPeerConnection, didChange state: LKRTCPeerConnectionState) {
            if state == .failed { events.yield(.disconnected(VoiceError.network.errorDescription)) }
        }
        func peerConnection(_: LKRTCPeerConnection, didGenerate _: LKRTCIceCandidate) {}
        func peerConnectionShouldNegotiate(_: LKRTCPeerConnection) {}
        func peerConnection(_: LKRTCPeerConnection, didOpen _: LKRTCDataChannel) {}
        func peerConnection(_: LKRTCPeerConnection, didChange _: LKRTCIceConnectionState) {}
        func peerConnection(_: LKRTCPeerConnection, didRemove _: LKRTCMediaStream) {}
        func peerConnection(_: LKRTCPeerConnection, didChange _: LKRTCSignalingState) {}
        func peerConnection(_: LKRTCPeerConnection, didAdd _: LKRTCMediaStream) {}
        func peerConnection(_: LKRTCPeerConnection, didChange _: LKRTCIceGatheringState) {}
        func peerConnection(_: LKRTCPeerConnection, didRemove _: [LKRTCIceCandidate]) {}

        func dataChannelDidChangeState(_ dataChannel: LKRTCDataChannel) {
            switch dataChannel.readyState {
            case .open: events.yield(.connected)
            case .closed: events.yield(.disconnected(nil))
            default: break
            }
        }

        func dataChannel(_: LKRTCDataChannel, didReceiveMessageWith buffer: LKRTCDataBuffer) {
            guard buffer.data.count < 256_000, let packet = try? JSONSerialization.jsonObject(with: buffer.data) as? [String: Any],
                  let type = packet["type"] as? String else { return }
            if type == "session.closed" { events.yield(.disconnected(nil)); return }
            if type == "error" { events.yield(.disconnected(VoiceError.failed.errorDescription)); return }
            guard let delta = packet["delta"] as? String else { return }
            switch type {
            case "session.output_transcript.delta", "response.output_audio_transcript.delta":
                events.yield(.subtitle(delta, mine: false, append: true))
            case "session.input_transcript.delta", "conversation.item.input_audio_transcription.delta":
                events.yield(.subtitle(delta, mine: true, append: true))
            default: break
            }
        }
    }
}
#endif
