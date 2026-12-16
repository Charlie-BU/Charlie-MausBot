#if os(iOS)
@preconcurrency import AVFoundation
import CoreAudio

// AVAudioEngine serializes tap callbacks. Keep its converter and input entirely on the audio callback.
final class VoiceCapture: @unchecked Sendable {
    let output: AVAudioFormat
    private let converter: AVAudioConverter

    init(input: AVAudioFormat) throws {
        guard input.sampleRate >= 8_000, input.channelCount > 0,
              let output = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true),
              let converter = AVAudioConverter(from: input, to: output) else { throw VoiceError.audio }
        self.output = output
        self.converter = converter
    }

    func encode(_ buffer: AVAudioPCMBuffer) -> Data? {
        guard buffer.format.isEqual(converter.inputFormat), buffer.frameLength > 0 else { return nil }
        let frames = ceil(Double(buffer.frameLength) * output.sampleRate / buffer.format.sampleRate)
        guard frames < 96_000, let result = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: AVAudioFrameCount(frames) + 32) else { return nil }
        let chunk = VoiceChunk(buffer)
        var issue: NSError?
        let status = converter.convert(to: result, error: &issue) { count, next in chunk.take(count, next) }
        guard status != .error, result.frameLength > 0, let channels = result.int16ChannelData else { return nil }
        return Data(bytes: channels[0], count: Int(result.frameLength) * 2)
    }

    private final class VoiceChunk: @unchecked Sendable {
        private let input: AVAudioPCMBuffer
        private var offset: AVAudioFrameCount = 0
        init(_ value: AVAudioPCMBuffer) { input = value }

        func take(_ count: AVAudioPacketCount, _ next: UnsafeMutablePointer<AVAudioConverterInputStatus>) -> AVAudioBuffer? {
            let frames = min(count, input.frameLength - offset)
            guard frames > 0 else { next.pointee = .noDataNow; return nil }
            defer { offset += frames }
            next.pointee = .haveData
            if frames == input.frameLength { return input }
            guard let part = AVAudioPCMBuffer(pcmFormat: input.format, frameCapacity: frames) else {
                next.pointee = .noDataNow
                return nil
            }
            part.frameLength = frames
            let bytes = Int(input.format.streamDescription.pointee.mBytesPerFrame)
            let channels = UnsafeMutableAudioBufferListPointer(input.mutableAudioBufferList)
            let output = UnsafeMutableAudioBufferListPointer(part.mutableAudioBufferList)
            for (source, dest) in zip(channels, output) {
                guard let raw = source.mData, let target = dest.mData else { next.pointee = .noDataNow; return nil }
                target.copyMemory(from: raw.advanced(by: Int(offset) * bytes), byteCount: Int(frames) * bytes)
            }
            return part
        }
    }
}

actor VoiceAudio {
    private var engine: AVAudioEngine?
    private var speaker: AVAudioPlayerNode?
    private var rate: Double = 0
    private var mic: AsyncStream<Data>.Continuation?
    private var buffered: Double = 0
    private var generation = 0

    func start(rate: Double) throws -> AsyncStream<Data> {
        stop()
        let audio = AVAudioSession.sharedInstance()
        guard audio.isInputAvailable, audio.sampleRate > 0,
              (8_000...48_000).contains(rate),
              let playback = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1) else { throw VoiceError.audio }
        let engine = AVAudioEngine()
        let input = engine.inputNode
        try input.setVoiceProcessingEnabled(true)
        let format = input.outputFormat(forBus: 0)
        guard input.inputFormat(forBus: 0).sampleRate > 0, input.inputFormat(forBus: 0).channelCount > 0,
              engine.outputNode.outputFormat(forBus: 0).sampleRate > 0 else { throw VoiceError.audio }
        let converter = try VoiceCapture(input: format)
        let player = AVAudioPlayerNode()
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: playback)
        let stream = AsyncStream<Data>.makeStream(bufferingPolicy: .bufferingNewest(6))
        input.installTap(onBus: 0, bufferSize: 1024, format: nil) { @Sendable buffer, _ in
            if let raw = converter.encode(buffer) { stream.continuation.yield(raw) }
        }
        self.engine = engine
        self.mic = stream.continuation
        self.rate = rate
        speaker = player
        do {
            engine.prepare()
            try engine.start()
            guard engine.isRunning else { throw VoiceError.audio }
            player.play()
            return stream.stream
        } catch { stop(); throw VoiceError.audio }
    }

    static func decoded(_ data: Data, rate: Double) -> AVAudioPCMBuffer? {
        guard !data.isEmpty, data.count <= 1_048_576, data.count.isMultiple(of: 2), (8_000...48_000).contains(rate),
              let format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1),
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(data.count / 2)),
              let floats = buffer.floatChannelData?[0] else { return nil }
        buffer.frameLength = buffer.frameCapacity
        data.withUnsafeBytes { raw in
            for index in 0..<Int(buffer.frameLength) {
                let sample = raw.loadUnaligned(fromByteOffset: index * 2, as: Int16.self)
                floats[index] = Float(Int16(littleEndian: sample)) / 32_768
            }
        }
        return buffer
    }

    func play(_ base64: String, idle: @escaping @Sendable () -> Void) throws {
        guard let player = speaker, engine?.isRunning == true, buffered < 40 else { throw VoiceError.audio }
        guard base64.utf8.count <= 1_450_000, let bytes = Data(base64Encoded: base64),
              let result = Self.decoded(bytes, rate: rate) else { return }
        let length = Double(result.frameLength) / rate
        let stamp = generation
        buffered += length
        player.scheduleBuffer(result, completionCallbackType: .dataPlayedBack) { @Sendable [weak self] _ in
            Task { await self?.completed(length, during: stamp, idle: idle) }
        }
        if !player.isPlaying { player.play() }
    }

    private func completed(_ duration: Double, during stamp: Int, idle: @Sendable () -> Void) {
        guard stamp == generation else { return }
        buffered = max(0, buffered - duration)
        if buffered < 0.0001 { idle() }
    }

    func interrupt() {
        generation += 1
        buffered = 0
        speaker?.stop()
    }

    func stop() {
        interrupt()
        mic?.finish()
        mic = nil
        engine?.inputNode.removeTap(onBus: 0)
        engine?.stop()
        engine = nil
        speaker = nil
    }
}
#endif
