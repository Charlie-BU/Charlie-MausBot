import Foundation
import Network
import Observation

struct NetworkChanges {
    enum Link { case offline, wifi, cellular, other }

    private var previous: Link?

    mutating func needsReconnect(_ link: Link) -> Bool {
        defer { previous = link }
        return link != .offline && previous != nil && previous != link
    }
}

struct RefreshOrder {
    private var next = 0
    private var applied = 0

    mutating func begin() -> Int {
        next += 1
        return next
    }

    mutating func commit(_ ticket: Int) -> Bool {
        guard ticket > applied else { return false }
        applied = ticket
        return true
    }

    mutating func invalidate() { applied = next }
}

@MainActor @Observable
final class Workspace {
    enum Status: Equatable { case connecting, online, reconnecting, revoked }
    struct Focus: Equatable, Identifiable {
        let thread: String
        let message: String
        let id = UUID()
    }

    let server: Server
    @ObservationIgnored let thumbnails = Thumbnails()
    #if DEBUG || VERIFICATION
    var preview = false
    #endif
    var status: Status = .connecting
    var notice: String?
    var peers: [Peer] = []
    var queues: [String: [QueueEntry]] = [:]
    var selectedID: String?
    var thread = ""
    var history = Transcript()
    private(set) var window: Transcript?
    var browsing: Bool { window != nil }
    var displayed: Transcript { window ?? history }
    var listVisible = true
    var loading = false
    var loadingOlder = false
    var inbox: Inbox?
    var schedule: Schedule?
    var engines: Engines?
    var today: Today?
    var admin = false
    var companion = false
    var focus: Focus?
    var sending: Set<String> = []
    var updating: Set<String> = []
    var local = LocalState()
    private(set) var storageUnavailable = false
    var uploading: [String: Int] = [:]
    @ObservationIgnored var reservedImages: [String: ImageBudget] = [:]
    var lastSendID: String?
    var arrivedAt: Date?
    private var loadedThread: String?
    var foreground = false
    var atBottom = true
    var unreadStart: String?
    private var pendingBoundary: Bool = false
    private var lastReadOnOpen: String?
    var lastError: String?
    @ObservationIgnored let file: LocalFile?
    @ObservationIgnored private var routes: PhoneRoutes?
    @ObservationIgnored private var shuttingDown: Task<Void, Never>?
    @ObservationIgnored private var stream: Task<Void, Never>?
    @ObservationIgnored private var rosterJob: Task<Void, Never>?
    @ObservationIgnored private var historyJob: Task<Void, Never>?
    @ObservationIgnored private var saveJob: Task<Void, Never>?
    @ObservationIgnored private var extrasJob: Task<Void, Never>?
    @ObservationIgnored var rosterOrder = RefreshOrder()
    @ObservationIgnored var queueVersion = 0
    @ObservationIgnored private var restoringConversation = false
    @ObservationIgnored private var pageVersion = 0
    @ObservationIgnored private var requestedMessage: String?
    @ObservationIgnored private var streamVersion = 0
    @ObservationIgnored private var cursor: String?
    @ObservationIgnored private(set) var closed = false
    @ObservationIgnored private var marked: ReadTarget?

    init(server: Server, file: LocalFile?) {
        self.server = server
        self.routes = server.connection.routes
        self.companion = !server.connection.token.hasPrefix("omb_sess_") && !server.connection.token.isEmpty
        self.file = file
        restoreLocal()
    }

    func restoreLocal() {
        guard !closed, status != .revoked, let file else { return }
        do {
            local = try file.load()
            storageUnavailable = false
            peers = local.peers
            if local.resumeOnLaunch, let id = local.activeThread, !id.isEmpty, let owner = resumableOwner(for: id) {
                _ = select(owner, destination: id)
                restoringConversation = true
            }
        } catch {
            storageUnavailable = true
        }
    }

    private func resumableOwner(for id: String) -> Peer? {
        peers.first { peer in
            peer.hidden != true && peer.sidebarHidden != true &&
                peer.ownsThread(id) && peer.thread(id)?.archivedAt == nil
        }
    }

    var selected: Peer? { peers.first { $0.id == selectedID } }
    var currentTask: Conversation? { selected?.thread(thread) }
    var working: Bool {
        if history.turnID != nil || !history.live.isEmpty || history.messages.contains(where: { $0.goalRun?.running == true }) { return true }
        guard let peer = selected else { return false }
        if thread == peer.threadId { return peer.busy == true || peer.working == true || peer.busyBotId != nil || currentTask?.isWorking == true }
        return currentTask?.isWorking == true
    }
    var draft: Draft {
        get { local.drafts[thread] ?? Draft() }
        set { setDraft(newValue, in: thread) }
    }

    func setDraft(_ draft: Draft, in id: String) {
        guard !closed, !storageUnavailable, !id.isEmpty else { return }
        local.drafts[id] = draft == Draft() ? nil : draft
        scheduleSave()
    }

    var pending: [Outgoing] { local.pending.filter { $0.thread == thread } }
    var queue: [QueueEntry] { queues[thread] ?? [] }
    var online: Bool { status == .online && !closed }
    var hasLiveServer: Bool {
        #if DEBUG || VERIFICATION
        if preview { return false }
        #endif
        return online
    }

    var canSend: Bool {
        guard online, let selected, draft.ready, (uploading[thread] ?? 0) == 0,
              !updating.contains("model"), !updating.contains("version") else { return false }
        if let goal = draft.goal(for: selected) { return !goal.isEmpty && !working }
        return true
    }
    var rows: [TimelineRow] {
        if let window { return TimelineRow.group(window.messages) }
        return TimelineRow.group(history.messages + pending.map(\.optimistic) + history.live)
    }

    func report(_ error: Error) {
        if closed || error is CancellationError || (error as? URLError)?.code == .cancelled { return }
        let removed: Bool
        if case ClientError.server(401, _) = error { removed = true }
        else { removed = (error as? LinkFailure) == .removed }
        if removed || (error as? LinkFailure)?.requiresPairing == true {
            status = .revoked
            suspend()
            closed = true
            if removed { try? file?.clear() }
            local = LocalState()
            peers = []
            history = Transcript()
            window = nil
            selectedID = nil
            listVisible = true
        }
        notice = error.localizedDescription
    }

    func perform(_ key: String, operation: () async throws -> Void) async {
        guard !closed, updating.insert(key).inserted else { return }
        defer { updating.remove(key) }
        do { try await operation() }
        catch { report(error) }
    }

    private func snapshot() -> LocalState {
        local.peers = peers
        local.activeThread = local.resumeOnLaunch && !listVisible && selected != nil ? thread : nil
        if !thread.isEmpty && (loadedThread == thread || !history.messages.isEmpty) {
            local.recentThread = thread
            local.recentMessages = Array(history.messages.suffix(60))
        }
        return local
    }

    private func saveFailed() { notice = "草稿未能保存，请检查设备空间或解锁后重试。" }

    @discardableResult func save() -> Bool {
        saveJob?.cancel()
        guard !storageUnavailable else { return false }
        guard !closed, status != .revoked, let file else { return !closed }
        do { try file.write(snapshot()); return true }
        catch { saveFailed(); return false }
    }

    func scheduleSave() {
        guard let file, !storageUnavailable, !closed, status != .revoked else { return }
        saveJob?.cancel()
        saveJob = Task { [weak self] in
            do {
                try await Task.sleep(for: .milliseconds(350))
                guard let self else { return }
                let current = snapshot()
                let data = try await Task.detached(priority: .utility) {
                    try JSONEncoder().encode(current)
                }.value
                try Task.checkCancellation()
                guard !closed, status != .revoked else { return }
                try file.commit(data)
            } catch {
                if !Task.isCancelled { self?.saveFailed() }
            }
        }
    }

    func suspend() {
        foreground = false
        thumbnails.clear()
        if status != .revoked { status = .connecting }
        if routes != nil {
            let remote = server
            let previous = shuttingDown
            shuttingDown = Task { await previous?.value; await remote.disconnect() }
        }
        streamVersion += 1
        rosterOrder.invalidate()
        pageVersion += 1
        historyJob?.cancel()
        historyJob = nil
        requestedMessage = nil
        loading = false
        loadingOlder = false
        stream?.cancel()
        stream = nil
        rosterJob?.cancel()
        rosterJob = nil
        extrasJob?.cancel()
        extrasJob = nil
        save()
    }

    func close() throws {
        suspend()
        closed = true
        if server.connection.token.hasPrefix("omb_sess_") {
            let remote = server
            let wait = shuttingDown
            Task {
                await wait?.value
                try? await remote.change("auth/logout")
                await remote.disconnect()
            }
        }
        try file?.clear()
    }

    func observeNetwork() async {
        guard file != nil else { return }
        let monitor = NWPathMonitor()
        defer { monitor.cancel() }
        var changes = NetworkChanges()
        for await path in monitor {
            guard !closed, !Task.isCancelled else { return }
            let link: NetworkChanges.Link
            if path.status != .satisfied { link = .offline }
            else if path.usesInterfaceType(.wifi) { link = .wifi }
            else if path.usesInterfaceType(.cellular) { link = .cellular }
            else { link = .other }
            if changes.needsReconnect(link) { reconnect() }
        }
    }

    func reconnect() {
        guard foreground, !closed, status != .revoked else { return }
        suspend()
        connect()
    }

    func connect() {
        guard !closed, status != .revoked, stream == nil else { return }
        if storageUnavailable {
            restoreLocal()
            guard !storageUnavailable else { return }
        }
        foreground = true
        streamVersion += 1
        let generation = streamVersion
        status = .connecting
        stream = Task { [weak self] in
            guard let self else { return }
            await shuttingDown?.value
            var delay = 1
            while !Task.isCancelled && generation == streamVersion {
                do {
                    try await server.listen(since: cursor) { [weak self] event, id in
                        guard let self, generation == self.streamVersion else { throw CancellationError() }
                        if event.kind == "hello" {
                            let gap = event.resumed == false || self.cursor == nil
                            if self.routes != nil {
                                let report: EndpointReport = try await self.server.get("companion/endpoints")
                                guard generation == self.streamVersion else { throw CancellationError() }
                                try await self.adopt(report)
                            }
                            if gap && (self.cursor != nil || self.working) { self.history.gap() }
                            // Backgrounding can cancel a deferred roster fetch after the event cursor advances.
                            try await self.refresh()
                            guard generation == self.streamVersion else { throw CancellationError() }
                            if !self.thread.isEmpty && (gap || self.loadedThread != self.thread || self.history.messages.isEmpty) {
                                try await self.loadPage()
                            }
                            guard generation == self.streamVersion else { throw CancellationError() }
                            if gap { self.cursor = event.cursor ?? id }
                            self.status = .online
                            if !self.thread.isEmpty && self.loadedThread != self.thread && !self.loading { self.reload() }
                            self.lastError = nil
                            self.refreshExtras()
                        } else {
                            if let report = event.report { try await self.adopt(report) }
                            self.consume(event)
                            if let id, !id.isEmpty { self.cursor = id }
                        }
                    }
                } catch {
                    guard !Task.isCancelled, generation == streamVersion else { return }
                    if case ClientError.server(401, _) = error { report(error); return }
                    if (error as? LinkFailure)?.requiresPairing == true { report(error); return }
                    if status == .online { delay = 1 }
                    if case ClientError.invalidResponse = error { cursor = nil }
                    status = .reconnecting
                    lastError = error.localizedDescription
                    try? await Task.sleep(for: .seconds(delay))
                    delay = min(20, delay * 2)
                }
            }
        }
    }

    private func adopt(_ report: EndpointReport) async throws {
        guard var changed = routes, !closed else { return }
        var saved = server.connection
        try changed.refresh(identity: report.e2e, endpoints: report.endpoints, hosts: report.hosts, origin: saved.origin)
        guard changed != routes else { return }
        saved.routes = changed
        if file != nil { try CredentialStore.save(saved) }
        routes = changed
        try await server.updateRoutes(changed)
    }

    private func replaceBotQueues(_ snapshot: [String: [QueueEntry]]) {
        // /bots and bot.queued only describe direct conversations. Room receipts come from the send itself.
        var updated = snapshot
        let rooms = peers.filter(\.isGroup)
        for (id, entries) in queues where !entries.isEmpty && rooms.contains(where: { $0.ownsThread(id) }) {
            updated[id] = entries
        }
        queues = updated
    }

    func refresh() async throws {
        #if DEBUG || VERIFICATION
        if preview { return }
        #endif
        let ticket = rosterOrder.begin()
        let queueSnapshot = queueVersion
        let fleet = try await server.fleet()
        try Task.checkCancellation()
        guard !closed, rosterOrder.commit(ticket) else { return }
        peers = (fleet.bots + (fleet.groups ?? [])).filter { $0.hidden != true }
        if queueSnapshot == queueVersion { replaceBotQueues(fleet.botQueuedMessages ?? [:]) }
        if let recent = local.recentThread, !peers.contains(where: { $0.ownsThread(recent) }) {
            local.recentThread = nil
            local.recentMessages = []
        }
        let missing = restoringConversation && resumableOwner(for: thread)?.id != selectedID
        restoringConversation = false
        if selectedID != nil, selected?.ownsThread(thread) != true || missing {
            pageVersion += 1
            historyJob?.cancel()
            historyJob = nil
            loadedThread = nil
            requestedMessage = nil
            focus = nil
            window = nil
            loading = false
            loadingOlder = false
            selectedID = nil
            thread = ""
            history = Transcript()
            listVisible = true
        }
        scheduleSave()
    }

    func refreshExtras() {
        extrasJob?.cancel()
        extrasJob = Task { [weak self] in
            guard let self else { return }
            let sidecar = companion
            async let news: Inbox? = sidecar ? nil : try? server.get("inbox")
            async let plans: Schedule? = try? server.get("routines")
            let midnight = Calendar.current.startOfDay(for: Date()).timeIntervalSince1970
            async let overview: Today? = sidecar ? nil : try? server.get("today", ["since": String(Int(midnight * 1000))])
            let session: SessionInfo? = sidecar ? nil : try? await server.get("auth/session")
            let manager = session?.scopes?.contains("admin") == true
            let options: Engines? = manager || sidecar ? try? await server.get("instances") : nil
            let result = await (news, plans, options, overview)
            guard !Task.isCancelled, !closed else { return }
            (inbox, schedule, engines, today) = result
            admin = manager
        }
    }

    private func requestRoster() {
        guard rosterJob == nil else { return }
        rosterJob = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(250))
            guard let self, !Task.isCancelled else { return }
            rosterJob = nil
            do { try await refresh() } catch { report(error) }
        }
    }

    private func consume(_ frame: Event) {
        switch frame.kind {
        case "message", "message.patch":
            guard let id = frame.threadId, let message = frame.message else { return }
            accept(message, in: id, patch: frame.kind == "message.patch")
            if message.card != nil { refreshExtras() }
        case "runtime":
            guard let change = frame.event, change.threadId == thread else { return }
            let sender = change.botId.flatMap { id in peers.first { $0.id == id } }
            history.apply(change, sender: sender)
        case "thread":
            if frame.threadId == thread {
                window = nil
                focus = nil
                loadedThread = nil
                reload(message: requestedMessage, force: true)
            }
        case "bot.queued":
            if let queues = frame.queues {
                queueVersion += 1
                replaceBotQueues(queues)
            }
        case "bot", "bot.deleted", "group", "group.deleted", "groups.order", "sections":
            requestRoster()
        case "notify", "notifications.read", "inbox", "routine", "routine.run", "routine.deleted", "config":
            refreshExtras()
        default: break
        }
    }

    private func select(_ peer: Peer, destination: String) -> Bool {
        let changed = thread != destination
        listVisible = false
        selectedID = peer.id
        if changed {
            pageVersion += 1
            historyJob?.cancel()
            historyJob = nil
            requestedMessage = nil
            loading = false
            thread = destination
            lastSendID = nil
            unreadStart = nil
            pendingBoundary = false
            lastReadOnOpen = nil
            arrivedAt = nil
            loadedThread = nil
            window = nil
            marked = nil
            focus = nil
            history = Transcript()
            loadingOlder = false
            atBottom = true
            if local.recentThread == thread {
                history.replace(Page(messages: local.recentMessages, hasMore: true))
            }
        }
        return changed
    }

    @discardableResult
    func open(_ peer: Peer, thread requested: String? = nil, message: String? = nil) -> Bool {
        guard !closed else { return false }
        guard let current = peers.first(where: { $0.id == peer.id }), current.ownsThread(requested ?? current.threadId) else {
            notice = "未找到对应的对话，请刷新列表。"
            return false
        }
        let destination = requested ?? current.threadId
        restoringConversation = false
        let changed = select(current, destination: destination)
        #if DEBUG || VERIFICATION
        if preview && changed { history.replace(Showcase.page(destination)) }
        #endif
        if !hasLiveServer {
            if let message, let row = rows.first(where: { $0.contains(message) }) {
                atBottom = false
                focus = Focus(thread: thread, message: row.id)
            }
            return true
        }
        if message != nil { atBottom = false }
        if changed || message != nil || history.messages.isEmpty { reload(message: message, force: changed) }
        return true
    }

    func reload(message: String? = nil, force: Bool = false) {
        if !force, let message, let row = rows.first(where: { $0.contains(message) }) {
            if requestedMessage != nil {
                historyJob?.cancel()
                requestedMessage = nil
            }
            atBottom = false
            focus = Focus(thread: thread, message: row.id)
            return
        }
        historyJob?.cancel()
        requestedMessage = message
        historyJob = Task { [weak self] in
            guard let self else { return }
            defer { if !Task.isCancelled { requestedMessage = nil } }
            do { try await loadPage(message: message) }
            catch { if !Task.isCancelled { report(error) } }
        }
    }

    func loadPage(message: String? = nil) async throws {
        try Task.checkCancellation()
        let id = thread
        guard !id.isEmpty, !closed else { return }
        pageVersion += 1
        let version = pageVersion
        let before = history.messages
        loading = true
        loadingOlder = false
        if message != nil { atBottom = false }
        defer { if version == pageVersion { loading = false } }
        let page = try await server.history(id)
        guard version == pageVersion, id == thread, !closed else { return }
        try Task.checkCancellation()
        history.replace(page, preservingChangesSince: before)
        if loadedThread != id, let peer = selected {
            let task = peer.thread(id)
            if task?.routineRunId == nil && (task?.unread ?? (peer.threadId == id && peer.unread == true)) {
                lastReadOnOpen = task?.lastReadMessageId ?? (peer.threadId == id ? peer.lastReadMessageId : nil)
                pendingBoundary = true
            }
        }
        locateBoundary()
        loadedThread = id
        reconcile(page.messages, in: id)
        scheduleSave()
        guard let message else { return }
        if history.messages.contains(where: { $0.id == message }) {
            window = nil
        } else {
            do {
                let slice = try await server.history(id, around: message)
                try Task.checkCancellation()
                guard version == pageVersion, id == thread, !closed else { return }
                guard slice.messages.contains(where: { $0.id == message }) else { throw ClientError.server(404, "") }
                var earlier = Transcript()
                earlier.replace(slice)
                window = earlier
                if reconcile(slice.messages, in: id) { scheduleSave() }
            } catch ClientError.server(404, _) {
                if version == pageVersion && id == thread { notice = "这条消息已移除或在其他版本中。" }
                return
            }
        }
        if let row = rows.first(where: { $0.contains(message) }) {
            focus = Focus(thread: id, message: row.id)
        }
    }

    private func locateBoundary() {
        guard pendingBoundary else { return }
        unreadStart = Message.unreadBoundary(in: history.messages, after: lastReadOnOpen)
        pendingBoundary = history.hasMore && unreadStart == nil
    }

    func older() async throws {
        guard displayed.hasMore, !loadingOlder, !loading, let before = displayed.messages.first?.id else { return }
        let id = thread
        let version = pageVersion
        let earlier = browsing
        loadingOlder = true
        defer { if id == thread && version == pageVersion { loadingOlder = false } }
        let page = try await server.history(id, before: before)
        try Task.checkCancellation()
        guard id == thread, pageVersion == version, !closed, browsing == earlier else { return }
        if earlier { window?.prepend(page) }
        else { history.prepend(page); locateBoundary() }
        if reconcile(page.messages, in: id) { scheduleSave() }
    }

    func showLatest() {
        window = nil
        focus = nil
        atBottom = true
    }

    struct ReadTarget: Equatable {
        let thread: String
        let last: String
    }

    func readTarget(visible: Bool) -> ReadTarget? {
        guard visible, foreground, online, !closed, !listVisible, !loading, loadedThread == thread,
              !browsing, focus == nil, atBottom, let newest = history.lastID else { return nil }
        return ReadTarget(thread: thread, last: newest)
    }

    func markRead(_ target: ReadTarget) async {
        guard !Task.isCancelled, readTarget(visible: true) == target, marked != target, let peer = selected else { return }
        do {
            try await server.change(peer.route + "/read", ["threadId": target.thread])
            if thread == target.thread { marked = target }
        } catch { report(error) }
    }

    @discardableResult
    private func reconcile(_ messages: [Message], in id: String, live: Bool = false) -> Bool {
        if live || queues[id]?.isEmpty == false {
            let delivered = Set(messages.compactMap(\.queueId))
            if !delivered.isEmpty {
                queueVersion += 1
                queues[id]?.removeAll { delivered.contains($0.id) }
            }
        }
        return local.accept(messages, in: id)
    }

    func accept(_ message: Message, in id: String, patch: Bool = false) {
        guard !closed else { return }
        reconcile([message], in: id, live: true)
        if thread == id {
            history.upsert(message, patch: patch)
            window?.upsert(message, patch: true)
        }
        scheduleSave()
    }

    func send() {
        guard canSend, let peer = selected else { return }
        if browsing { showLatest() }
        let item = Outgoing(peer: peer, thread: thread, draft: draft)
        #if DEBUG || VERIFICATION
        if preview { Showcase.send(item, in: self); return }
        #endif
        local.pending.append(item)
        draft = Draft()
        guard save() else {
            local.pending.removeAll { $0.id == item.id }
            draft = item.draft
            return
        }
        lastSendID = item.id
        arrivedAt = Date()
        deliver(item)
    }

    func acknowledge(_ receipt: Receipt, for item: Outgoing) throws {
        guard !closed, receipt.threadId == nil || receipt.threadId == item.thread else {
            throw ClientError.invalidResponse
        }
        if let saved = receipt.message {
            if local.pending.contains(item) { accept(saved, in: item.thread) }
            if item.draft.editID != nil && item.thread == thread { reload() }
        } else if receipt.queued == true, let key = receipt.queueId?.nonempty {
            guard let index = local.pending.firstIndex(of: item) else { return }
            local.pending.remove(at: index)
            guard queues[item.thread]?.contains(where: { $0.id == key }) != true else { return }
            if item.route.hasPrefix("groups/") {
                guard peers.contains(where: { $0.route == item.route && $0.ownsThread(item.thread) }) else { return }
                let entry = QueueEntry(queueId: key, text: item.draft.text, sendId: item.id)
                queues[item.thread, default: []].append(entry)
            } else if online {
                // A late POST may describe a message already cancelled on another device.
                requestRoster()
            }
        } else { throw ClientError.invalidResponse }
    }

    func deliver(_ item: Outgoing) {
        guard online, local.pending.contains(item), sending.insert(item.id).inserted else { return }
        Task {
            defer { sending.remove(item.id); scheduleSave() }
            do {
                let receipt = try await item.send(using: server)
                try acknowledge(receipt, for: item)
            } catch {
                if local.pending.contains(item) {
                    if item.thread == thread { try? await loadPage() }
                    if local.pending.contains(item) { report(error) }
                }
            }
        }
    }

    func stop() async {
        #if DEBUG || VERIFICATION
        if preview { Showcase.finish(in: self, cancelled: true); return }
        #endif
        guard let peer = selected else { return }
        let id = thread
        let turn = history.turnID
        await perform("stop-" + id) {
            var fields = ["threadId": id]
            if !peer.isGroup { fields["turnId"] = turn }
            try await server.change(peer.route + "/interrupt", fields)
            if id == thread { reload() }
        }
    }
}
