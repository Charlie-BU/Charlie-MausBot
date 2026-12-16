#if os(iOS)
import AVFoundation
import Combine
import SwiftUI

struct LiveCallView: View {
    let peer: Peer
    let thread: String
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scene
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var call = LiveCall()

    private var expression: Expression {
        switch call.phase {
        case .live: call.speaking ? .speaking : call.muted ? .idle : .waiting
        case .failed: .error
        case .ended: .happy
        default: .thinking
        }
    }

    var body: some View {
        GeometryReader { geo in
            let short = geo.size.height < 540
            ZStack {
                Palette.app.ignoresSafeArea()
                RadialGradient(colors: [peer.glyph.color.opacity(call.speaking ? 0.18 : 0.10), .clear],
                               center: UnitPoint(x: 0.5, y: 0.37), startRadius: 10, endRadius: geo.size.height * 0.55)
                    .ignoresSafeArea().animation(reduced ? nil : .easeInOut(duration: 0.55), value: call.speaking)
                VStack(spacing: short ? 6 : 16) {
                    if !short {
                        Label("实时通话", systemImage: "waveform").font(.subheadline.weight(.medium))
                            .foregroundStyle(Palette.inkSecondary).padding(.top, 14)
                        Spacer()
                    }
                    Avatar(glyph: peer.glyph, size: short ? 68 : min(158, geo.size.width * 0.38),
                           state: expression, seed: peer.id).padding(.vertical, short ? 0 : 12)
                    Text(peer.name).font(short ? .headline : .largeTitle.weight(.semibold)).lineLimit(1)
                    HStack(spacing: 8) {
                        if call.phase == .live {
                            Image(systemName: call.muted ? "mic.slash.fill" : "waveform")
                                .foregroundStyle(peer.glyph.color)
                                .symbolEffect(.variableColor.iterative, isActive: call.speaking && !reduced)
                        } else if !call.finished { ProgressView().controlSize(.small) }
                        Text(call.label).id(call.label).transition(.opacity).accessibilityIdentifier("call-phase")
                        if call.phase == .live {
                            TimelineView(.periodic(from: call.began, by: 1)) { tick in
                                Text(WorkTime.clock(Int(max(0, tick.date.timeIntervalSince(call.began)))))
                                    .monospacedDigit().contentTransition(.numericText())
                            }
                        }
                    }.font(.callout).foregroundStyle(Palette.inkSecondary)
                    if call.finished {
                        if let issue = call.issue {
                            Text(issue).font(.callout).fixedSize(horizontal: false, vertical: true)
                                .multilineTextAlignment(.center).foregroundStyle(Palette.inkSecondary)
                        }
                        if call.needsSettings, let url = URL(string: UIApplication.openSettingsURLString) {
                            Button("打开系统设置") { openURL(url) }.textButton()
                        }
                    } else if !call.subtitle.isEmpty {
                        Text(verbatim: String(call.subtitle.suffix(short ? 32 : 86)))
                            .font(.body.weight(.medium)).multilineTextAlignment(.center)
                            .foregroundStyle(call.mine ? Palette.inkSecondary : Palette.ink)
                            .lineLimit(short ? 1 : 4).truncationMode(.head).contentTransition(.opacity)
                            .animation(reduced ? nil : .easeOut(duration: 0.17), value: call.subtitle)
                            .padding(.horizontal, 8)
                    }
                    Spacer(minLength: 4)
                    if let issue = call.routeIssue {
                        Text(issue).font(.caption).foregroundStyle(Palette.warning)
                    }
                    if call.finished {
                        Button("返回对话") { dismiss() }.buttonStyle(InkButton()).accessibilityIdentifier("return-chat")
                    } else {
                        HStack(spacing: 32) {
                            action(call.muted ? "mic.slash.fill" : "mic.fill", call.muted ? "取消静音" : "静音",
                                   "call-mute", on: call.muted, disabled: call.phase != .live || call.changing) { call.toggleMute() }
                            action("phone.down.fill", "挂断", "end-call", end: true) { call.finish(); dismiss() }
                            action(call.speaker ? "speaker.wave.3.fill" : "speaker.wave.1", "扬声器",
                                   "call-speaker", on: call.speaker, disabled: call.phase != .live) { call.toggleSpeaker() }
                        }
                        .glassGroup()
                    }
                }.padding(.horizontal, 18).padding(.bottom, short ? 8 : 34).frame(maxWidth: 520, maxHeight: .infinity)
                    .animation(reduced ? nil : MausMotion.menu, value: call.phase)
            }
        }.mausStyle()
        .onAppear { call.start(model, peer: peer, thread: thread) }
        .onChange(of: model.liveLine?.revision) { call.update(model.liveLine) }
        .onChange(of: model.online) { if !model.online && scene == .active { call.fail(.network) } }
        .onChange(of: model.thread) { if model.thread != thread { call.fail(.stale) } }
        .onChange(of: scene) { if scene == .background { call.finish() } }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.interruptionNotification).receive(on: DispatchQueue.main)) { note in
            if note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue {
                call.fail(.interrupted)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.routeChangeNotification).receive(on: DispatchQueue.main)) { _ in call.routeChanged() }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.mediaServicesWereResetNotification).receive(on: DispatchQueue.main)) { _ in call.fail(.audio) }
        .onDisappear { call.finish() }
    }

    private func action(_ symbol: String, _ title: String, _ id: String, on: Bool = false, disabled: Bool = false,
                        end: Bool = false, perform: @escaping () -> Void) -> some View {
        Button(action: perform) {
            VStack(spacing: 8) {
                Image(systemName: symbol).font(.system(size: 23, weight: .medium))
                    .foregroundStyle(end ? Color.white : on ? Palette.app : Palette.ink)
                    .frame(width: 64, height: 64)
                    .background(end ? Palette.danger : on ? Palette.ink : Color.clear, in: Circle())
                    .plate(32, interactive: true)
                Text(title).font(.caption).lineLimit(1)
            }.opacity(disabled ? 0.45 : 1)
        }.buttonStyle(.plain).disabled(disabled).accessibilityIdentifier(id)
            .accessibilityAddTraits(on ? .isSelected : [])
            .sensoryFeedback(.selection, trigger: on)
    }
}
#endif
