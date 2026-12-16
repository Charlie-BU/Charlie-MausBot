import SwiftUI

struct WorkPresence: View {
    let peer: Peer
    let expression: Expression
    let started: Double?
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.scenePhase) private var phase
    @ScaledMetric(relativeTo: .footnote) private var timerSize: CGFloat = 14

    var body: some View {
        HStack(spacing: 7) {
            Avatar(glyph: peer.glyph, size: 36, state: expression, animates: phase == .active)
                .accessibilityHidden(true)
            TimelineView(.periodic(from: .now, by: 1)) { tick in
                let seconds = started.map { WorkTime.seconds(tick.date.timeIntervalSince1970 * 1000 - $0) } ?? 0
                let thinking = reduced || (seconds / 5).isMultiple(of: 2)
                HStack(spacing: 6) {
                    Text(thinking ? "思考中" : "正在琢磨").font(.callout.weight(.medium))
                        .contentTransition(.opacity).animation(reduced ? nil : MausMotion.menu, value: thinking)
                        .workingShimmer()
                    if started != nil {
                        Text("·")
                        Text(WorkTime.clock(seconds)).font(.system(size: timerSize)).monospacedDigit()
                            .contentTransition(reduced ? .identity : .numericText(countsDown: false))
                            .animation(reduced ? nil : MausMotion.press, value: seconds)
                    }
                }
                .foregroundStyle(Palette.inkSecondary).lineLimit(1)
            }
        }
        .padding(.vertical, 1)
        .accessibilityElement(children: .combine).accessibilityIdentifier("working")
        .padding(.leading, 16).frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct WorkingDots: View {
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.scenePhase) private var phase
    @ScaledMetric(relativeTo: .subheadline) private var side: CGFloat = 17

    var body: some View {
        if reduced || phase != .active {
            dots(at: 0)
        } else {
            KeyframeAnimator(initialValue: 0.0) { time in
                dots(at: time)
            } keyframes: { _ in
                LinearKeyframe(1.28, duration: 1.28)
                MoveKeyframe(0)
            }
        }
    }

    private func dots(at time: Double) -> some View {
        HStack(spacing: side * 0.2) {
            ForEach(0..<3, id: \.self) { index in
                let t = (time - Double(index) * 0.15) / 0.62
                let lift = t > 0 && t < 1 ? (1 - cos(t * 2 * .pi)) / 2 : 0
                Circle()
                    .frame(width: side * 0.2, height: side * 0.2)
                    .offset(y: -side * 0.17 * lift)
                    .opacity(0.8 + 0.2 * lift)
            }
        }
        .frame(width: side, height: side)
        .accessibilityHidden(true)
    }
}

struct WorkBlock: View {
    let run: WorkRun
    @State private var opened: Bool?
    @State private var arrived = false
    @Environment(Workspace.self) private var model
    @Environment(Navigation.self) private var navigation
    @Environment(\.accessibilityReduceMotion) private var reduced
    private var expanded: Bool { opened ?? run.active }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                navigation.workDisclosureChanged()
                withAnimation(reduced ? nil : MausMotion.panel) { opened = !expanded }
            } label: {
                HStack(spacing: 7) {
                    if run.active {
                        WorkingDots()
                    } else {
                        Image(systemName: "checkmark.circle")
                    }
                    Text(run.active ? "工作中" : WorkTime.label(run.duration)).monospacedDigit()
                        .workingShimmer(run.active)
                    Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold))
                        .rotationEffect(.degrees(expanded ? 90 : 0))
                }.frame(minHeight: 44).contentShape(Rectangle())
            }
            .accessibilityIdentifier("work-steps")
            .accessibilityValue(expanded ? "已展开" : "已收起")
            if expanded {
                VStack(alignment: .leading, spacing: 1) {
                    ForEach(run.steps, id: \.rowID) { step in
                        WorkStep(message: step, thread: model.thread)
                            .transition(reduced ? .identity : .opacity)
                    }
                }
                .animation(reduced ? nil : MausMotion.fade, value: run.steps.last?.rowID)
                .transition(reduced ? .identity : .revealRows)
            }
        }
        .font(.subheadline).foregroundStyle(Palette.inkSecondary).padding(.horizontal, 10)
        .opacity(reduced || arrived ? 1 : 0)
        .onAppear {
            guard !arrived else { return }
            withAnimation(reduced ? nil : MausMotion.fade) { arrived = true }
        }
        .animation(reduced ? nil : MausMotion.panel, value: expanded)
        .onChange(of: model.focus?.id, initial: true) {
            if let source = model.focus?.source, run.steps.contains(where: { $0.id == source }) { opened = true }
        }
    }
}

struct WorkStep: View {
    let message: Message
    let thread: String

    var body: some View {
        if message.tool == nil, let text = message.text?.nonempty {
            MarkdownView(text: text, streamBegan: message.id.hasPrefix("stream-") ? message.at : nil, style: .subheadline)
                .equatable()
                .foregroundStyle(Palette.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 6)
                .accessibilityIdentifier("work-narration-" + (message.itemId ?? message.id))
        } else {
            InlineStep(message: message, thread: thread)
        }
    }
}

private struct InlineStep: View {
    let message: Message
    let thread: String
    @State private var open = false
    @State private var output: String?
    @State private var problem: String?
    @State private var missing = false
    @State private var attempt = 0
    @Environment(Workspace.self) private var model
    @Environment(Navigation.self) private var navigation
    @Environment(\.accessibilityReduceMotion) private var reduced

    private var shouldFetch: Bool {
        open && message.tool != nil && output == nil && !missing && (message.tool?.clipped == true || message.tool?.fullResult == true ||
            message.tool?.output == nil)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Button {
                navigation.workDisclosureChanged()
                withAnimation(reduced ? nil : MausMotion.panel) { open.toggle() }
            } label: {
                HStack(spacing: 9) {
                    Circle().fill(message.tool?.ok == false ? Palette.warning : Palette.inkTertiary)
                        .frame(width: 6, height: 6)
                    Text(message.stepLabel).font(.subheadline).lineLimit(open ? nil : 2).multilineTextAlignment(.leading)
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.right").font(.system(size: 11, weight: .medium))
                        .rotationEffect(.degrees(open ? 90 : 0))
                }.foregroundStyle(Palette.inkSecondary).frame(minHeight: 44).contentShape(Rectangle())
            }.accessibilityIdentifier("work-step-" + message.id)
                .accessibilityValue(open ? "已展开" : "已收起")
            if open {
                VStack(alignment: .leading, spacing: 6) {
                    Text(verbatim: MessageStamp.string(message.at.date)).font(.caption).foregroundStyle(Palette.inkSecondary)
                    if let input = message.tool?.input?.nonempty { outputView("输入", input) }
                    if let text = message.text?.nonempty, text != message.stepLabel { Text(verbatim: text).textSelection(.enabled) }
                    if let text = (output ?? message.tool?.output)?.nonempty { outputView("输出", text) }
                    if let issue = message.tool?.problem { Text(issue).foregroundStyle(Palette.warning) }
                    if let problem {
                        Text(problem).font(.footnote).foregroundStyle(Palette.inkSecondary)
                        if !missing {
                            Button("重试") { attempt += 1 }.textButton().foregroundStyle(Palette.accentText)
                        }
                    } else if shouldFetch { ProgressView().controlSize(.small) }
                }
                .font(.subheadline).toolCard()
                .transition(reduced ? .identity : .revealRows)
                .task(id: attempt) { await fetch() }
            }
        }
        .onChange(of: model.focus?.id, initial: true) { if model.focus?.source == message.id { open = true } }
    }

    private func outputView(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Text(title).font(.footnote).foregroundStyle(Palette.inkSecondary)
                Spacer()
                Button("复制" + title) { copyText(text); navigation.banner = "已复制" }
                    .font(.footnote).foregroundStyle(Palette.accentText).textButton()
            }
            let body = Text(verbatim: text).font(.system(.footnote, design: .monospaced))
                .foregroundStyle(Palette.ink).textSelection(.enabled)
            if text.utf8.count > 2400 {
                ScrollView { body.frame(maxWidth: .infinity, alignment: .leading) }.frame(height: 260)
            } else {
                body.fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func fetch() async {
        guard shouldFetch else { return }
        problem = nil
        struct ToolResponse: Decodable { let output: String }
        do {
            let result: ToolResponse = try await model.server.get("threads/\(thread)/messages/\(message.id)/tool")
            try Task.checkCancellation()
            output = result.output
        } catch ClientError.server(404, _) {
            missing = true
            problem = "这个步骤没有更多输出。"
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
}
