import SwiftUI

struct ChatView: View {
    let peer: Peer
    let width: CGFloat
    let height: CGFloat
    @Environment(Workspace.self) private var model
    @Environment(Navigation.self) private var navigation
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.scenePhase) private var scenePhase
    @State private var phase: ScrollPhase = .idle
    @State private var bottomDistance: CGFloat = 0
    @State private var timelineTravel: CGFloat = 0
    @State private var follow = true
    @State private var pendingCount = 0
    @State private var revealLatest = false
    @State var actions: String? = nil
    @State private var flash: String?
    @Environment(\.layoutDirection) private var direction
    @State private var swipe = MessageSwipe()
    @State private var celebrate = false
    @State private var visibleProgress = false
    @State private var draftFrame: CGRect = .zero
    @ScaledMetric(relativeTo: .body) private var requestHeight: CGFloat = 160
    @State private var resultJob: Task<Void, Never>?
    @State private var observedThread = ""
    private let tail = "latest-row"
    private let coordinateSpace = "chat"

    private var availableHeight: CGFloat { height - (model.online ? 0 : 44) }
    private var timelineHeight: CGFloat { availableHeight - draftFrame.height }
    private var minimumHeightForToolbar: CGFloat {
        model.displayed.messages.last?.card?.isOpen == true ? 70 + requestHeight : 126
    }
    private var showsToolbar: Bool { availableHeight >= 208 && timelineHeight >= minimumHeightForToolbar }
    private var showsPin: Bool { showsToolbar && timelineHeight >= minimumHeightForToolbar + 50 && !model.pinnedMessages.isEmpty }

    private var needsProgress: Bool {
        !model.browsing && model.working && model.history.live.isEmpty && model.history.openCards.isEmpty &&
            model.history.messages.last?.goalRun?.running != true
    }

    private var readTarget: Workspace.ReadTarget? {
        model.readTarget(visible: availableHeight >= 250 && draftFrame.height > 0 && showsToolbar &&
                         scenePhase == .active && navigation.panel == nil && !navigation.dragging &&
                         !navigation.picking && actions == nil && phase == .idle && follow && bottomDistance <= 8)
    }

    private var expression: Expression {
        if !model.history.openCards.isEmpty || model.currentTask?.activity == "waiting-on-you" { return .waiting }
        if !model.history.live.isEmpty || (navigation.reader.message != nil && !navigation.reader.paused) { return .speaking }
        if model.working {
            if let tool = model.history.messages.last?.tool {
                let name = tool.name?.lowercased() ?? ""
                return ["search", "find", "lookup"].contains(where: name.contains) ? .searching : .working
            }
            return .thinking
        }
        if model.history.messages.last?.turnSucceeded == false { return .error }
        return celebrate && !model.history.latestRequestStopped ? .happy : .idle
    }

    var body: some View {
        VStack(spacing: 0) {
            ConnectionStrip()
            timeline
                .floatingBar(.top) {
                    if showsToolbar { topBar.transition(reduced ? .identity : .unfold) }
                }
                .animation(reduced ? nil : MausMotion.menu, value: showsToolbar)
                .floatingBar(.bottom) {
                    Composer(peer: peer, height: availableHeight, toolbarHidden: !showsToolbar)
                        .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(coordinateSpace)) } action: { frame in
                            var update = Transaction()
                            update.disablesAnimations = draftFrame.height == 0
                            withTransaction(update) { draftFrame = frame }
                        }
                }
        }
        .coordinateSpace(name: coordinateSpace)
        .onAppear { observedThread = model.thread }
        .task(id: needsProgress) {
            visibleProgress = false
            guard needsProgress else { return }
            do { try await Task.sleep(for: .milliseconds(260)) } catch { return }
            if !Task.isCancelled && needsProgress { visibleProgress = true }
        }
        .task(id: readTarget) {
            guard let target = readTarget else { return }
            do { try await Task.sleep(for: .milliseconds(360)) } catch { return }
            guard readTarget == target else { return }
            await model.markRead(target)
        }
        .sensoryFeedback(.selection, trigger: swipe.distance >= MessageSwipe.replyThreshold) { _, crossed in crossed }
        .onChange(of: model.listVisible) { if model.listVisible { actions = nil } }
        .onChange(of: model.history.lastID) {
            if let actions, !model.rows.contains(where: { $0.id == actions }) { self.actions = nil }
        }
        .onChange(of: model.focus?.id) { actions = nil }
        .onChange(of: navigation.panel?.id) { if navigation.panel != nil { actions = nil } }
        .onChange(of: model.working) { before, after in
            resultJob?.cancel()
            celebrate = before && !after && model.online && !model.listVisible && observedThread == model.thread &&
                !model.updating.contains("stop-" + model.thread)
            if celebrate {
                resultJob = Task {
                    try? await Task.sleep(for: .milliseconds(900))
                    if !Task.isCancelled { celebrate = false }
                }
            }
        }
        .onDisappear { resultJob?.cancel() }
    }

    private var topBar: some View {
        let shift = peer.isGroup ? 0 : min(24, max(0, (344 - width) / 2))
        let available = peer.isGroup ? width - 126 : width - 216 + 2 * shift
        return VStack(spacing: 6) {
            ZStack {
                HStack(spacing: 6) {
                    IconButton("chevron.backward", "Bot 列表", size: 15) { model.listVisible = true }
                        .plate(interactive: true).accessibilityIdentifier("open-list")
                    if !peer.isGroup {
                        Button { navigation.panel = .models(peer) } label: {
                            EngineMark(selection: peer.modelSelection)
                                .frame(width: 44, height: 44).contentShape(Circle())
                        }.plate(interactive: true).accessibilityIdentifier("model")
                            .accessibilityLabel(peer.modelSelection?.model ?? "模型")
                    }
                    Spacer()
                    IconMenu(symbol: "ellipsis", label: "更多操作") {
                        Button("新对话", systemImage: "square.and.pencil") { Task { await model.newThread(peer) } }
                        Button("全部对话", systemImage: "bubble.left.and.bubble.right") { navigation.panel = .threads(peer) }
                        Button("查找消息", systemImage: "magnifyingglass") { navigation.panel = .search(model.thread) }
                        if !showsPin && !model.pinnedMessages.isEmpty {
                            Button("置顶消息", systemImage: "pin") { navigation.panel = .pins(model.thread) }
                        }
                        if !peer.isGroup {
                            Button("Bot 资料", systemImage: "person.crop.circle") { navigation.panel = .profile(peer) }
                            Button("跟进", systemImage: "bookmark") { navigation.panel = .followUps(peer) }
                        }
                    }.plate(interactive: true)
                }
                Button { navigation.panel = peer.isGroup ? .threads(peer) : .profile(peer) } label: {
                    HStack(spacing: 5) {
                        Identity(peer: peer, size: 26, state: expression, peers: model.peers, typed: navigation.typed,
                                 animated: !model.listVisible)
                        Text(peer.name).font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    }
                    .padding(.horizontal, 11).frame(minHeight: 44)
                    .fixedSize(horizontal: false, vertical: true).contentShape(Capsule())
                }.plate(interactive: true).frame(maxWidth: min(196, max(70, available))).offset(x: shift)
                    .accessibilityShowsLargeContentViewer { Text(peer.name) }
                    .accessibilityLabel(peer.name + "，" + expression.label)
                    .accessibilityIdentifier("identity")
            }
            if showsPin, let pin = model.pinnedMessages.first {
                let id = model.thread
                let count = model.pinnedMessages.count
                HStack(spacing: 4) {
                    Button { model.reload(message: pin) } label: {
                        Label(model.history.messages.first { $0.id == pin }?.shortText ?? "置顶消息", systemImage: "pin.fill")
                            .lineLimit(1).font(.footnote).frame(maxWidth: .infinity, minHeight: 42, alignment: .leading)
                    }
                    if count > 1 {
                        Button { navigation.panel = .pins(id) } label: {
                            Text("全部 \(count) 条").font(.footnote).lineLimit(1)
                                .foregroundStyle(Palette.accentText).frame(minWidth: 44, minHeight: 44)
                                .padding(.horizontal, 12).contentShape(Rectangle())
                        }.accessibilityIdentifier("all-pins")
                    } else if model.canPinMessages {
                        IconButton("xmark", "取消置顶", size: 13) { Task { await model.setPin(pin, pinned: false, in: id) } }
                            .disabled(!model.online || model.updating.contains("pin-" + pin))
                    }
                }.padding(.leading, 14).plate(14)
                    .transition(reduced ? .identity : .unfold)
            }
        }
        .glassGroup()
        .padding(.horizontal, 10).padding(.top, 10).padding(.bottom, 8)
        .animation(reduced ? nil : MausMotion.panel, value: showsPin)
    }

    private var anchorsBottom: Bool {
        follow && !model.browsing && model.focus == nil && !model.loadingOlder
    }

    private var needsBottomCorrection: Bool {
        anchorsBottom && !model.loading && phase == .idle && bottomDistance > 2
    }

    private var latestVisible: Bool {
        (revealLatest || model.browsing) && !model.listVisible && actions == nil
    }

    private var timeline: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    if model.displayed.hasMore && model.online {
                        Button {
                            let first = model.rows.first?.id
                            Task {
                                do {
                                    try await model.older()
                                    if let first { proxy.scrollTo(first, anchor: .top) }
                                } catch { model.report(error) }
                            }
                        } label: {
                            Text(model.loadingOlder ? "正在加载…" : "加载更早的消息")
                                .font(.footnote).foregroundStyle(Palette.inkSecondary)
                                .frame(maxWidth: .infinity, minHeight: 44)
                        }.disabled(model.loadingOlder || model.loading)
                    }
                    ForEach(model.rows) { row in
                        switch row {
                        case .message(let message):
                            if model.unreadStart == message.id && !model.browsing {
                                UnreadDivider()
                            }
                            bubble(message, proxy: proxy)
                        case .work(let steps):
                            WorkBlock(steps: steps, active: !model.browsing && model.working && steps.last?.id == model.history.lastID)
                                .background { if flash == row.id { RoundedRectangle(cornerRadius: 18).fill(Palette.accent.opacity(0.13)) } }
                        }
                    }
                    timelineEnd
                }
                .padding(.horizontal, 12).padding(.top, showsToolbar ? 8 : 12)
                .modifier(TimelineGlide(timelineTravel))
            }
            .background {
                Color.clear.contentShape(Rectangle()).onTapGesture {
                    actions = nil
                    navigation.hideKeyboard = UUID()
                }
            }
            .contentShape(Rectangle())
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .defaultScrollAnchor(.bottom, for: .initialOffset)
            .defaultScrollAnchor(anchorsBottom ? .bottom : nil, for: .sizeChanges)
            .defaultScrollAnchor(.top, for: .alignment)
            .onScrollGeometryChange(for: ScrollGeometry.self) { $0 } action: { previous, current in
                let gap = current.contentSize.height + current.contentInsets.bottom - current.visibleRect.maxY
                smoothScroll(from: previous, to: current, gap: gap)
                bottomDistance = gap
                if phase == .interacting || phase == .decelerating {
                    follow = gap < 8
                    model.atBottom = follow
                }
                if follow && gap <= 8 { pendingCount = 0 }
            }
            .onScrollPhaseChange { _, next in
                phase = next
                if next == .interacting { actions = nil }
                if next == .idle && bottomDistance < 8 && !model.browsing {
                    follow = true
                    model.atBottom = true
                }
            }
            .onChange(of: model.history.lastID) { _, _ in
                if follow && !model.browsing && model.focus == nil {
                    if phase == .idle || phase == .animating { proxy.scrollTo(tail, anchor: .bottom) }
                } else if !model.loading, let latest = model.history.messages.last, !latest.isMine,
                          latest.kind == "text" || latest.card != nil {
                    pendingCount += 1
                }
            }
            .onChange(of: model.lastSendID) { _, id in
                guard id != nil else { return }
                follow = true
                model.atBottom = true
                proxy.scrollTo(tail, anchor: .bottom)
            }
            .task(id: model.focus?.id) {
                guard let target = model.focus, target.thread == model.thread else { return }
                follow = false
                model.atBottom = false
                try? await Task.sleep(for: .milliseconds(50))
                if Task.isCancelled { return }
                proxy.scrollTo(target.message, anchor: .center)
                flash = target.message
                try? await Task.sleep(for: .seconds(1.6))
                guard !Task.isCancelled, model.focus == target else { return }
                flash = nil
                model.focus = nil
                if !model.browsing && bottomDistance <= 8 && phase == .idle {
                    follow = true
                    model.atBottom = true
                }
            }
            // iOS can leave a short thread top-aligned as the keyboard makes it scrollable.
            .onChange(of: needsBottomCorrection) { _, adjust in
                guard adjust else { return }
                withTransaction(Transaction(animation: nil)) {
                    proxy.scrollTo(tail, anchor: .bottom)
                }
            }
            .task(id: bottomDistance > 80 && !follow) {
                if bottomDistance > 80 && !follow {
                    try? await Task.sleep(for: .milliseconds(150))
                    if !Task.isCancelled { revealLatest = true }
                } else { revealLatest = false }
            }
            .onChange(of: model.browsing) { _, earlier in
                if earlier { follow = false; model.atBottom = false }
                else if model.focus == nil {
                    follow = true
                    model.atBottom = true
                    proxy.scrollTo(tail, anchor: .bottom)
                }
            }
            .overlay(alignment: .bottom) { latestButton(proxy) }
            .overlay {
                if model.displayed.messages.isEmpty && !model.working && model.pending.isEmpty {
                    if model.loading { ProgressView() }
                    else {
                        VStack(spacing: 8) {
                            Identity(peer: peer, size: 52, state: .idle, peers: model.peers, animated: false)
                            Text(peer.name).font(.headline)
                            Text(model.online ? "开始一段新对话" : "联网后加载消息，可以先写草稿")
                                .font(.footnote).foregroundStyle(Palette.inkSecondary)
                        }.allowsHitTesting(false)
                    }
                }
            }
        }
    }

    private func smoothScroll(from previous: ScrollGeometry, to current: ScrollGeometry, gap: CGFloat) {
        guard !reduced, phase == .idle, anchorsBottom, !model.loading,
              previous.containerSize.width == current.containerSize.width else { return }
        let advance = current.contentOffset.y - previous.contentOffset.y
        if previous.contentSize == current.contentSize, abs(advance) > 0, abs(advance) < timelineHeight,
           (bottomDistance > 2 && abs(gap) <= 2 && advance > 0 ||
            abs(bottomDistance) <= 2 && gap < -2 && advance < 0) {
            withAnimation(MausMotion.panel) { timelineTravel += advance }
        } else if !model.history.live.isEmpty, advance > 0, advance <= 80, gap <= 8, bottomDistance <= 8,
                  previous.containerSize == current.containerSize, previous.contentInsets == current.contentInsets {
            withAnimation(MausMotion.streamLine) { timelineTravel += advance }
        }
    }

    private var timelineEnd: some View {
        let visible = visibleProgress && needsProgress
        let motion = visible && !reduced ? MausMotion.message : nil
        return VStack(alignment: .leading, spacing: 12) {
            if visible {
                HStack(spacing: 7) {
                    Avatar(glyph: peer.glyph, size: 34, state: expression, animates: !model.listVisible)
                    Text(expression.label).font(.footnote).foregroundStyle(Palette.inkSecondary)
                        .contentTransition(.opacity)
                }
                .transition(reduced ? .identity : .lift)
            }
            Color.clear.frame(height: model.browsing ? 54 : 1)
        }
        .padding(.bottom, 4)
        .id(tail)
        .animation(motion, value: visible)
        .animation(motion, value: expression.label)
    }

    private func latestButton(_ proxy: ScrollViewProxy) -> some View {
        ZStack {
            if latestVisible {
                Button {
                    follow = true
                    if model.browsing {
                        model.showLatest()
                        Task { @MainActor in
                            await Task.yield()
                            proxy.scrollTo(tail, anchor: .bottom)
                        }
                    } else {
                        model.atBottom = true
                        withAnimation(reduced ? nil : MausMotion.panel) { proxy.scrollTo(tail, anchor: .bottom) }
                    }
                } label: {
                    HStack {
                        Image(systemName: "arrow.down")
                        if model.browsing { Text("回到最新消息").font(.footnote) }
                        else if pendingCount > 0 { Text("\(pendingCount) 条新消息").font(.footnote) }
                    }.padding(.horizontal, 15).frame(minHeight: 44).plate(interactive: true)
                }.accessibilityLabel("回到最新消息").accessibilityIdentifier("jump-to-latest").padding(.bottom, 10)
                .transition(reduced ? .identity : .lift)
            }
        }
        .animation(reduced ? nil : MausMotion.menu, value: latestVisible)
        .animation(reduced ? nil : MausMotion.message, value: pendingCount)
    }

    private func releaseSwipe() {
        withAnimation(reduced ? nil : .spring(duration: 0.30, bounce: 0.18)) {
            swipe = MessageSwipe()
        }
    }

    private func bubble(_ message: Message, proxy: ScrollViewProxy) -> some View {
        let canRespond = message.kind == "text" && !message.id.hasPrefix("local-") && !message.id.hasPrefix("stream-")
        let sign: CGFloat = direction == .rightToLeft ? -1 : 1
        let dx = swipe.distance < 0 || swipe.message == message.id ? swipe.distance : 0
        let expanded = actions == message.rowID
        let draftTop = draftFrame.minY
        let space = coordinateSpace
        let compactRequest = message.card?.isOpen == true && timelineHeight < requestHeight
        return MessageView(message: message, peer: peer, expanded: expanded, compactRequest: compactRequest) {
            guard canRespond else { return }
            if !expanded && availableHeight < 315 { navigation.hideKeyboard = UUID() }
            withAnimation(reduced ? nil : MausMotion.menu) {
                actions = expanded ? nil : message.rowID
            }
        }
        .onGeometryChange(for: Bool.self) { geometry in
            expanded && draftTop > 0 && geometry.frame(in: .named(space)).maxY > draftTop + 1
        } action: { clipped in
            guard clipped, actions == message.rowID, !follow || model.browsing else { return }
            withAnimation(reduced ? nil : MausMotion.message) {
                proxy.scrollTo(message.rowID, anchor: .bottom)
            }
        }
        .background {
            if flash == message.rowID { RoundedRectangle(cornerRadius: 18).fill(Palette.accent.opacity(0.13)) }
        }
        .offset(x: sign * dx)
        .overlay(alignment: .trailing) {
            if swipe.distance < 0 {
                Text(message.at.date, format: .dateTime.hour().minute())
                    .font(.caption).foregroundStyle(Palette.inkTertiary).opacity(min(1, -dx / 56))
            }
        }
        .overlay(alignment: .leading) {
            if swipe.message == message.id && dx > 0 {
                Image(systemName: "arrowshape.turn.up.left.fill")
                    .foregroundStyle(dx >= MessageSwipe.replyThreshold ? Palette.accentText : Palette.inkSecondary)
                    .opacity(min(1, dx / 54)).padding(.leading, 9)
            }
        }
        .modifier(MessagePan(space: space, accepts: { x, movement in
            canRespond && !navigation.dragging &&
                MessageSwipe.accepts(message, start: sign > 0 ? x : width - x, translation: movement)
        }, changed: { x, movement in
            swipe.update(message, start: sign > 0 ? x : width - x,
                         translation: CGSize(width: sign * movement.width, height: movement.height))
        }, ended: { movement in
            let delta = CGSize(width: sign * movement.width, height: movement.height)
            if !navigation.dragging && swipe.replies(to: message, ending: delta) {
                model.reply(to: message)
                navigation.keyboard = UUID()
            }
            releaseSwipe()
        }))
        .modifier(SendLift(sent: message.isMine && message.sendId == model.lastSendID ? model.arrivedAt : nil,
                           origin: draftFrame))
    }
}

private struct MessagePan: ViewModifier {
    let space: String
    let accepts: (CGFloat, CGSize) -> Bool
    let changed: (CGFloat, CGSize) -> Void
    let ended: (CGSize) -> Void

    #if os(iOS)
    func body(content: Content) -> some View {
        content.gesture(HorizontalPan(action: self))
    }

    // On iOS, even a simultaneous SwiftUI drag on a row can take the vertical
    // gesture from its parent scroll view. Reject it before recognition begins.
    private struct HorizontalPan: UIGestureRecognizerRepresentable {
        let action: MessagePan

        final class Coordinator: NSObject, UIGestureRecognizerDelegate {
            var action: MessagePan
            let converter: CoordinateSpaceConverter
            private var origin = CGPoint.zero
            var start: CGFloat = 0

            init(_ action: MessagePan, converter: CoordinateSpaceConverter) {
                self.action = action
                self.converter = converter
            }

            func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
                guard gestureRecognizer.numberOfTouches == 0 else { return false }
                origin = touch.location(in: nil)
                return true
            }

            // UIKit can reset translation to zero as a pan begins. Measure from
            // touch-down in the window so the moving bubble and edge stay independent.
            func movement(_ recognizer: UIGestureRecognizer) -> CGSize {
                let point = recognizer.location(in: nil)
                return CGSize(width: point.x - origin.x, height: point.y - origin.y)
            }

            func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
                let delta = movement(recognizer)
                start = converter.location(in: .named(action.space)).x - delta.width
                return action.accepts(start, delta)
            }
        }

        func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator {
            Coordinator(action, converter: converter)
        }

        func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
            let pan = UIPanGestureRecognizer()
            pan.delegate = context.coordinator
            pan.maximumNumberOfTouches = 1
            return pan
        }

        func updateUIGestureRecognizer(_ recognizer: UIPanGestureRecognizer, context: Context) {
            context.coordinator.action = action
        }

        func handleUIGestureRecognizerAction(_ recognizer: UIPanGestureRecognizer, context: Context) {
            let translation = context.coordinator.movement(recognizer)
            switch recognizer.state {
            case .began, .changed: action.changed(context.coordinator.start, translation)
            case .ended: action.ended(translation)
            case .failed, .cancelled: action.ended(.zero)
            default: break
            }
        }
    }
    #else
    @GestureState private var active = false
    func body(content: Content) -> some View {
        content.simultaneousGesture(
            DragGesture(minimumDistance: 12, coordinateSpace: .named(space))
                .updating($active) { _, value, _ in value = true }
                .onChanged { event in
                    if accepts(event.startLocation.x, event.translation) {
                        changed(event.startLocation.x, event.translation)
                    }
                }
                .onEnded { ended($0.translation) }
        )
        .onChange(of: active) { if !active { ended(.zero) } }
    }
    #endif
}

// SwiftUI's bottom anchor applies each new line's entire height in one frame.
private struct TimelineGlide: GeometryEffect {
    let destination: CGFloat
    var animatableData: CGFloat

    init(_ position: CGFloat) {
        destination = position
        animatableData = position
    }

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: 0, y: destination - animatableData))
    }
}

private struct UnreadDivider: View {
    @Environment(Workspace.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var faded = false

    var body: some View {
        HStack(spacing: 12) {
            LinearGradient(colors: [.clear, Palette.accent.opacity(0.55)], startPoint: .leading, endPoint: .trailing).frame(height: 0.5)
            Text("新消息").font(.caption).fixedSize().foregroundStyle(Palette.accentText)
            LinearGradient(colors: [Palette.accent.opacity(0.55), .clear], startPoint: .leading, endPoint: .trailing).frame(height: 0.5)
        }
        .opacity(faded ? 0 : 1)
        .task(id: model.listVisible) {
            guard !model.listVisible, model.foreground else { return }
            do { try await Task.sleep(for: .seconds(1.2)) } catch { return }
            withAnimation(reduced ? nil : .easeOut(duration: 0.24)) { faded = true }
            do { try await Task.sleep(for: .milliseconds(240)) } catch { return }
            model.unreadStart = nil
        }
    }
}

private struct SendLift: ViewModifier {
    let sent: Date?
    let origin: CGRect
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var landed = false

    func body(content: Content) -> some View {
        let launch = !reduced && !landed && !origin.isEmpty && (sent?.timeIntervalSinceNow ?? -1) > -0.35
        let baseline = origin.midY
        return content
            .visualEffect { effect, proxy in
                let center = proxy.frame(in: .named("chat")).midY
                let distance = min(220, max(12, baseline - center))
                return effect
                    .offset(y: launch ? distance : 0)
                    .opacity(launch ? 0.55 : 1)
                    .scaleEffect(launch ? 0.96 : 1, anchor: .bottomTrailing)
            }
            .onAppear {
                guard launch else { return }
                withAnimation(.timingCurve(0.3, 0.15, 0.25, 1, duration: 0.24)) { landed = true }
            }
    }
}
