#if os(macOS)
import AVFoundation

@main @MainActor
private final class VoiceCheck: NSObject, AVSpeechSynthesizerDelegate {
    var done = false
    var frames = 0
    var voiced = false

    static func main() async throws {
        let device = AVSpeechSynthesizer()
        let samples = ["周五下午两点，产品走查。", "Can we meet on Friday?"]
        for text in samples {
            let state = VoiceCheck()
            let speech = SpeechReader.utterance(for: text)
            device.delegate = state
            device.write(speech, toBufferCallback: state.callback())
            for _ in 0..<250 {
                if state.done { break }
                try await Task.sleep(for: .milliseconds(60))
            }
            let lang = speech.voice?.language ?? "default"
            guard state.voiced && state.done && state.frames > 1_000 else {
                print("No complete speech buffer for", lang, state.frames, "voiced", state.voiced, "finished", state.done)
                exit(1)
            }
            print("✓", lang, state.frames, "frames of speech generated in memory")
        }
        let reader = SpeechReader()
        reader.read(samples[0], message: "cancel")
        reader.stop()
        try await Task.sleep(for: .milliseconds(200))
        guard reader.message == nil, reader.excerpt.isEmpty else { exit(1) }
        print("✓ Cancelling before synthesis leaves no active read")
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor in done = true }
    }

    nonisolated func callback() -> AVSpeechSynthesizer.BufferCallback {
        { [self] buffer in
            guard let pcm = buffer as? AVAudioPCMBuffer else { return }
            let count = Int(pcm.frameLength)
            let audible = pcm.floatChannelData.map { channel in
                UnsafeBufferPointer(start: channel[0], count: count).contains { abs($0) > 0.001 }
            } ?? pcm.int16ChannelData.map { channel in
                UnsafeBufferPointer(start: channel[0], count: count).contains { $0 > 32 || $0 < -32 }
            } ?? false
            Task { @MainActor in
                frames += count
                if audible { voiced = true }
            }
        }
    }
}
#endif
