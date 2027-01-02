import Foundation
import Network
import Observation
#if os(iOS)
import UIKit
#endif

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
        var source: String?
        let id = UUID()
    }

    let server: Server
    let phoneBridge: PhoneBridge
    @ObservationIgnored let thumbnails: Thumbnails
    @ObservationIgnored let documents: UploadPreviews
    #if DEBUG || VERIFICATION
    var preview = false
    #endif
    var status: Status = .connecting
    var notice: String?
    var liveLine: LiveLine?
    var incomingAlert: MessageAlert?
    @ObservationIgnored var readingLatest = false
    @ObservationIgnored var alertHistory = AlertHistory()
    var peers: [Peer] = []
    var sections: [String] = []
    var oneShots = Set<String>()
    var queues: [String: [QueueEntry]] = [:]
    private(set) var previousChats: [Workspace] = []
    private(set) var linkedTitle: String?
    var selectedID: String?
    var thread = ""
    var history = Transcript()
    private(set) var window: Transcript?
    var browsing: Bool { window != nil }
    var displayed: Transcript { window ?? history }
    var listVisible = true {
        didSet {
            guard listVisible != oldValue else { return }
            navigationVersion += 1
            if listVisible { restoringConversation = false }
            updateVisibleThread()
        }
    }
    var loading = false
    var loadingOlder = false
    var inbox: Inbox?
    var engines: Engines?
    var modelSessions = [String: ModelSession]()
    @ObservationIgnored var engineOrder = RefreshOrder()
    var authoringEnabled = true
    func supportsLearn(_ peer: Peer) -> Bool {
        guard authoringEnabled else { return false }
        let ids = peer.isGroup ? peers.filter { peer.memberIds?.contains($0.id) == true }.compactMap { $0.modelSelection?.instanceId } :
            [peer.modelSelection?.instanceId].compactMap { $0 }
        return engines?.instances.contains { ids.contains($0.instanceId) && $0.capabilities?.agentsMcp == true } == true
    }
    var admin = false
    var pairingCodes = true
    var cloudHome = false
    var companion = false
    var focus: Focus?
    private var revealedMessage: String?
    var sending: Set<String> = []
    var updating: Set<String> = []
    var local = LocalState()
    private(set) var storageUnavailable = false
    var uploading: [String: Int] = [:]
    var preparingUploads: [String: Int] = [:]
    @ObservationIgnored var uploadTasks: [String: Task<Void, Never>] = [:]
    @ObservationIgnored var uploadBackoff: Set<String> = []
    @ObservationIgnored var stagedUploadData: [String: Data] = [:]
    @ObservationIgnored var uploadedOrder: [String: [String: Int]] = [:]
    @ObservationIgnored var uploadSequence = 0
    #if os(iOS)
    @ObservationIgnored var backgroundUploadTask: UIBackgroundTaskIdentifier = .invalid
    #endif
    var lastSendID: String?
    var arrivedAt: Date?
    private var loadedThread: String?
    @ObservationIgnored private var cacheUnverified = false
    var foreground = false
    var atBottom = true
    var unreadStart: String?
    private var pendingBoundary: Bool = false
    private var lastReadOnOpen: String?
    private var openedUnreadThread: String?
    var lastError: String?
    @ObservationIgnored let file: LocalFile?
    @ObservationIgnored private var routes: PhoneRoutes?
    @ObservationIgnored private var shuttingDown: Task<Void, Never>?
    @ObservationIgnored private var stream: Task<Void, Never>?
    @ObservationIgnored private var rosterJob: Task<Void, Never>?
    @ObservationIgnored private var historyJob: Task<Void, Never>?
    @ObservationIgnored private var saveJob: Task<Void, Never>?
    private enum Extra { case inbox, routines, settings }
    @ObservationIgnored private var extrasJob: Task<Void, Never>?
    @ObservationIgnored private var pendingExtras = Set<Extra>()
    @ObservationIgnored private var inboxOrder = RefreshOrder()
    @ObservationIgnored var rosterOrder = RefreshOrder()
    @ObservationIgnored var queueVersion = 0
    @ObservationIgnored private var restoringConversation = false
    @ObservationIgnored private var navigationVersion = 0
    @ObservationIgnored private var pageVersion = 0
    @ObservationIgnored private var requestedMessage: String?
    @ObservationIgnored private var streamVersion = 0
    @ObservationIgnored private var cursor: String?
    @ObservationIgnored private(set) var closed = false
    @ObservationIgnored private var marked: ReadTarget?
    @ObservationIgnored var pendingReads: Set<String> = []
    @ObservationIgnored private var syncedThreads: Set<String> = []

    init(server: Server, file: LocalFile?, initial: Result<LocalState, Error>? = nil,
         alarmScheduler: (any PhoneAlarmScheduler)? = nil,
         photoBackend: (any PhonePhotoBackend)? = nil) {
        self.server = server
        let ledgerURL = file == nil ? nil : URL.applicationSupportDirectory.appending(path: "phone-alarms.json")
        let shortcutsURL = file == nil ? nil : URL.applicationSupportDirectory.appending(path: "phone-shortcuts.json")
        self.phoneBridge = PhoneBridge(
            ledgerURL: ledgerURL,
            shortcutsURL: shortcutsURL,
            alarmScheduler: alarmScheduler,
            photoBackend: photoBackend
        )
        self.thumbnails = Thumbnails(connection: server.connection)
        self.documents = UploadPreviews(connection: server.connection)
        self.routes = server.connection.routes
        self.companion = !server.connection.token.hasPrefix("omb_sess_") && !server.connection.token.isEmpty
        self.file = file
        restoreLocal(initial)
        phoneBridge.bind(to: self)
    }

    private init(pausing source: Workspace) {
        server = source.server
        phoneBridge = source.phoneBridge
        thumbnails = source.thumbnails
        documents = source.documents
        file = nil
        peers = source.peers
        selectedID = source.selectedID
        thread = source.thread
        linkedTitle = source.linkedTitle
        history = source.history
        window = source.window
        loadedThread = source.loadedThread
        cacheUnverified = source.cacheUnverified
        revealedMessage = source.revealedMessage
        unreadStart = source.unreadStart
        atBottom = source.atBottom
        oneShots = source.oneShots
        local = source.local
        queues = source.queues
        engines = source.engines
        listVisible = false
        status = source.status
        #if DEBUG || VERIFICATION
        preview = source.preview
        #endif
    }

    var linkedPath: [String] {
        guard !previousChats.isEmpty else { return [] }
        return previousChats.dropFirst().map(\.thread) + [thread]
    }

    func follow(_ link: Message.ChatLink) async {
        let origin = thread
        guard !closed, !listVisible, !origin.isEmpty else { return }
        func owner() -> Peer? {
            peers.first { peer in
                if let target = link.thread { return peer.ownsThread(target) }
                return peer.isGroup && peer.id == link.owner
            }
        }
        if owner() == nil && hasLiveServer {
            let version = navigationVersion
            do { try await refresh() } catch { report(error); return }
            guard version == navigationVersion else { return }
        }
        guard !closed, !listVisible, origin == thread, !Task.isCancelled else { return }
        guard let peer = owner() else { notice = "对话已移除或当前账号无法查看。"; return }
        let destination = link.thread ?? peer.primaryThread
        guard destination != origin else { notice = "已在这段对话中。"; return }
        if let index = previousChats.firstIndex(where: { $0.thread == destination }) {
            returnToChat(at: index)
            return
        }
        previousChats.append(Workspace(pausing: self))
        linkedTitle = peer.thread(destination)?.title?.nonempty ?? link.title
        openConversation(peer, destination: destination, message: nil)
    }

    func returnToChat(at depth: Int) {
        guard !closed, previousChats.indices.contains(depth) else { return }
        let source = previousChats[depth]
        previousChats.removeSubrange(depth...)
        guard let peer = peers.first(where: { $0.id == source.selectedID && $0.ownsThread(source.thread) }) else {
            previousChats.removeAll()
            linkedTitle = nil
            listVisible = true
            notice = "原对话已移除。"
            return
        }
        linkedTitle = source.linkedTitle
        _ = select(peer, destination: source.thread)
        history = source.history
        window = source.window
        loadedThread = source.loadedThread
        cacheUnverified = source.cacheUnverified
        revealedMessage = source.revealedMessage
        unreadStart = source.unreadStart
        atBottom = source.atBottom
        if loadedThread != thread && hasLiveServer { reload(force: true) }
    }

    func restoreLocal(_ initial: Result<LocalState, Error>? = nil) {
        guard !closed, status != .revoked, let file else { return }
        do {
            local = try initial?.get() ?? file.load()
            storageUnavailable = false
            peers = local.peers
            pruneOrphanUploads()
            if let id = local.activeThread, !id.isEmpty, let owner = resumableOwner(for: id) {
                _ = select(owner, destination: id)
                restoringConversation = true
            }
        } catch {
            storageUnavailable = true
        }
    }

    private func resumableOwner(for id: String) -> Peer? {
        peers.first { peer in
            peer.canResume && peer.primaryThread == id
        }
    }

    var selected: Peer? { peers.first { $0.id == selectedID } }
    var currentTask: Conversation? { selected?.thread(thread) }
    private var rosterStart: Double? {
        if let task = currentTask, let start = task.turnStartedAt { return start }
        guard let peer = selected, peer.threadId == thread, peer.isGroup || currentTask == nil else { return nil }
        return peer.turnStartedAt
    }
    private var rosterTurnFinished: Bool {
        history.completion?.covers(start: rosterStart, speaker: currentTask?.busyBotId ?? selected?.busyBotId) == true
    }
    var workStartedAt: Double? {
        guard working else { return nil }
        if !rosterTurnFinished, let start = rosterStart { return start }
        return history.observedTurnStart ?? history.activeGoalAt ?? history.live.first?.at
    }
    var working: Bool {
        if history.streaming || history.activeGoalAt != nil { return true }
        guard let peer = selected else { return false }
        let task = currentTask
        // Peer busy is an aggregate across every thread, including off-screen collaborations.
        let busy = task?.isWorking ?? (peer.tasks?.isEmpty != false && thread == peer.threadId && peer.active)
        return busy && !rosterTurnFinished
    }
    var draft: Draft {
        get { local.drafts[thread] ?? Draft() }
        set { setDraft(newValue, in: thread) }
    }

    func setDraft(_ draft: Draft, in id: String) {
        guard !closed, !storageUnavailable, !id.isEmpty else { return }
        local.drafts[id] = draft == Draft() ? nil : draft
        if draft.files.isEmpty {
            uploadedOrder.removeValue(forKey: id)
        } else if var orderMap = uploadedOrder[id] {
            let activePaths = Set(draft.files.map(\.path))
            orderMap = orderMap.filter { activePaths.contains($0.key) }
            uploadedOrder[id] = orderMap.isEmpty ? nil : orderMap
        }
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
              pendingUploads(in: thread).isEmpty,
              !updating.contains("model"), !updating.contains("version") else { return false }
        if draft.editorMode == "/learn" {
            return supportsLearn(selected) && draft.editID == nil && draft.replyID == nil && selected.dm != true &&
                !String(draft.text.dropFirst(6)).trimmed.isEmpty
        }
        if let goal = draft.goal(for: selected) { return !goal.isEmpty && !working }
        return true
    }
    @ObservationIgnored private var timeline = TimelineIndex()
    var rows: [TimelineRow] {
        let snapshot = displayed
        return timeline.rows(snapshot, pending: browsing ? [] : pending, busy: !browsing && working,
                             focus: revealedMessage, hidden: oneShots)
    }

    func report(_ error: Error) {
        if closed || error is CancellationError || (error as? URLError)?.code == .cancelled { return }
        let removed: Bool
        if case ClientError.server(401, _) = error { removed = true }
        else { removed = (error as? LinkFailure) == .removed }
        if removed || (error as? LinkFailure)?.requiresPairing == true {
            status = .revoked
            cancelAllUploads(eraseDisk: true)
            suspend()
            closed = true
            thumbnails.erase()
            Task { [documents] in await documents.erase() }
            if removed { try? file?.clear() }
            syncedThreads.removeAll()
            cacheUnverified = false
            local = LocalState()
            peers = []
            previousChats.removeAll()
            linkedTitle = nil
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

    private var resumableThread: String? {
        let root = previousChats.first ?? self
        guard !listVisible, !root.thread.isEmpty, let id = root.selectedID,
              resumableOwner(for: root.thread)?.id == id else { return nil }
        return root.thread
    }

    private func updateVisibleThread() {
        let destination = resumableThread
        guard local.activeThread != destination else { return }
        local.activeThread = destination
        scheduleSave()
    }

    private func recordCache(for chat: Workspace) {
        guard !chat.thread.isEmpty else { return }
        if !chat.history.messages.isEmpty {
            guard !chat.cacheUnverified else { return }
            local.cache(chat.history.messages, hasMore: chat.history.hasMore, in: chat.thread)
        } else if chat.loadedThread == chat.thread {
            local.cache([], hasMore: false, in: chat.thread)
        }
    }

    private func snapshot() -> LocalState {
        local.peers = peers
        local.activeThread = resumableThread
        let root = previousChats.first ?? self
        for chat in previousChats.dropFirst() { recordCache(for: chat) }
        if !previousChats.isEmpty { recordCache(for: self) }
        recordCache(for: root)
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

    func suspend(allowBackgroundUploads: Bool = false) {
        foreground = false
        phoneBridge.suspend()
        incomingAlert = nil
        thumbnails.clear()
        let keepConnectedForUploads = allowBackgroundUploads && suspendUploadsForBackground()
        if !keepConnectedForUploads {
            pauseUploadTasks()
            if status != .revoked { status = .connecting }
            if routes != nil {
                let remote = server
                let previous = shuttingDown
                shuttingDown = Task { await previous?.value; await remote.disconnect() }
            }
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
        pendingExtras.removeAll()
        inboxOrder.invalidate()
        save()
    }

    func finishBackgroundDisconnect() {
        guard !foreground else { return }
        if status != .revoked { status = .connecting }
        if routes != nil {
            let remote = server
            let previous = shuttingDown
            shuttingDown = Task { await previous?.value; await remote.disconnect() }
        }
    }

    func close() throws {
        cancelAllUploads(eraseDisk: true)
        suspend()
        thumbnails.erase()
        Task { [documents] in await documents.erase() }
        closed = true
        let unregister = local.remoteAlerts || local.pushRemovalPending
        let unphone = local.phoneRegistered
        if server.connection.token.hasPrefix("omb_sess_") || unregister || unphone {
            let remote = server
            let wait = shuttingDown
            Task {
                await wait?.value
                if unregister { try? await remote.change("push/device", method: "DELETE") }
                if unphone { try? await remote.delete("phones/self") }
                if remote.connection.token.hasPrefix("omb_sess_") { try? await remote.change("auth/logout") }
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

    private func preloadPage() async -> (any Error)? {
        do { try await loadPage(); return nil }
        catch { return error }
    }

    func connect() {
        guard !closed, status != .revoked, stream == nil else { return }
        if storageUnavailable {
            restoreLocal()
            guard !storageUnavailable else { return }
        }
        endBackgroundUploadTask()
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
                            if gap {
                                self.syncedThreads.removeAll()
                                self.loadedThread = nil
                                if !self.history.messages.isEmpty { self.cacheUnverified = true }
                                for chat in self.previousChats {
                                    chat.loadedThread = nil
                                    if !chat.history.messages.isEmpty { chat.cacheUnverified = true }
                                }
                            }
                            if gap && (self.cursor != nil || self.working) {
                                self.history.gap()
                                for chat in self.previousChats { chat.history.gap() }
                            }
                            let preloaded = (!self.thread.isEmpty && (gap || self.loadedThread != self.thread || self.history.messages.isEmpty))
                                ? self.thread : nil
                            async let endpoints: EndpointReport? = self.routes == nil ? nil : try self.server.get("companion/endpoints")
                            async let pageFailure: (any Error)? = preloaded == nil ? nil : await self.preloadPage()
                            // Backgrounding can cancel a deferred roster fetch after the event cursor advances.
                            try await self.refresh()
                            if let report = try await endpoints {
                                guard generation == self.streamVersion else { throw CancellationError() }
                                try await self.adopt(report)
                            }
                            let failure = await pageFailure
                            guard generation == self.streamVersion else { throw CancellationError() }
                            var blockedPreload = false
                            if let failure, self.thread == preloaded, !(failure is CancellationError),
                               (failure as? URLError)?.code != .cancelled {
                                if case ClientError.server(let code, _) = failure, [403, 404].contains(code) {
                                    blockedPreload = true
                                    self.report(failure)
                                } else {
                                    throw failure
                                }
                            }
                            if gap { self.cursor = event.cursor ?? id }
                            self.status = .online
                            if !self.thread.isEmpty && self.loadedThread != self.thread && !self.loading &&
                                !(blockedPreload && self.thread == preloaded) {
                                self.reload()
                            }
                            self.lastError = nil
                            self.refreshExtras()
                            self.phoneBridge.scheduleSync(in: self)
                            self.drainUploads()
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
        var fresh = (fleet.bots + (fleet.groups ?? [])).filter { $0.hidden != true }
        if !pendingReads.isEmpty {
            for i in fresh.indices {
                if var tasks = fresh[i].tasks, !tasks.isEmpty {
                    var touched = false
                    for j in tasks.indices where pendingReads.contains(tasks[j].threadId) && tasks[j].unread == true {
                        tasks[j].unread = false
                        touched = true
                    }
                    if touched {
                        fresh[i].tasks = tasks
                        fresh[i].unread = fresh[i].showsUnread
                    }
                } else if pendingReads.contains(fresh[i].threadId) && fresh[i].unread == true {
                    fresh[i].unread = false
                }
            }
        }
        if fresh != peers {
            peers = fresh
            for chat in previousChats { chat.peers = fresh }
        }
        if !thread.isEmpty, loadedThread == thread {
            if !history.messages.isEmpty, let index = peers.firstIndex(where: { $0.threadId == thread }) {
                peers[index].applyPreview(history.messages)
            }
            if openedUnreadThread == nil, unreadStart == nil, !pendingBoundary, let peer = selected {
                let task = peer.thread(thread)
                if task?.routineRunId == nil && task?.archivedAt == nil && (task?.unread ?? (peer.threadId == thread && peer.showsUnread)) {
                    lastReadOnOpen = task?.lastReadMessageId ?? (peer.threadId == thread ? peer.lastReadMessageId : nil)
                    pendingBoundary = true
                    locateBoundary()
                }
            }
        }
        sections = fleet.sections ?? []
        if queueSnapshot == queueVersion { replaceBotQueues(fleet.botQueuedMessages ?? [:]) }
        local.pruneCache { id in peers.contains { $0.ownsThread(id) } }
        syncedThreads = syncedThreads.filter { id in peers.contains { $0.ownsThread(id) } }
        let missing = restoringConversation && resumableOwner(for: thread)?.id != selectedID
        restoringConversation = false
        if selectedID != nil, selected?.ownsThread(thread) != true || missing {
            pageVersion += 1
            historyJob?.cancel()
            historyJob = nil
            loadedThread = nil
            cacheUnverified = false
            requestedMessage = nil
            focus = nil
            revealedMessage = nil
            window = nil
            loading = false
            loadingOlder = false
            previousChats.removeAll()
            linkedTitle = nil
            selectedID = nil
            thread = ""
            history = Transcript()
            listVisible = true
        }
        scheduleSave()
    }

    func refreshExtras() { requestExtras([.inbox, .routines, .settings], immediate: true) }

    func refreshInbox() async throws {
        let ticket = inboxOrder.begin()
        let result: Inbox = try await server.get("inbox")
        try Task.checkCancellation()
        if !closed && inboxOrder.commit(ticket) { inbox = result }
    }

    func markInbox(_ route: String) async throws {
        let result: Inbox = try await server.post("inbox/" + route, [:])
        try Task.checkCancellation()
        guard !closed else { return }
        inboxOrder.invalidate()
        inbox = result
    }

    func requestInbox() { requestExtras([.inbox]) }

    private func requestExtras(_ fields: Set<Extra>, immediate: Bool = false) {
        guard !closed else { return }
        pendingExtras.formUnion(fields)
        if companion { pendingExtras.remove(.inbox) }
        guard !pendingExtras.isEmpty, extrasJob == nil else { return }
        extrasJob = Task { [weak self] in
            guard let self else { return }
            var delay = !immediate
            while !Task.isCancelled && !closed && !pendingExtras.isEmpty {
                if delay {
                    do { try await Task.sleep(for: .milliseconds(220)) } catch { return }
                }
                let fields = pendingExtras
                pendingExtras.removeAll()
                await withTaskGroup(of: Void.self) { group in
                    for field in fields {
                        group.addTask { [self] in await loadExtra(field) }
                    }
                }
                delay = true
            }
            if !Task.isCancelled { extrasJob = nil }
        }
    }

    private func loadExtra(_ field: Extra) async {
        guard !Task.isCancelled, !closed else { return }
        do {
            switch field {
            case .inbox:
                try await refreshInbox()
            case .routines:
                let schedule: Schedule = try await server.get("routines")
                try Task.checkCancellation()
                let ids = Set(schedule.routines.filter { $0.schedule?.type == "once" }.map(\.id))
                if oneShots != ids { oneShots = ids }
            case .settings:
                let ticket = engineOrder.begin()
                let session: SessionInfo? = companion ? nil : try await server.get("auth/session")
                try Task.checkCancellation()
                admin = session?.scopes?.contains("admin") == true
                cloudHome = session?.cloudHome == true
                guard admin || companion else {
                    if engineOrder.commit(ticket) { engines = nil }
                    return
                }
                async let features: ClientConfig? = try? server.get("config")
                let options: Engines? = try? await server.get("instances")
                let client = await features
                try Task.checkCancellation()
                if let catalog = options, engineOrder.commit(ticket) { engines = catalog }
                if let client {
                    authoringEnabled = client.features?.skillAuthoring != false
                    pairingCodes = client.membership?.pairingCodes != false
                }
            }
        } catch {
            if case ClientError.server(401, _) = error, !Task.isCancelled { report(error) }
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

    // A tasksPartial frame can contain just one changed task, even when the bot has several.
    private func applyActivity(_ incoming: Peer) {
        guard let index = peers.firstIndex(where: { $0.id == incoming.id }) else { return }
        var peer = peers[index]
        peer.busy = incoming.busy
        peer.working = incoming.working
        peer.activity = incoming.activity
        peer.turnStartedAt = incoming.turnStartedAt
        peer.busyBotId = incoming.busyBotId
        if var tasks = peer.tasks, let updates = incoming.tasks {
            let byThread = Dictionary(updates.map { ($0.threadId, $0) }, uniquingKeysWith: { _, new in new })
            for i in tasks.indices {
                guard let update = byThread[tasks[i].threadId] else { continue }
                tasks[i].busy = update.busy
                tasks[i].working = update.working
                tasks[i].activity = update.activity
                tasks[i].turnStartedAt = update.turnStartedAt
                tasks[i].busyBotId = update.busyBotId
            }
            peer.tasks = tasks
        }
        guard peer != peers[index] else { return }
        rosterOrder.invalidate()
        peers[index] = peer
        for chat in previousChats where chat.selectedID == peer.id { chat.peers = peers }
    }

    func consume(_ frame: Event) {
        switch frame.kind {
        case "message", "message.patch":
            guard let id = frame.threadId, let message = frame.message else { return }
            accept(message, in: id, patch: frame.kind == "message.patch")
            if message.card != nil { requestInbox() }
        case "runtime":
            guard let change = frame.event, let id = change.threadId else { return }
            if ["turn.started", "session.model-variants", "turn.completed"].contains(change.type),
               let owner = peers.first(where: { $0.ownsThread(id) }), let selection = owner.modelSelection,
               engines?.instances.first(where: { $0.id == selection.instanceId })?.capabilities?.modelVariants == true {
                modelSessions[id] = ModelSession.reduce(modelSessions[id], event: change, choice: selection)
            }
            guard let chat = id == thread ? self : previousChats.last(where: { $0.thread == id }) else { return }
            let sender = change.botId.flatMap { id in peers.first { $0.id == id } }
            chat.history.apply(change, sender: sender)
            #if MAUSBOT_TURN_TIMING
            if change.type == "turn.completed" {
                let elapsed = (ProcessInfo.processInfo.systemUptime - frame.receivedAt) * 1000
                let age = change.timestamp.map { String(format: "%.1f", Double.nowMS - $0) } ?? "unknown"
                print("turn.completed source age \(age) ms, decode to state \(String(format: "%.2f", elapsed)) ms, " +
                      "task busy \(chat.currentTask?.isWorking == true), chat busy \(chat.working)")
            }
            #endif
        case "thread":
            if let id = frame.threadId { syncedThreads.remove(id) }
            requestRoster()
            if let paused = previousChats.last(where: { $0.thread == frame.threadId }) {
                paused.loadedThread = nil
                paused.window = nil
                if !paused.history.messages.isEmpty { paused.cacheUnverified = true }
            }
            if frame.threadId == thread {
                window = nil
                focus = nil
                revealedMessage = nil
                loadedThread = nil
                if !history.messages.isEmpty { cacheUnverified = true }
                reload(message: requestedMessage, force: true)
            }
        case "bot.queued":
            if let queues = frame.queues {
                queueVersion += 1
                replaceBotQueues(queues)
            }
        case "bot", "group":
            if let peer = frame.peer { applyActivity(peer) }
            if hasLiveServer { requestRoster() }
        case "bot.deleted", "group.deleted", "groups.order", "sections":
            requestRoster()
        case "live.call": if let line = frame.live { liveLine = line }
        case "notify":
            if let alert = frame.notification { receive(alert, sequence: frame.seq) }
            requestInbox()
        case "notifications.read", "inbox": requestInbox()
        case "routine", "routine.run", "routine.deleted": requestExtras([.routines])
        case "config": requestExtras([.settings])
        case "device.job": phoneBridge.wake(in: self)
        default: break
        }
    }

    private func select(_ peer: Peer, destination: String) -> Bool {
        let changed = thread != destination
        selectedID = peer.id
        if changed {
            recordCache(for: self)
            navigationVersion += 1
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
            openedUnreadThread = nil
            arrivedAt = nil
            loadedThread = nil
            cacheUnverified = false
            window = nil
            marked = nil
            focus = nil
            revealedMessage = nil
            history = Transcript()
            loadingOlder = false
            atBottom = true
            if let cached = local.cached(thread), !cached.messages.isEmpty {
                history.replace(Page(messages: cached.messages, hasMore: cached.hasMore))
                cacheUnverified = !syncedThreads.contains(thread)
            }
        }
        if listVisible { listVisible = false } else { updateVisibleThread() }
        return changed
    }

    @discardableResult
    func open(_ peer: Peer, thread requested: String? = nil, message: String? = nil, fromInbox: Bool = false) -> Bool {
        guard !closed else { return false }
        guard let current = peers.first(where: { $0.id == peer.id }), current.ownsThread(requested ?? current.primaryThread) else {
            notice = "未找到对应的对话，请刷新列表。"
            return false
        }
        let destination = requested ?? current.primaryThread
        guard fromInbox || destination == current.primaryThread || (destination == thread && !listVisible) else {
            notice = "请从收件箱或聊天中的协作链接打开其他对话。"
            return false
        }
        if destination != thread {
            previousChats.removeAll()
            linkedTitle = nil
        }
        openConversation(current, destination: destination, message: message)
        return true
    }

    func setLocalUnread(_ unread: Bool, peerID: String, threadID: String? = nil) {
        guard let index = peers.firstIndex(where: { $0.id == peerID }) else { return }
        var peer = peers[index]
        if unread {
            let target = threadID ?? peer.primaryThread
            pendingReads.remove(target)
            if marked?.thread == target { marked = nil }
        }
        if var tasks = peer.tasks, !tasks.isEmpty {
            let target = threadID ?? (unread ? peer.primaryThread : nil)
            for i in tasks.indices {
                if let target {
                    if tasks[i].threadId == target { tasks[i].unread = unread }
                } else if tasks[i].routineRunId == nil && tasks[i].archivedAt == nil {
                    tasks[i].unread = false
                }
            }
            peer.tasks = tasks
            peer.unread = peer.showsUnread
        } else {
            peer.unread = unread
        }
        guard peer != peers[index] else { return }
        peers[index] = peer
        for chat in previousChats where chat.selectedID == peer.id { chat.peers = peers }
    }

    private func postRead(peer: Peer, threadID: String) {
        guard hasLiveServer, !pendingReads.contains(threadID) else { return }
        pendingReads.insert(threadID)
        Task { [weak self] in
            guard let self else { return }
            defer { self.pendingReads.remove(threadID) }
            do {
                #if os(iOS)
                let through = Date.now
                #endif
                try await self.server.change(peer.route + "/read", ["threadId": threadID])
                guard !self.closed else { return }
                if self.thread == threadID, let newest = self.history.lastID {
                    self.marked = ReadTarget(thread: threadID, last: newest)
                }
                #if os(iOS)
                await PhoneAlerts.shared.clearDelivered(in: threadID, through: through, for: self)
                #endif
            } catch {}
        }
    }

    private func openConversation(_ current: Peer, destination: String, message: String?) {
        restoringConversation = false
        let task = current.thread(destination)
        let wasUnread = task?.routineRunId == nil && task?.archivedAt == nil &&
            (task?.unread ?? (current.threadId == destination && current.showsUnread))
        let changed = select(current, destination: destination)
        if wasUnread {
            openedUnreadThread = destination
            lastReadOnOpen = task?.lastReadMessageId ?? (current.threadId == destination ? current.lastReadMessageId : nil)
            pendingBoundary = true
            setLocalUnread(false, peerID: current.id, threadID: destination)
            if incomingAlert?.threadId == destination { incomingAlert = nil }
            if !changed { locateBoundary() }
            postRead(peer: current, threadID: destination)
        }
        #if DEBUG || VERIFICATION
        if preview && changed { history.replace(Showcase.page(destination)) }
        #endif
        if !hasLiveServer {
            if let message { reveal(message) }
            return
        }
        if message != nil { atBottom = false }
        if changed || message != nil || history.messages.isEmpty || (loadedThread != destination && !loading) {
            reload(message: message, force: changed)
        }
    }

    private func reveal(_ message: String) {
        revealedMessage = message
        guard let row = rows.first(where: { $0.contains(message) }) else {
            revealedMessage = nil
            return
        }
        atBottom = false
        focus = Focus(thread: thread, message: row.id, source: message)
    }

    func reload(message: String? = nil, force: Bool = false) {
        if !force, let message, displayed.messages.contains(where: { $0.id == message }) {
            if requestedMessage != nil {
                historyJob?.cancel()
                requestedMessage = nil
            }
            reveal(message)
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
        if let index = peers.firstIndex(where: { $0.threadId == id }) {
            peers[index].applyPreview(history.messages)
        }
        if loadedThread != id, let peer = selected {
            if openedUnreadThread == id {
                openedUnreadThread = nil
            } else {
                let task = peer.thread(id)
                if task?.routineRunId == nil && task?.archivedAt == nil && (task?.unread ?? (peer.threadId == id && peer.showsUnread)) {
                    lastReadOnOpen = task?.lastReadMessageId ?? (peer.threadId == id ? peer.lastReadMessageId : nil)
                    pendingBoundary = true
                }
            }
        }
        locateBoundary()
        loadedThread = id
        cacheUnverified = false
        syncedThreads.insert(id)
        reconcile(page.messages, in: id)
        recordCache(for: self)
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
        reveal(message)
    }

    private func locateBoundary() {
        guard pendingBoundary else { return }
        unreadStart = Message.unreadBoundary(in: history.messages, after: lastReadOnOpen)
        pendingBoundary = history.hasMore && unreadStart == nil
    }

    func older(willPrepend: @MainActor () async -> Bool = { true }) async throws {
        guard displayed.hasMore, !loadingOlder, !loading, let before = displayed.messages.first?.id else { return }
        let id = thread
        let version = pageVersion
        let earlier = browsing
        loadingOlder = true
        defer { if id == thread && version == pageVersion { loadingOlder = false } }
        let page: Page
        #if DEBUG || VERIFICATION
        if preview {
            let first = before == "row-1"
            page = Page(messages: Showcase.history(first ? -11...0 : -23 ... -12), hasMore: first)
        } else {
            page = try await server.history(id, before: before)
        }
        #else
        page = try await server.history(id, before: before)
        #endif
        try Task.checkCancellation()
        guard id == thread, pageVersion == version, !closed, browsing == earlier else { return }
        guard await willPrepend() else { return }
        try Task.checkCancellation()
        guard id == thread, pageVersion == version, !closed, browsing == earlier else { return }
        if earlier { window?.prepend(page) }
        else { history.prepend(page); locateBoundary() }
        if reconcile(page.messages, in: id) { scheduleSave() }
    }

    func showLatest() {
        revealedMessage = nil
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

    @discardableResult
    func markRead(_ target: ReadTarget) async -> Bool {
        guard !Task.isCancelled, readTarget(visible: true) == target, marked != target, let peer = selected else { return false }
        setLocalUnread(false, peerID: peer.id, threadID: target.thread)
        if incomingAlert?.threadId == target.thread { incomingAlert = nil }
        pendingReads.insert(target.thread)
        defer { pendingReads.remove(target.thread) }
        do {
            try await server.change(peer.route + "/read", ["threadId": target.thread])
            guard !closed, thread == target.thread, history.lastID == target.last else { return false }
            marked = target
            return true
        } catch {
            report(error)
            return false
        }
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

    private func updateCached(_ message: Message, in id: String, patch: Bool) {
        guard let cached = local.cached(id) else { return }
        var transcript = Transcript()
        transcript.replace(Page(messages: cached.messages, hasMore: cached.hasMore))
        transcript.upsert(message, patch: patch)
        local.cache(transcript.messages, hasMore: transcript.hasMore, in: id, promote: false)
    }

    func accept(_ message: Message, in id: String, patch: Bool = false) {
        guard !closed else { return }
        reconcile([message], in: id, live: true)
        if let index = peers.firstIndex(where: { $0.threadId == id }) {
            if !patch { peers[index].applyPreview([message]) }
            else if message.at == peers[index].previewMessageAt { peers[index].applyPreview([message]) }
        }
        if let chat = thread == id ? self : previousChats.last(where: { $0.thread == id }) {
            if patch || !chat.cacheUnverified || chat === self {
                chat.history.upsert(message, patch: patch)
                chat.window?.upsert(message, patch: true)
            }
            if !chat.cacheUnverified {
                recordCache(for: chat)
            } else if patch {
                updateCached(message, in: id, patch: true)
            }
        } else if patch || syncedThreads.contains(id) {
            updateCached(message, in: id, patch: patch)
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
