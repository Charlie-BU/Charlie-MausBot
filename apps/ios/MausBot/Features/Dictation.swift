import SwiftUI
import AVFoundation
import Speech

@Observable @MainActor
final class Dictation {
    enum Phase { case idle, preparing, recording, finishing }
    private(set) var phase = Phase.idle
    private(set) var transcript = ""
    private(set) var problem: String?
    @ObservationIgnored private var engine: AVAudioEngine?
    @ObservationIgnored private var audio: SFSpeechAudioBufferRecognitionRequest?
    @ObservationIgnored private var speech: SFSpeechRecognizer?
    @ObservationIgnored private var job: SFSpeechRecognitionTask?
    @ObservationIgnored private var limit: Task<Void, Never>?
    @ObservationIgnored private var generation = UUID()
    @ObservationIgnored private var deliver: ((String) -> Void)?

    func start(receive: @escaping (String) -> Void) {
        #if os(macOS) && INTERACTIVE_PREVIEW
        problem = "听写需在 iPhone 上体验。"
        return
        #else
        guard phase == .idle else { return }
        let id = UUID()
        generation = id
        problem = nil
        phase = .preparing
        deliver = receive
        Task { [weak self] in
            guard let self else { return }
            let locale = Locale(identifier: "zh-CN")
            guard let recognizer = SFSpeechRecognizer(locale: locale), recognizer.supportsOnDeviceRecognition else {
                stop(problem: "此设备没有可用的离线普通话识别。你仍可使用键盘听写。")
                return
            }
            let status = await withCheckedContinuation { continuation in
                SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
            }
            guard generation == id else { return }
            guard status == .authorized else { stop(problem: "请在系统设置中允许语音识别。"); return }
            let allowed = await AVAudioApplication.requestRecordPermission()
            guard generation == id else { return }
            guard allowed else { stop(problem: "请在系统设置中允许使用麦克风。"); return }
            do { try record(recognizer, id: id) }
            catch { stop(problem: "麦克风不可用，请检查音频设备。") }
        }
        #endif
    }

    private func record(_ recognizer: SFSpeechRecognizer, id: UUID) throws {
        #if os(iOS)
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .measurement)
        try session.setActive(true)
        #endif
        let engine = AVAudioEngine()
        let node = engine.inputNode
        let format = node.outputFormat(forBus: 0)
        guard format.channelCount > 0 && format.sampleRate > 0 else { throw ClientError.invalidFile }
        let stream = SFSpeechAudioBufferRecognitionRequest()
        stream.requiresOnDeviceRecognition = true
        stream.shouldReportPartialResults = true
        stream.addsPunctuation = true
        node.installTap(onBus: 0, bufferSize: 1024, format: format, block: Self.forward(stream))
        self.engine = engine
        speech = recognizer
        audio = stream
        job = recognizer.recognitionTask(with: stream) { [weak self] result, error in
            let text = result?.bestTranscription.formattedString
            let final = result?.isFinal == true
            let failed = error != nil
            Task { @MainActor in
                guard let self, self.generation == id else { return }
                if let text { self.transcript = text }
                if final || failed { self.complete() }
            }
        }
        engine.prepare()
        try engine.start()
        phase = .recording
        limit = Task { [weak self] in
            try? await Task.sleep(for: .seconds(55))
            if !Task.isCancelled && self?.generation == id { self?.finish() }
        }
    }

    private nonisolated static func forward(_ request: SFSpeechAudioBufferRecognitionRequest) -> AVAudioNodeTapBlock {
        { buffer, _ in request.append(buffer) }
    }

    func finish() {
        guard phase == .recording else { return }
        phase = .finishing
        endAudio()
        limit?.cancel()
        limit = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            self?.complete()
        }
    }

    private func endAudio() {
        if let engine {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
            self.engine = nil
        }
        audio?.endAudio()
        audio = nil
    }

    private func complete() {
        let text = transcript.trimmed
        let receive = deliver
        stop(problem: text.isEmpty ? "没有识别到语音，请重试。" : nil)
        if !text.isEmpty { receive?(text) }
    }

    func stop(problem: String? = nil) {
        guard phase != .idle else { return }
        generation = UUID()
        limit?.cancel()
        endAudio()
        job?.cancel()
        job = nil
        speech = nil
        deliver = nil
        transcript = ""
        self.problem = problem
        phase = .idle
        #if os(iOS)
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        #endif
    }
}
