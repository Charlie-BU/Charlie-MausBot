import SwiftUI

private struct WorkHeight: Layout {
    var fraction: CGFloat
    var animatableData: CGFloat {
        get { fraction }
        set { fraction = newValue }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let child = subviews.first else { return .zero }
        let full = child.sizeThatFits(.init(width: proposal.width, height: nil))
        return CGSize(width: full.width, height: full.height * fraction)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, anchor: .topLeading, proposal: .init(width: bounds.width, height: nil))
    }
}

struct WorkDisclosure<Content: View>: View {
    let expanded: Bool
    let content: () -> Content
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var retained: Bool
    @State private var visible: Bool

    init(expanded: Bool, @ViewBuilder content: @escaping () -> Content) {
        self.expanded = expanded
        self.content = content
        _retained = State(initialValue: expanded)
        _visible = State(initialValue: expanded)
    }

    var body: some View {
        WorkHeight(fraction: visible ? 1 : 0) {
            if retained { content() }
        }
        .clipped()
        .animation(reduced ? MausMotion.reducedFade : (visible ? .easeOut(duration: 0.15).delay(0.11) : .easeIn(duration: 0.10))) { content in
            content.opacity(visible ? 1 : 0)
        }
        .allowsHitTesting(expanded)
        .accessibilityHidden(!expanded)
        .onChange(of: expanded) {
            if expanded { retained = true }
            let resize = Animation.easeInOut(duration: expanded ? 0.25 : 0.21).delay(expanded ? 0 : 0.055)
            withAnimation(reduced ? nil : resize) {
                visible = expanded
            } completion: {
                if !visible { retained = false }
            }
        }
    }
}

struct WorkPresence: View {
    let peer: Peer
    let expression: Expression
    let started: Double?
    @State private var lastStart: Double?
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.scenePhase) private var phase
    @ScaledMetric(relativeTo: .footnote) private var timerSize: CGFloat = 14

    var body: some View {
        HStack(spacing: 7) {
            Avatar(glyph: peer.glyph, size: 36, state: expression, animates: phase == .active)
                .accessibilityHidden(true)
            TimelineView(.periodic(from: .now, by: 1)) { tick in
                let seconds = (started ?? lastStart).map { WorkTime.seconds(tick.date.timeIntervalSince1970 * 1000 - $0) } ?? 0
                let thinking = reduced || (seconds / 5).isMultiple(of: 2)
                HStack(spacing: 6) {
                    Text(thinking ? "思考中" : "正在琢磨").font(.callout.weight(.medium))
                        .contentTransition(.opacity).animation(reduced ? nil : MausMotion.menu, value: thinking)
                        .workingShimmer()
                    if started != nil || lastStart != nil {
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
        .onChange(of: started, initial: true) { if let started { lastStart = started } }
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

private struct WorkCheck: Shape {
    func path(in rect: CGRect) -> Path {
        Path { path in
            path.move(to: CGPoint(x: rect.width * 0.12, y: rect.height * 0.52))
            path.addLine(to: CGPoint(x: rect.width * 0.39, y: rect.height * 0.79))
            path.addLine(to: CGPoint(x: rect.width * 0.89, y: rect.height * 0.19))
        }
    }
}

private struct WorkMark: View {
    let state: WorkRun.State
    @Environment(\.accessibilityReduceMotion) private var reduced
    @ScaledMetric(relativeTo: .subheadline) private var side: CGFloat = 17

    var body: some View {
        ZStack {
            WorkCheck().trim(from: 0, to: state == .finished ? 1 : 0)
                .stroke(style: StrokeStyle(lineWidth: side * 0.11, lineCap: .round, lineJoin: .round))
                .frame(width: side * 0.87, height: side * 0.87)
                .animation(reduced ? nil : .easeInOut(duration: 0.24).delay(0.055), value: state)
            if state == .active { WorkingDots().transition(.opacity) }
            if state == .stopped { Image(systemName: "stop.fill").font(.caption) }
            if state == .failed { Image(systemName: "exclamationmark.triangle").foregroundStyle(Palette.warning) }
        }
        .frame(width: side, height: side)
        .animation(reduced ? nil : MausMotion.press, value: state)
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
    private var label: String {
        switch run.state {
        case .active: "工作中"
        case .ended, .finished: WorkTime.label(run.duration)
        case .stopped: "已停止"
        case .failed: "未完成"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                navigation.workDisclosureChanged()
                withAnimation(reduced ? nil : MausMotion.panel) { opened = !expanded }
            } label: {
                HStack(spacing: 6) {
                    WorkMark(state: run.state)
                    Text(label).monospacedDigit()
                        .workingShimmer(run.active)
                        .id(label)
                        .transition(reduced ? .identity : .asymmetric(
                            insertion: .opacity.animation(.easeOut(duration: 0.15).delay(0.10)),
                            removal: .opacity.animation(.easeIn(duration: 0.09))))
                    Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold))
                        .rotationEffect(.degrees(expanded ? 90 : 0))
                        .animation(reduced ? nil : MausMotion.panel, value: expanded)
                }.padding(.top, 12).padding(.bottom, expanded && !run.steps.isEmpty ? 6 : 12).contentShape(Rectangle())
                    .animation(reduced ? nil : MausMotion.fade, value: run.state)
            }
            .accessibilityIdentifier("work-steps")
            .accessibilityValue(expanded ? "已展开" : "已收起")
            WorkDisclosure(expanded: expanded) {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(run.steps, id: \.rowID) { step in
                        WorkStep(message: step, thread: model.thread)
                            .transition(reduced ? .identity : .opacity)
                    }
                }
                .padding(.bottom, run.steps.isEmpty ? 0 : 6)
                .animation(reduced ? nil : MausMotion.fade, value: run.steps.last?.rowID)
            }
        }
        .font(.subheadline).foregroundStyle(Palette.inkSecondary).padding(.horizontal, 10)
        .opacity(reduced || arrived ? 1 : 0)
        .onAppear {
            guard !arrived else { return }
            withAnimation(reduced ? nil : MausMotion.fade) { arrived = true }
        }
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
        VStack(alignment: .leading, spacing: 0) {
            Button {
                navigation.workDisclosureChanged()
                withAnimation(MausMotion.state(MausMotion.panel, reduced: reduced)) { open.toggle() }
            } label: {
                HStack(spacing: 9) {
                    Circle().fill(message.tool?.ok == false ? Palette.warning : Palette.inkTertiary)
                        .frame(width: 6, height: 6)
                    Text(message.stepLabel).font(.subheadline).lineLimit(open ? nil : 2).multilineTextAlignment(.leading)
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.right").font(.system(size: 11, weight: .medium))
                        .rotationEffect(.degrees(open ? 90 : 0))
                        .animation(reduced ? nil : MausMotion.panel, value: open)
                }.foregroundStyle(Palette.inkSecondary)
                    .padding(.vertical, 6).contentShape(Rectangle())
            }.accessibilityIdentifier("work-step-" + message.id)
                .accessibilityValue(open ? "已展开" : "已收起")
            WorkDisclosure(expanded: open) {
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
                .font(.subheadline).toolCard().padding(.bottom, 6)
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
