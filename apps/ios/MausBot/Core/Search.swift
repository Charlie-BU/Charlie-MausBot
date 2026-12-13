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

    func titles(in peers: [Peer]) -> [AttentionItem] {
        guard thread == nil, !query.isEmpty else { return [] }
        return AttentionItem.collect(peers.filter { $0.sidebarHidden != true && $0.hidden != true })
            .filter { $0.task.title?.localizedCaseInsensitiveContains(query) == true }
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
        for row in AttentionItem.collect(peers.filter { $0.hidden != true && $0.sidebarHidden != true }) {
            let id = row.task.id
            let title = [row.peer.name, row.task.title?.nonempty].compactMap { $0 }.joined(separator: " · ")
            func include(_ draft: Draft, pending: String?) {
                let text = draft.text.nonempty ?? draft.files.first?.filename ?? (draft.editID == nil ? "引用回复" : "编辑消息")
                guard let detail = excerpt(text) ?? (title.localizedCaseInsensitiveContains(query) ? String(text.prefix(80)) : nil) else { return }
                results.append(DraftHit(peer: row.peer, thread: id, title: title, detail: detail, pendingID: pending))
            }
            for item in pending[id] ?? [] { include(item.draft, pending: item.id) }
            if let draft = local.drafts[id], draft != Draft() { include(draft, pending: nil) }
        }
        return results
    }

    func localHits(in messages: [Message], owner: Peer, conversation: String) -> [ResultPage.Hit] {
        guard !query.isEmpty, thread == nil || thread == conversation, owner.hidden != true, owner.sidebarHidden != true,
              owner.threadId == conversation || owner.thread(conversation) != nil,
              owner.thread(conversation)?.archivedAt == nil else { return [] }
        var results: [ResultPage.Hit] = []
        for message in messages.reversed() {
            guard let snippet = excerpt(message.summary) else { continue }
            results.append(ResultPage.Hit(threadId: conversation, messageId: message.id, snippet: snippet,
                                          name: owner.name, task: owner.thread(conversation)?.title,
                                          botId: owner.isGroup ? nil : owner.id, groupId: owner.isGroup ? owner.id : nil))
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
        if let selected, !displayed.messages.isEmpty {
            return search.localHits(in: displayed.messages, owner: selected, conversation: thread)
        }
        guard let id = local.recentThread,
              let owner = peers.first(where: { $0.threadId == id || $0.thread(id) != nil }) else { return [] }
        return search.localHits(in: local.recentMessages, owner: owner, conversation: id)
    }
}
