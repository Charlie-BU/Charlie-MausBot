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
    @State private var scrollBand: ScrollBand?
    @State private var endVisible = false
    private var atTail: Bool { endVisible || scrollBand?.bottom == true }
    @State private var position = TimelinePosition()
    @State private var follow = true
    @State private var pendingCount = 0
    private enum SliceReturn: Equatable { case tail, item(String, UnitPoint) }
    private struct SliceTap {
        let messageID: String
        let itemID: String
        let index: Int
        let count: Int
        var isFirst: Bool { index == 0 }
        var isLast: Bool { index + 1 == count }
    }
    @State var actions: String? = nil
    @State private var sourceMessages: Set<String> = []
    @State private var sliceReturns: [String: SliceReturn] = [:]
    @State private var lastTappedSlice: SliceTap?
    @State private var sliceScrollTask: Task<Void, Never>?
    @State private var restoringSlice = false
    @State private var tailAppearances = 0
    @State private var flash: String?
    @Environment(\.layoutDirection) private var direction
    @State private var swipe = MessageSwipe()
    @State private var celebrate = false
    @State private var draftFrame: CGRect = .zero
    @ScaledMetric(relativeTo: .body) private var requestHeight: CGFloat = 160
    @State private var resultJob: Task<Void, Never>?
    @State private var observedThread = ""
    private let tail = "latest-row"
    private let coordinateSpace = "chat"

    private var availableHeight: CGFloat { height }
    private var timelineHeight: CGFloat { availableHeight - draftFrame.height }
    private var minimumHeightForToolbar: CGFloat {
        model.displayed.messages.last?.card?.isOpen == true ? 70 + requestHeight : 126
    }
    private var showsToolbar: Bool { availableHeight >= 208 && timelineHeight >= minimumHeightForToolbar }
    private var showsPin: Bool { showsToolbar && timelineHeight >= minimumHeightForToolbar + 50 && !model.pinnedMessages.isEmpty }
    private var topVisibleEdge: CGFloat {
        guard showsToolbar else { return 0 }
        if model.linkedTitle == nil { return showsPin ? 100 : 52 }
        return showsPin ? 44 : 0
    }

    private var needsProgress: Bool {
        !model.listVisible && model.working && !model.history.latestRequestStopped &&
            !model.updating.contains("stop-" + model.thread) && model.history.openCards.isEmpty &&
            (model.currentTask == nil ? peer.activity : model.currentTask?.activity) != "waiting-on-you"
    }

    private var readTarget: Workspace.ReadTarget? {
        model.readTarget(visible: availableHeight >= 250 && draftFrame.height > 0 && showsToolbar &&
                         scenePhase == .active && navigation.panel == nil && navigation.previewing == nil && !navigation.dragging &&
                         !navigation.picking && actions == nil && phase == .idle && follow && atTail)
    }

    private var expression: Expression {
        if !model.history.openCards.isEmpty || model.currentTask?.activity == "waiting-on-you" { return .waiting }
        if (model.history.streaming && !model.history.live.isEmpty) || (navigation.reader.message != nil && !navigation.reader.paused) { return .speaking }
        if model.working {
            if let tool = model.history.messages.last?.tool {
                let name = tool.name?.lowercased() ?? ""
                return ["search", "find", "lookup"].contains(where: name.contains) ? .searching : .working
            }
            return .thinking
        }
        if model.history.completion?.state == .failed || model.history.messages.last?.turnSucceeded == false { return .error }
        return celebrate && !model.history.latestRequestStopped ? .happy : .idle
    }

    var body: some View {
        VStack(spacing: 0) {
            timeline
                .floatingBar(.top) {
                    if showsToolbar && (model.linkedTitle == nil || showsPin) { topBar.transition(reduced ? .identity : .unfold) }
                }
                .animation(reduced ? nil : MausMotion.menu, value: showsToolbar)
                .floatingBar(.bottom) {
                    VStack(spacing: 0) {
                        WorkDisclosure(expanded: needsProgress) {
                            WorkPresence(peer: peer, expression: expression, started: model.workStartedAt)
                        }
                        Composer(peer: peer, height: availableHeight, toolbarHidden: !showsToolbar)
                    }
                        .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(coordinateSpace)) } action: { frame in
                            var update = Transaction()
                            update.disablesAnimations = draftFrame.height == 0
                            withTransaction(update) { draftFrame = frame }
                        }
                }
        }
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        .toolbarRole(.editor)
        #endif
        .toolbar {
            if let title = model.linkedTitle {
                ToolbarItem(placement: .principal) {
                    HStack(spacing: 7) {
                        Identity(peer: peer, size: 28, state: expression, peers: model.peers, animated: true)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(verbatim: title).font(.subheadline.weight(.semibold))
                            Text(verbatim: peer.name).font(.caption).foregroundStyle(Palette.inkSecondary)
                        }
                    }.lineLimit(1).accessibilityElement(children: .combine)
                        .accessibilityAddTraits(.isHeader).accessibilityIdentifier("thread-title")
                }
                ToolbarItem(placement: .primaryAction) {
                    Menu { chatActions } label: { Image(systemName: "ellipsis").frame(width: 44, height: 44) }
                        #if os(iOS)
                        .menuOrder(.fixed)
                        #endif
                        .accessibilityLabel("更多操作").accessibilityIdentifier("chat-tools")
                }
            }
        }
        .coordinateSpace(name: coordinateSpace)
        .overlayPreferenceValue(BubbleActionKey.self) { menu in
            if let menu, actions != nil {
                FloatingBubbleActions(menu: menu, bottom: draftFrame.minY, top: showsToolbar ? (showsPin ? 114 : 64) : 0) {
                    withAnimation(reduced ? nil : MausMotion.menu) { actions = nil }
                }
            }
        }
        .onAppear { observedThread = model.thread }
        .task(id: model.displayed.revision) {
            let thread = model.thread
            let snapshot = model.displayed
            let job = Task.detached(priority: .utility) {
                ImageInventory(thread: thread, messages: snapshot.messages)
            }
            let index = await withTaskCancellationHandler { await job.value } onCancel: { job.cancel() }
            guard !Task.isCancelled, thread == model.thread else { return }
            navigation.images = index
            if model.online && !model.listVisible {
                model.thumbnails.prefetch(index.nearVisible(position.appearedIDs), using: model.server)
            }
        }
        .onChange(of: readTarget != nil, initial: true) { _, reading in model.readingLatest = reading }
        .task(id: readTarget) {
            guard let target = readTarget else { return }
            do { try await Task.sleep(for: .milliseconds(360)) } catch { return }
            guard readTarget == target else { return }
            #if os(iOS)
            let through = Date.now
            if await model.markRead(target) {
                await PhoneAlerts.shared.clearDelivered(in: target.thread, through: through, for: model)
            }
            #else
            await model.markRead(target)
            #endif
        }
        .sensoryFeedback(.selection, trigger: swipe.distance >= MessageSwipe.replyThreshold) { _, crossed in crossed }
        .onChange(of: model.listVisible) {
            if model.listVisible { actions = nil; navigation.selectedPassage = nil }
        }
        .onChange(of: navigation.focusedComposer) {
            if navigation.focusedComposer != nil { navigation.selectedPassage = nil }
        }
        .onChange(of: actions) { if actions != nil { navigation.selectedPassage = nil } }
        .onChange(of: model.history.lastID) {
            if let actions, !model.rows.contains(where: { $0.id == actions || actions.hasPrefix($0.id + "#") }) { self.actions = nil }
        }
        .onChange(of: model.thread) {
            sliceScrollTask?.cancel()
            restoringSlice = false
            sourceMessages.removeAll()
            sliceReturns.removeAll()
            lastTappedSlice = nil
        }
        .onChange(of: model.focus?.id) { actions = nil }
        .onChange(of: navigation.panel?.id) { if navigation.panel != nil { actions = nil } }
        .onChange(of: model.working || model.history.completion?.state == .ended) { before, after in
            resultJob?.cancel()
            celebrate = before && !after && model.online && !model.listVisible && observedThread == model.thread &&
                model.history.completion?.state == .finished && !model.history.latestRequestStopped &&
                !model.updating.contains("stop-" + model.thread)
            if celebrate {
                resultJob = Task {
                    try? await Task.sleep(for: .milliseconds(900))
                    if !Task.isCancelled { celebrate = false }
                }
            }
        }
        .onDisappear { resultJob?.cancel(); celebrate = false }
    }

    private var chatTitle: some View {
        HStack(spacing: 5) {
            Identity(peer: peer, size: 26, state: expression, peers: model.peers, typed: navigation.typed,
                     animated: !model.listVisible)
            Text(peer.name).font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        }
        .padding(.horizontal, 11).frame(minHeight: 44)
        .fixedSize(horizontal: false, vertical: true).contentShape(Capsule())
    }

    @ViewBuilder private var chatActions: some View {
        Button("查找消息", systemImage: "magnifyingglass") { navigation.panel = .search(model.thread) }
        if !peer.isGroup {
            Button("定时任务", systemImage: "clock.arrow.circlepath") { navigation.panel = .routines(peer) }
            Button("Skills", systemImage: "sparkles") { navigation.panel = .skills(peer) }
            Button("记忆", systemImage: "brain") { navigation.panel = .memory(peer) }
            Button("跟进", systemImage: "bookmark") { navigation.panel = .followUps(peer) }
            Button("浏览器", systemImage: "globe") { navigation.panel = .browser(peer) }
        }
    }

    private var topBar: some View {
        let shift = peer.isGroup ? 0 : min(24, max(0, (344 - width) / 2))
        let available = peer.isGroup ? width - 126 : width - 216 + 2 * shift
        return VStack(spacing: 6) {
            if model.linkedTitle == nil {
                ZStack {
                    HStack(spacing: 6) {
                        IconButton("chevron.backward", "Bot 列表", size: 15) {
                            navigation.endComposerEditing()
                            model.listVisible = true
                        }.plate(interactive: true).accessibilityIdentifier("open-list")
                        if !peer.isGroup {
                            Button { navigation.panel = .models(peer) } label: {
                                EngineMark(selection: peer.modelSelection)
                                    .frame(width: 44, height: 44).contentShape(Circle())
                            }.plate(interactive: true).accessibilityIdentifier("model")
                                .accessibilityLabel(peer.modelSelection?.model ?? "模型")
                        }
                        Spacer()
                        IconMenu(symbol: "ellipsis", label: "更多操作") {
                            chatActions
                        }.plate(interactive: true).accessibilityIdentifier("chat-tools")
                    }
                    Group {
                        if peer.isGroup {
                            chatTitle.accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
                        } else {
                            Button { navigation.panel = .profile(peer) } label: { chatTitle }
                        }
                    }.plate(interactive: !peer.isGroup).frame(maxWidth: min(196, max(70, available))).offset(x: shift)
                        .accessibilityShowsLargeContentViewer { Text(peer.name) }
                        .accessibilityLabel(peer.name + "，" + expression.label)
                        .accessibilityIdentifier("identity")
                }
            }
            if showsPin, let pin = model.pinnedMessages.first {
                let id = model.thread
                let count = model.pinnedMessages.count
                HStack(spacing: 4) {
                    Button { model.reload(message: pin) } label: {
                        Label(model.history.messages.first { $0.id == pin }?.shortText ?? "置顶消息", systemImage: "pin.fill")
                            .lineLimit(1).font(.footnote).frame(maxWidth: .infinity, minHeight: 42, alignment: .leading)
                    }.accessibilityIdentifier("pinned-jump")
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

    private var shouldRecheckTail: Bool {
        !follow && endVisible && phase == .idle && !model.browsing && model.focus == nil &&
            !model.loadingOlder && !position.reloading && !model.listVisible && !restoringSlice
    }

    private var latestVisible: Bool {
        if !model.browsing, let target = model.focus, target.message == model.rows.last?.id { return false }
        return (model.browsing || (!follow && scrollBand?.away == true && !endVisible)) && !model.listVisible && actions == nil
    }

    private var jumpMotion: Animation? {
        reduced ? nil : .timingCurve(0.21, 0.76, 0.3, 1, duration: 0.36)
    }

    private var timeline: some View {
        let rows = model.rows
        let fullSlices = fullSliceIDs(in: rows)
        return ScrollViewReader { proxy in
            messageScroll(rows, fullSlices: fullSlices, proxy: proxy)
                .id(model.displayed.identity)
                .transition(reduced ? .identity :
                    .asymmetric(insertion: .opacity.combined(with: .offset(y: model.browsing ? -72 : 72)),
                                removal: .opacity.combined(with: .offset(y: model.browsing ? 72 : -72))))
                .animation(jumpMotion, value: model.displayed.identity)
                .overlay(alignment: .bottom) { latestButton(proxy) }
                .overlay(alignment: .top) {
                    if model.loadingOlder {
                        ProgressView().controlSize(.small).padding(8).plate().allowsHitTesting(false)
                    }
                }
                .overlay { empty }
                .onChange(of: fullSlices) { before, after in
                    handleSliceTransition(from: before, to: after, proxy: proxy)
                }
                // A disclosure changes content height, not the user's scroll intent.
                .onChange(of: navigation.workDisclosureID) {
                    actions = nil
                    guard (follow || atTail), !model.browsing, model.focus == nil, !model.loadingOlder,
                          phase != .interacting, phase != .decelerating else { return }
                    resumeFollowing()
                    withAnimation(reduced ? nil : MausMotion.panel) { proxy.scrollTo(tail, anchor: .bottom) }
                }
                // A lazy stack can overestimate its height after a long swipe. Trust
                // the visible tail once the last layout from the drag has settled.
                .task(id: shouldRecheckTail) {
                    guard shouldRecheckTail else { return }
                    #if os(iOS)
                    await position.nextFrame()
                    #else
                    await Task.yield()
                    #endif
                    if !Task.isCancelled && shouldRecheckTail { resumeFollowing() }
                }
                .onChange(of: navigation.resumeLatest) { toLatest(proxy) }
                .onChange(of: model.lastSendID) { _, id in
                    guard id != nil else { return }
                    if anchorsBottom { keepLatest(proxy) } else { toLatest(proxy) }
                }
                .onChange(of: model.history.lastID) {
                    if anchorsBottom { keepLatest(proxy) }
                    if !follow && !model.loading, let latest = model.history.messages.last, !latest.isMine,
                       latest.kind == "text" || latest.card != nil { pendingCount += 1 }
                }
                .onChange(of: model.displayed.revision) {
                    settleViewport(proxy)
                }
                .onChange(of: model.listVisible) { wasHidden, nowHidden in
                    if wasHidden && !nowHidden { settleViewport(proxy, force: true) }
                }
                .onChange(of: scenePhase) { _, active in
                    if active == .active && !model.listVisible { settleViewport(proxy) }
                }
                .onChange(of: draftFrame.height) { before, after in
                    if before == 0 && after > 0 { settleViewport(proxy, force: true) }
                }
                .onChange(of: showsPin) {
                    if anchorsBottom && phase == .idle { settleViewport(proxy) }
                }
                .task(id: model.focus?.id) {
                    guard let target = model.focus, target.thread == model.thread else { flash = nil; return }
                    follow = false
                    position.cancelFollowing()
                    position.release()
                    model.atBottom = false
                    await Task.yield()
                    guard !Task.isCancelled, model.focus == target else { return }
                    let rows = model.rows
                    let anchor: UnitPoint = rows.prefix(2).contains(where: { $0.id == target.message }) ? .top :
                        rows.suffix(2).contains(where: { $0.id == target.message }) ? .bottom : .center
                    let destination = !model.browsing && rows.last?.id == target.message ? tail : target.message
                    withAnimation(jumpMotion) { proxy.scrollTo(destination, anchor: destination == tail ? .bottom : anchor) }
                    withAnimation(reduced ? nil : MausMotion.message) { flash = target.message }
                    do { try await Task.sleep(for: .seconds(1.65)) } catch { return }
                    guard model.focus == target else { return }
                    withAnimation(reduced ? nil : MausMotion.menu) { flash = nil }
                    model.focus = nil
                    if !model.browsing && atTail && phase == .idle { resumeFollowing() }
                }
                .onDisappear {
                    sliceScrollTask?.cancel()
                    restoringSlice = false
                    position.loadingTask?.cancel()
                    position.cancelFollowing()
                    position.release()
                }
        }
    }

    private func scrollSlice(to id: String, anchor: UnitPoint, proxy: ScrollViewProxy) {
        sliceScrollTask?.cancel()
        position.cancelFollowing()
        follow = false
        model.atBottom = false
        endVisible = false
        scrollBand = nil
        restoringSlice = true
        sliceScrollTask = Task { @MainActor in
            defer { if !Task.isCancelled { restoringSlice = false } }
            #if os(iOS)
            await position.nextFrame()
            #else
            await Task.yield()
            #endif
            guard !Task.isCancelled else { return }
            var update = Transaction(animation: nil)
            update.disablesAnimations = true
            withTransaction(update) { proxy.scrollTo(id, anchor: anchor) }
            #if os(iOS)
            await position.nextFrame()
            #else
            await Task.yield()
            #endif
        }
    }

    private func handleSliceTransition(from before: Set<String>, to after: Set<String>, proxy: ScrollViewProxy) {
        let rows = model.rows
        let added = after.subtracting(before)
        let removed = before.subtracting(after)
        if !added.isEmpty {
            let ordered = rows.compactMap { added.contains($0.anchor) ? $0.anchor : nil }
            let primary = navigation.selectedPassage.flatMap { added.contains($0.id) ? $0.id : nil } ?? ordered.last ?? added.first
            for msgID in added {
                let tap = lastTappedSlice?.messageID == msgID ? lastTappedSlice : nil
                if tap != nil { lastTappedSlice = nil }
                let rowID = rows.first { $0.anchor == msgID }?.id
                let atLiveTail = !model.browsing && model.focus == nil &&
                    (follow || atTail || (tap?.isLast == true && rows.last?.anchor == msgID))
                if atLiveTail {
                    sliceReturns[msgID] = .tail
                    if msgID == primary {
                        sliceScrollTask?.cancel()
                        restoringSlice = false
                        resumeFollowing()
                        keepLatest(proxy)
                    }
                } else if let rowID {
                    let returnItem: SliceReturn
                    let entryY: CGFloat
                    if let tap {
                        let returnAnchor: UnitPoint = tap.isFirst ? .top : (tap.isLast ? .bottom : .center)
                        returnItem = .item(tap.itemID, returnAnchor)
                        entryY = tap.count > 1 ? CGFloat(tap.index) / CGFloat(tap.count - 1) : 0
                    } else if let selected = navigation.selectedPassage, selected.id == msgID {
                        returnItem = .item(rowID, .top)
                        let total = selected.text.utf16.count
                        entryY = (total > 0 && selected.initial.length < total)
                            ? min(1, max(0, CGFloat(selected.initial.location) / CGFloat(total))) : 1
                    } else {
                        returnItem = .item(rowID, .top)
                        entryY = 0
                    }
                    sliceReturns[msgID] = returnItem
                    if msgID == primary {
                        scrollSlice(to: rowID, anchor: UnitPoint(x: 0.5, y: entryY), proxy: proxy)
                    }
                }
            }
            return
        }
        guard !removed.isEmpty else { return }
        let destinations = removed.compactMap { sliceReturns.removeValue(forKey: $0) }
        guard let destination = destinations.last else { return }
        switch destination {
        case .tail:
            sliceScrollTask?.cancel()
            restoringSlice = false
            guard !model.browsing, model.focus == nil else { return }
            resumeFollowing()
            keepLatest(proxy)
        case let .item(id, anchor):
            guard rows.contains(where: { $0.id == id || id.hasPrefix($0.id + "#") }) else {
                sliceScrollTask?.cancel()
                restoringSlice = false
                return
            }
            scrollSlice(to: id, anchor: anchor, proxy: proxy)
        }
    }

    @ViewBuilder private var empty: some View {
        if model.displayed.messages.isEmpty && !model.working && model.pending.isEmpty && model.history.live.isEmpty {
            if model.loading || (model.status == .connecting && model.foreground) { ProgressView() }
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

    private func messageGap(before index: Int, in rows: [TimelineRow]) -> CGFloat {
        guard index > 0, case .message = rows[index - 1], case .message = rows[index] else { return 0 }
        return 12
    }

    private struct TimelineItem: Identifiable {
        let id: String
        let rowIndex: Int
        let row: TimelineRow
        let slice: MessageSlice?
        var isLead: Bool { slice?.first ?? true }
    }

    private func rawSlices(for message: Message) -> [Range<Int>] {
        guard !message.isMine, message.kind == "text", !message.id.hasPrefix("stream-"),
              message.card == nil, message.call == nil, message.routineRun == nil,
              message.goalRun == nil, message.failure == nil, message.chatLink == nil,
              message.helperIntro != true,
              let text = message.text, text.utf8.count > 3000 else { return [] }
        return MarkdownCache.slices(text)
    }

    private func fullSliceIDs(in rows: [TimelineRow]) -> Set<String> {
        let selected = navigation.selectedPassage?.id
        guard selected != nil || !sourceMessages.isEmpty else { return [] }
        var ids: Set<String> = []
        for row in rows {
            if case .message(let message) = row,
               (selected == message.id || sourceMessages.contains(message.id)),
               !rawSlices(for: message).isEmpty {
                ids.insert(message.id)
            }
        }
        return ids
    }

    private struct ScrollKey: Hashable {
        let fullSlices: Set<String>
        let populated: Bool
    }

    private func messageScroll(_ rows: [TimelineRow], fullSlices: Set<String>, proxy: ScrollViewProxy) -> some View {
        var items: [TimelineItem] = []
        items.reserveCapacity(rows.count)
        for (index, row) in rows.enumerated() {
            if case .message(let message) = row, !fullSlices.contains(message.id) {
                let ranges = rawSlices(for: message)
                if !ranges.isEmpty {
                    for (k, range) in ranges.enumerated() {
                        let id = k == 0 ? row.id : row.id + "#\(k)"
                        items.append(TimelineItem(id: id, rowIndex: index, row: row,
                                                  slice: MessageSlice(blocks: range, index: k, count: ranges.count)))
                    }
                    continue
                }
            }
            items.append(TimelineItem(id: row.id, rowIndex: index, row: row, slice: nil))
        }
        let space = coordinateSpace
        let topEdge = topVisibleEdge
        let bottomEdge = draftFrame.minY
        let canPage = model.displayed.hasMore
        let needsOffsets = ScrollBand.needsOffsets(following: anchorsBottom, phase: phase)
        let anchorIDs = position.anchorIDs(rows, hasMore: canPage)
        return ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                ForEach(items) { item in
                    if item.isLead {
                        let measure = anchorIDs.contains(item.row.anchor)
                        VStack(alignment: .leading, spacing: 12) {
                            switch item.row {
                            case .message(let message):
                                if model.unreadStart == message.id && !model.browsing { UnreadDivider() }
                                bubble(message, itemID: item.id, slice: item.slice)
                            case .work(let run):
                                WorkBlock(run: run)
                                    .background { if flash == item.row.id { RoundedRectangle(cornerRadius: 18).fill(Palette.accent.opacity(0.13)) } }
                            }
                        }
                        .padding(.top, messageGap(before: item.rowIndex, in: rows))
                        .onGeometryChange(for: CGRect?.self) { geometry in
                            measure ? geometry.frame(in: .named(space)) : nil
                        } action: { frame in
                            position.record(item.row.anchor, frame: frame)
                        }
                        .onAppear {
                            position.appear(item.row.anchor)
                            position.itemAppeared(item.id)
                            guard model.online, !model.listVisible, navigation.images.thread == model.thread else { return }
                            model.thumbnails.prefetch(navigation.images.near(item.row.anchor), using: model.server)
                        }
                        .onDisappear {
                            position.forget(item.row.anchor)
                            position.itemDisappeared(item.id)
                        }
                        .id(item.id)
                    } else if case .message(let message) = item.row {
                        bubble(message, itemID: item.id, slice: item.slice)
                            .onAppear { position.itemAppeared(item.id) }
                            .onDisappear { position.itemDisappeared(item.id) }
                            .id(item.id)
                    }
                }
                Color.clear.frame(height: model.browsing ? 54 : 5)
                    .padding(.top, rows.last.map { if case .work = $0 { CGFloat(0) } else { CGFloat(12) } } ?? 0)
                    // Lazy estimates can temporarily overstate the remaining distance after a work step expands.
                    .onGeometryChange(for: Bool.self) { geometry in
                        let end = geometry.frame(in: .named(space)).maxY
                        return TailVisibility.isVisible(tailMaxY: end, topEdge: topEdge, bottomEdge: bottomEdge)
                    } action: { endVisible = $0 }
                    .onAppear { tailAppearances += 1 }
                    .onDisappear {
                        tailAppearances = max(0, tailAppearances - 1)
                        if tailAppearances == 0 { endVisible = false }
                    }
                    .id(tail)
            }
            .padding(.horizontal, 12).padding(.top, showsToolbar ? 0 : 12)
            .environment(\.tableWidth, max(128, floor(width - 56)))
            #if os(iOS)
            .background(TimelineProbe(position: position))
            #endif
        }
        .contentShape(Rectangle())
        .onTapGesture {
            actions = nil
            if navigation.focusedComposer != nil { navigation.endComposerEditing() }
        }
        .scrollIndicators(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .defaultScrollAnchor(.bottom, for: .initialOffset)
        .defaultScrollAnchor(anchorsBottom ? .bottom : nil, for: .sizeChanges)
        .defaultScrollAnchor(.top, for: .alignment)
        .onChange(of: model.displayed.messages.first?.id) { position.positionAfterPrepend(rows, proxy: proxy) }
        .onChange(of: endVisible) {
            if !endVisible && anchorsBottom && phase == .idle { keepLatest(proxy) }
        }
        .onScrollGeometryChange(for: ScrollBand?.self) { geometry in
            needsOffsets ? ScrollBand(geometry, canPage: canPage) : nil
        } action: { previous, current in
            guard let current else { return }
            scrollBand = current
            if phase == .interacting || phase == .decelerating {
                follow = current.bottom && !model.browsing
                model.atBottom = follow
            }
            if phase == .idle && previous?.bottom == false && current.bottom && !model.browsing && model.focus == nil {
                resumeFollowing()
            }
            if current.bottom && follow { pendingCount = 0 }
            if current.nearTop { loadEarlier(proxy) }
        }
        .onScrollPhaseChange { previous, next, context in
            phase = next
            if next == .interacting {
                follow = false
                model.atBottom = false
                scrollBand = ScrollBand(context.geometry, canPage: canPage)
                actions = nil
                position.release()
                position.cancelFollowing()
                position.movedByHand = true
                if model.focus != nil { model.focus = nil }
                if scrollBand?.nearTop == true { loadEarlier(proxy) }
            }
            if next == .idle && (previous == .interacting || previous == .decelerating) {
                // With coalesced geometry updates, the last drag can end in the same band where it started.
                let settled = ScrollBand(context.geometry, canPage: canPage)
                scrollBand = settled
                if !settled.bottom && (!endVisible || settled.away) {
                    follow = false
                    model.atBottom = false
                    if settled.nearTop { loadEarlier(proxy) }
                    return
                }
            }
            if next == .idle && atTail && !model.browsing && model.focus == nil { resumeFollowing() }
            if next == .idle && anchorsBottom && !atTail { keepLatest(proxy) }
            if next == .idle && !position.hasVisibleItem { settleViewport(proxy) }
        }
        .transition(.identity)
        .id(ScrollKey(fullSlices: fullSlices, populated: !rows.isEmpty))
    }

    private func keepLatest(_ proxy: ScrollViewProxy, force: Bool = false) {
        position.pinTail(
            tail,
            proxy: proxy,
            force: force,
            ifFollowing: { anchorsBottom && phase == .idle && !model.listVisible && !restoringSlice && !model.rows.isEmpty },
            tailVisible: { endVisible },
            hasVisibleItems: { position.hasVisibleItem }
        )
    }

    private func settleViewport(_ proxy: ScrollViewProxy, force: Bool = false) {
        guard !model.rows.isEmpty, !model.listVisible, phase == .idle, !restoringSlice else { return }
        if anchorsBottom {
            keepLatest(proxy, force: force)
        } else if model.focus == nil, !model.loadingOlder, !position.reloading {
            position.recoverViewport(
                force: force,
                ifIdle: { !anchorsBottom && phase == .idle && !model.listVisible && model.focus == nil && !model.loadingOlder && !position.reloading && !restoringSlice && !model.rows.isEmpty },
                hasVisibleItems: { position.hasVisibleItem }
            )
        }
    }

    private func loadEarlier(_ proxy: ScrollViewProxy) {
        guard model.online, !model.listVisible, model.displayed.hasMore,
              !model.loading, !model.loadingOlder, model.focus == nil, !position.reloading,
              position.movedByHand, scrollBand?.nearTop == true,
              let before = model.displayed.messages.first?.id, position.requestedBefore != before else { return }
        position.reloading = true
        position.requestedBefore = before
        follow = false
        model.atBottom = false
        position.loadingTask = Task { @MainActor in
            defer {
                position.reloading = false
                position.loadingTask = nil
            }
            do {
                try await model.older {
                    await position.waitForRest { phase == .idle || model.listVisible }
                    guard !Task.isCancelled, !model.listVisible, !follow, model.focus == nil,
                          scrollBand?.nearTop == true else { return false }
                    position.hold(top: showsToolbar ? (showsPin ? 114 : 64) : 0,
                                  bottom: draftFrame.minY > 0 ? draftFrame.minY : timelineHeight,
                                  first: model.rows.first?.anchor ?? before)
                    return true
                }
                try Task.checkCancellation()
                if model.displayed.messages.first?.id == before { position.requestedBefore = nil }
                await position.restore(model.rows, proxy: proxy)
            } catch {
                position.requestedBefore = nil
                position.movedByHand = false
                if !Task.isCancelled { model.report(error) }
            }
        }
    }

    private func resumeFollowing() {
        follow = true
        model.atBottom = true
        pendingCount = 0
    }

    private func toLatest(_ proxy: ScrollViewProxy) {
        position.release()
        position.movedByHand = false
        let ticket = UUID()
        position.jumping = ticket
        model.showLatest()
        resumeFollowing()
        Task { @MainActor in
            await Task.yield()
            guard follow, !model.browsing, model.focus == nil, phase != .interacting, position.jumping == ticket else {
                if position.jumping == ticket { position.jumping = nil }
                return
            }
            withAnimation(jumpMotion) {
                proxy.scrollTo(tail, anchor: .bottom)
            } completion: {
                guard position.jumping == ticket else { return }
                position.jumping = nil
                keepLatest(proxy)
            }
        }
    }

    private func latestButton(_ proxy: ScrollViewProxy) -> some View {
        ZStack {
            if latestVisible {
                Button { toLatest(proxy) } label: {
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

    private func bubble(_ message: Message, itemID: String, slice: MessageSlice?) -> some View {
        let sent = !message.id.hasPrefix("local-") && !message.id.hasPrefix("stream-")
        let canRespond = sent && message.kind == "text"
        let sign: CGFloat = direction == .rightToLeft ? -1 : 1
        let dx = swipe.distance < 0 || swipe.message == message.id ? swipe.distance : 0
        let expanded = actions == itemID
        let space = coordinateSpace
        let compactRequest = message.card?.isOpen == true && timelineHeight < requestHeight
        let showSource = Binding(
            get: { sourceMessages.contains(message.id) },
            set: { if $0 { sourceMessages.insert(message.id) } else { sourceMessages.remove(message.id) } }
        )
        return MessageView(message: message, peer: peer, expanded: expanded, compactRequest: compactRequest,
                           highlighted: flash == message.rowID, slice: slice, showSource: showSource) {
            guard canRespond else { return }
            if !expanded {
                if let slice {
                    lastTappedSlice = SliceTap(messageID: message.id, itemID: itemID, index: slice.index, count: slice.count)
                } else {
                    lastTappedSlice = nil
                }
            }
            if !expanded && timelineHeight < 340 { navigation.focusedComposer = nil }
            withAnimation(reduced ? nil : MausMotion.menu) {
                actions = expanded ? nil : itemID
            }
        }
        .offset(x: sign * dx)
        .overlay(alignment: .trailing) {
            if (slice?.last ?? true) && swipe.distance < 0 {
                Text(verbatim: MessageStamp.string(message.at.date))
                    .font(.caption).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                    .foregroundStyle(Palette.inkTertiary)
                    .frame(width: MessageSwipe.timestampTravel - 12, alignment: .trailing)
                    .offset(x: sign * (MessageSwipe.timestampTravel + dx))
                    .opacity(min(1, -dx / 56))
                    .transition(reduced ? .opacity : .move(edge: .trailing).combined(with: .opacity))
            }
        }
        .overlay(alignment: .leading) {
            if (slice?.first ?? true) && swipe.message == message.id && dx > 0 {
                Image(systemName: "arrowshape.turn.up.left.fill")
                    .foregroundStyle(dx >= MessageSwipe.replyThreshold ? Palette.accentText : Palette.inkSecondary)
                    .opacity(min(1, dx / 54)).padding(.leading, 9)
            }
        }
        .modifier(MessagePan(space: space, accepts: { x, movement in
            sent && navigation.selectedPassage?.id != message.id && (canRespond || sign * movement.width < 0) && !navigation.dragging &&
                MessageSwipe.accepts(message, start: sign > 0 ? x : width - x, translation: movement)
        }, changed: { x, movement in
            let distance = sign * movement.width
            swipe.update(message, start: sign > 0 ? x : width - x,
                         translation: CGSize(width: canRespond ? distance : min(0, distance), height: movement.height))
        }, ended: { movement in
            let delta = CGSize(width: sign * movement.width, height: movement.height)
            if canRespond && !navigation.dragging && swipe.replies(to: message, ending: delta) {
                model.reply(to: message)
                navigation.focusedComposer = model.thread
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
                let distance = launch ? min(220, max(12, baseline - proxy.frame(in: .named("chat")).midY)) : 0
                return effect
                    .offset(y: distance)
                    .opacity(launch ? 0.55 : 1)
                    .scaleEffect(launch ? 0.96 : 1, anchor: .bottomTrailing)
            }
            .onAppear {
                guard launch else { return }
                withAnimation(.timingCurve(0.3, 0.15, 0.25, 1, duration: 0.24)) { landed = true }
            }
    }
}
