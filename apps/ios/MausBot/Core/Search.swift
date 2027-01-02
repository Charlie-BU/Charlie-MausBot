import Foundation

struct DraftHit: Identifiable {
    let peer: Peer
    let thread: String
    let title: String
    let detail: String
    let pendingID: String?

    var id: String { thread + "/" + (pendingID ?? "draft") }
}

struct SearchScope: Equatable {
    let query: String
    let thread: String?
    let online: Bool

    func isLoading(fetching: Bool, completed: SearchScope?) -> Bool {
        !query.isEmpty && online && (fetching || completed != self)
    }

    struct Day: Identifiable {
        let id: Date?
        var hits: [ResultPage.Hit]
        var title: String {
            guard let date = id else { return "消息" }
            if Calendar.current.isDateInToday(date) { return "今天" }
            if Calendar.current.isDateInYesterday(date) { return "昨天" }
            return date.formatted(date: .abbreviated, time: .omitted)
        }
    }

    static func group(_ hits: [ResultPage.Hit]) -> [Day] {
        let calendar = Calendar.current
        let days = Dictionary(grouping: hits) { $0.at.map { calendar.startOfDay(for: $0.date) } }
        return days.map { Day(id: $0.key, hits: $0.value) }.sorted { ($0.id ?? .distantPast) > ($1.id ?? .distantPast) }
    }

    func fetch(_ server: Server, primary: Set<String>) async throws -> [ResultPage.Hit] {
        let ids = thread.map { [$0] } ?? primary.sorted()
        let allowed = Set(ids)
        var rows = [ResultPage.Hit]()
        var seen = Set<String>()
        for index in stride(from: 0, to: ids.count, by: 32) {
            try Task.checkCancellation()
            var fields = ["q": query, "limit": "60"]
            if let thread { fields["threadId"] = thread }
            else { fields["threadIds"] = ids[index...].prefix(32).joined(separator: ",") }
            let result: ResultPage = try await server.get("search", fields)
            for hit in result.hits where allowed.contains(hit.threadId) && seen.insert(hit.id).inserted { rows.append(hit) }
        }
        return Array(rows.sorted { ($0.at ?? 0) > ($1.at ?? 0) }.prefix(60))
    }

    private func excerpt(_ value: String) -> String? {
        if query.isEmpty { return String(value.prefix(100)) }
        guard let found = value.range(of: query, options: [.caseInsensitive, .diacriticInsensitive], locale: .current) else { return nil }
        let start = value.index(found.lowerBound, offsetBy: -22, limitedBy: value.startIndex) ?? value.startIndex
        let end = value.index(found.upperBound, offsetBy: 55, limitedBy: value.endIndex) ?? value.endIndex
        return (start > value.startIndex ? "…" : "") + String(value[start..<end]) + (end < value.endIndex ? "…" : "")
    }

    func drafts(in peers: [Peer], local: LocalState, sending: Set<String>) -> [DraftHit] {
        guard thread == nil, !local.drafts.isEmpty || !local.pending.isEmpty else { return [] }
        let pending = Dictionary(grouping: local.pending.filter { !sending.contains($0.id) }, by: \.thread)
        var results = [DraftHit]()
        for peer in peers where peer.canResume {
            let id = peer.primaryThread
            let title = peer.name
            func include(_ draft: Draft, pending: String?) {
                let text = draft.text.nonempty ?? draft.files.first?.filename ?? draft.citations?.first?.quote ?? (draft.editID == nil ? "引用回复" : "编辑消息")
                guard let detail = excerpt(text) ?? (title.localizedCaseInsensitiveContains(query) ? String(text.prefix(80)) : nil) else { return }
                results.append(DraftHit(peer: peer, thread: id, title: title, detail: detail, pendingID: pending))
            }
            for item in pending[id] ?? [] { include(item.draft, pending: item.id) }
            if let draft = local.drafts[id], draft != Draft() { include(draft, pending: nil) }
        }
        return results
    }

    func localHits(in messages: [Message], owner: Peer, conversation: String) -> [ResultPage.Hit] {
        guard !query.isEmpty, thread == nil || thread == conversation, owner.hidden != true, owner.sidebarHidden != true,
              owner.ownsThread(conversation), thread != nil || conversation == owner.primaryThread,
              owner.thread(conversation)?.archivedAt == nil else { return [] }
        var results: [ResultPage.Hit] = []
        for message in messages.reversed() {
            guard let snippet = excerpt(message.summary) else { continue }
            results.append(ResultPage.Hit(threadId: conversation, messageId: message.id, snippet: snippet,
                                          name: owner.name,
                                          botId: owner.isGroup ? nil : owner.id, groupId: owner.isGroup ? owner.id : nil,
                                          at: message.at))
            if results.count == 60 { break }
        }
        return results
    }
}

extension Workspace {
    func unsentStatus(in id: String) -> String? {
        if local.pending.contains(where: { $0.thread == id && !sending.contains($0.id) }) { return "未确认送达" }
        guard let draft = local.drafts[id], draft != Draft() else { return nil }
        return draft.editID == nil ? "草稿" : "编辑中"
    }

    func localHits(for search: SearchScope) -> [ResultPage.Hit] {
        var results: [ResultPage.Hit] = []
        var seen = Set<String>()
        var visited = Set<String>()
        func add(_ hits: [ResultPage.Hit]) {
            for hit in hits where seen.insert(hit.id).inserted { results.append(hit) }
        }
        if let selected, !thread.isEmpty {
            if !history.messages.isEmpty {
                visited.insert(thread)
                add(search.localHits(in: history.messages, owner: selected, conversation: thread))
            }
            if let window, !window.messages.isEmpty {
                visited.insert(thread)
                add(search.localHits(in: window.messages, owner: selected, conversation: thread))
            }
        }
        for entry in local.cachedThreads where visited.insert(entry.thread).inserted {
            guard let owner = peers.first(where: { $0.ownsThread(entry.thread) }) else { continue }
            add(search.localHits(in: entry.messages, owner: owner, conversation: entry.thread))
        }
        return Array(results.sorted { ($0.at ?? 0) > ($1.at ?? 0) }.prefix(60))
    }
}
