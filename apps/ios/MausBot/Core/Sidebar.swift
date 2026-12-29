import Foundation

extension Peer {
    var primaryThread: String {
        guard let mainThreadId, !mainThreadId.isEmpty, let main = thread(mainThreadId), main.archivedAt == nil else { return threadId }
        return mainThreadId
    }

    var canResume: Bool { hidden != true && sidebarHidden != true && thread(primaryThread)?.archivedAt == nil }

    mutating func applyPreview(_ messages: [Message]) {
        if let last = messages.last(where: { $0.kind != "activity" }) {
            previewMessageAt = last.at
        }
        if let last = messages.last(where: { $0.kind == "text" && $0.text?.nonempty != nil }) {
            previewText = String(last.summary.prefix(240))
        }
    }
}

struct Sidebar {
    var hero: Peer?
    var bots: [Peer]
    var rooms: [Peer]

    init(_ peers: [Peer]) {
        let visible = peers.filter { $0.hidden != true && $0.sidebarHidden != true }
        let people = visible.filter { !$0.isGroup }
        let chief = people.first { $0.chiefOfStaff == true && $0.section?.nonempty == nil }
            ?? people.first { $0.defaultBot != nil && $0.section?.nonempty == nil }
        hero = chief
        bots = people.filter { $0.id != chief?.id }.sorted(by: Self.before)
        rooms = visible.filter(\.isGroup).sorted(by: Self.before)
    }

    private static func before(_ a: Peer, _ b: Peer) -> Bool {
        let lhs = a.pinned == true, rhs = b.pinned == true
        if lhs != rhs { return lhs }
        return (a.previewMessageAt ?? -.infinity) > (b.previewMessageAt ?? -.infinity)
    }
}

enum MessageStamp {
    static func string(_ date: Date, now: Date = .now, calendar: Calendar = .current) -> String {
        let c = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
        let time = String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
        guard !calendar.isDate(date, inSameDayAs: now) else { return time }
        let year = calendar.isDate(date, equalTo: now, toGranularity: .year) ? "" : "\(c.year ?? 0)/"
        return "\(year)\(c.month ?? 0)/\(c.day ?? 0) " + time
    }
}

enum BotAction {
    case pin(Bool), coordinate(Bool), move(String?), unread(Bool), delete

    var patch: [String: any Sendable]? {
        switch self {
        case .pin(let value): ["pinned": value]
        case .coordinate(let value): ["chiefOfStaff": value]
        case .move(let section):
            if let section { ["section": section] } else { ["section": NSNull()] }
        case .unread(let value): value ? ["unread": true] : nil
        case .delete: nil
        }
    }
}

extension Workspace {
    func canCoordinate(_ peer: Peer) -> Bool {
        peer.chiefOfStaff == true || engines?.instances.first { $0.id == peer.modelSelection?.instanceId }?.capabilities?.agentsMcp == true
    }

    func apply(_ action: BotAction, to peer: Peer) async {
        guard online, !peer.isGroup, peers.contains(where: { $0.id == peer.id }) else { return }
        if case .delete = action {
            guard peer.defaultBot == nil else { return }
            guard !local.pending.contains(where: { $0.route == peer.route }) &&
                    !uploading.keys.contains(where: peer.ownsThread) else {
                notice = "还有附件或消息未送达，请处理后再删除。"
                return
            }
        }
        await perform("bot-" + peer.id) {
            if case .unread(let value) = action {
                let unreadThreads: [String] = value ? [] : {
                    let flagged = (peer.tasks ?? [])
                        .filter { $0.unread == true && $0.routineRunId == nil && $0.archivedAt == nil }
                        .map(\.threadId)
                    return flagged.isEmpty ? [peer.primaryThread] : flagged
                }()
                let unreadTarget = peer.thread(peer.threadId)?.archivedAt == nil ? peer.threadId : peer.primaryThread
                setLocalUnread(value, peerID: peer.id, threadID: value ? unreadTarget : nil)
                #if DEBUG || VERIFICATION
                if preview { return }
                #endif
                if !value {
                    pendingReads.formUnion(unreadThreads)
                    defer { pendingReads.subtract(unreadThreads) }
                    do {
                        for id in unreadThreads {
                            try await server.change(peer.route + "/read", ["threadId": id])
                        }
                        pendingReads.subtract(unreadThreads)
                    } catch {
                        pendingReads.subtract(unreadThreads)
                        rosterOrder.invalidate()
                        try? await refresh()
                        throw error
                    }
                } else {
                    do {
                        try await server.change(peer.route, ["unread": true], method: "PATCH")
                    } catch {
                        rosterOrder.invalidate()
                        try? await refresh()
                        throw error
                    }
                }
                rosterOrder.invalidate()
                try await refresh()
                return
            }
            #if DEBUG || VERIFICATION
            if preview {
                guard let index = peers.firstIndex(where: { $0.id == peer.id }) else { return }
                switch action {
                case .pin(let value): peers[index].pinned = value
                case .coordinate(let value):
                    for row in peers.indices where peers[row].section == peer.section {
                        peers[row].chiefOfStaff = value && row == index
                    }
                case .move(let name): peers[index].section = name
                case .unread: break
                case .delete: peers.remove(at: index)
                }
                return
            }
            #endif
            if let patch = action.patch {
                try await server.change(peer.route, patch, method: "PATCH")
            } else {
                try await server.change(peer.route, method: "DELETE")
            }
            rosterOrder.invalidate()
            try await refresh()
        }
    }
}
