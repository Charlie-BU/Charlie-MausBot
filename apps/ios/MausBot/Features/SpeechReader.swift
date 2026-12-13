import AVFoundation
import NaturalLanguage
import SwiftUI

@MainActor @Observable
final class SpeechReader: NSObject, AVSpeechSynthesizerDelegate {
    private(set) var message: String?
    private(set) var paused = false
    private(set) var excerpt = ""
    private(set) var issue: String?
    @ObservationIgnored private var synthesizer: AVSpeechSynthesizer?
    @ObservationIgnored private var utterance: AVSpeechUtterance?
    @ObservationIgnored private var segments = ArraySlice<String>()
    @ObservationIgnored private var preparation: Task<Void, Never>?

    static func utterance(for text: String) -> AVSpeechUtterance {
        let language: String
        switch NLLanguageRecognizer.dominantLanguage(for: text) {
        case .simplifiedChinese: language = "zh-CN"
        case .traditionalChinese: language = "zh-TW"
        case .english: language = "en-US"
        case let other: language = other?.rawValue ?? AVSpeechSynthesisVoice.currentLanguageCode()
        }
        let speech = AVSpeechUtterance(string: text)
        speech.voice = AVSpeechSynthesisVoice(language: language)
        speech.postUtteranceDelay = 0.12
        return speech
    }

    func read(_ text: String, message id: String) {
        stop()
        issue = nil
        message = id
        preparation = Task { [weak self] in
            let parts = await Task.detached(priority: .userInitiated) { text.speechSegments }.value
            guard let self, !Task.isCancelled, message == id else { return }
            guard !parts.isEmpty else {
                stop()
                issue = "这条消息没有可朗读的正文。"
                return
            }
            segments = parts[...]
            let device = AVSpeechSynthesizer()
            #if os(iOS)
            device.usesApplicationAudioSession = false
            #endif
            device.delegate = self
            synthesizer = device
            advance()
        }
    }

    private func advance() {
        guard let synthesizer, let next = segments.popFirst() else { stop(); return }
        let speech = Self.utterance(for: next)
        utterance = speech
        excerpt = next
        synthesizer.speak(speech)
    }

    func togglePause() {
        guard let synthesizer else { return }
        if paused {
            if synthesizer.continueSpeaking() { paused = false }
        } else if synthesizer.pauseSpeaking(at: .immediate) { paused = true }
    }

    func stop() {
        preparation?.cancel()
        preparation = nil
        synthesizer?.delegate = nil
        synthesizer?.stopSpeaking(at: .immediate)
        synthesizer = nil
        segments = []
        utterance = nil
        message = nil
        paused = false
        excerpt = ""
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        complete(ObjectIdentifier(utterance), cancelled: false)
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        complete(ObjectIdentifier(utterance), cancelled: true)
    }

    private nonisolated func complete(_ token: ObjectIdentifier, cancelled: Bool) {
        Task { @MainActor [weak self] in
            guard let self, let current = utterance, token == ObjectIdentifier(current) else { return }
            if cancelled { stop() } else { advance() }
        }
    }
}

struct ReadingStrip: View {
    let excerpt: String
    let paused: Bool
    let pause: () -> Void
    let stop: () -> Void

    var body: some View {
        HStack(spacing: 4) {
            if excerpt.isEmpty { ProgressView().frame(width: 44, height: 44) }
            else {
                IconButton(paused ? "play.fill" : "pause.fill", paused ? "继续朗读" : "暂停朗读", size: 14, action: pause)
                    .foregroundStyle(Palette.accentText).accessibilityIdentifier("pause-reading")
            }
            Text(verbatim: excerpt.isEmpty ? "准备朗读…" : excerpt).lineLimit(1)
                .font(.maus(13, .medium)).foregroundStyle(Palette.inkSecondary)
                .frame(maxWidth: .infinity, alignment: .leading)
            IconButton("xmark", "停止朗读", size: 13, action: stop).accessibilityIdentifier("stop-reading")
        }
        .frame(minHeight: 44).plate(16)
    }
}
