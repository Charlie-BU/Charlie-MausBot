import Foundation

struct Branch {
    let peer: Peer
    let thread: String
    let current: Message?
    let target: String

    func versions(using server: Server) async throws -> [Message] {
        guard !peer.isGroup else { throw ClientError.invalidResponse }
        let path = "threads/\(thread)/messages"
        guard let current else {
            let page: Page = try await server.get(path, ["limit": "1", "around": target])
            guard let match = page.messages.first(where: { $0.id == target }) else { throw ClientError.server(404, "") }
            return [match]
        }

        var params = ["limit": "120"]
        var seen = Set<String>()
        var versions = [Message]()
        while true {
            try Task.checkCancellation()
            let page: Page = try await server.get(path, params)
            guard let first = page.messages.first, seen.insert(first.id).inserted else { break }
            versions += page.messages.filter { $0.isMine && $0.kind == "text" && $0.parentId == current.parentId }
            if page.hasMore != true || page.messages.contains(where: { $0.id == current.parentId }) { break }
            params["before"] = first.id
        }
        guard versions.contains(where: { $0.id == current.id }) else { throw ClientError.server(404, "") }
        return versions.sorted { $0.at > $1.at }
    }
}

extension Workspace {
    func selectVersion(_ id: String, in branch: Branch) async throws {
        guard !closed, online, !branch.peer.isGroup, !updating.contains("version"),
              branch.current?.id != id, !branch.thread.isEmpty, !id.isEmpty,
              !local.pending.contains(where: { $0.thread == branch.thread }),
              local.drafts[branch.thread]?.editID == nil else { throw ClientError.server(409, "") }
        updating.insert("version")
        defer { updating.remove("version") }
        struct Chosen: Decodable { let activeLeafId: String }
        let result: Chosen = try await server.post(branch.peer.route + "/active-branch",
            ["threadId": branch.thread, "messageId": id])
        guard !closed, !result.activeLeafId.isEmpty else { throw ClientError.invalidResponse }
        let owner = peers.first { $0.id == branch.peer.id } ?? branch.peer
        open(owner, thread: branch.thread, message: id)
    }
}
