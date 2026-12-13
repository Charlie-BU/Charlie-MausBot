import Foundation

extension Workspace {
    struct UpdatedOwner: Decodable {
        var bot: Peer?
        var group: Peer?
        var task: Conversation?
        var peer: Peer? { bot ?? group }
    }

    func newThread(_ peer: Peer) async {
        await perform("new-" + peer.id) {
            let result: UpdatedOwner = try await server.post(peer.route + "/tasks", [:])
            guard let owner = result.peer else { throw ClientError.invalidResponse }
            guard !closed else { return }
            rosterOrder.invalidate()
            if let index = peers.firstIndex(where: { $0.id == owner.id }) { peers[index] = owner }
            open(owner, thread: result.task?.id ?? owner.threadId)
            try await refresh()
        }
    }

    func updateThread(_ peer: Peer, _ task: String, _ patch: [String: any Sendable]) async throws {
        try await server.change(peer.route + "/tasks/" + task, patch, method: "PATCH")
        try await refresh()
    }

    var pinnedMessages: [String] {
        if let ids = currentTask?.pinnedMessageIds, !ids.isEmpty { return ids }
        let legacy = currentTask?.pinnedMessageId ?? (selected?.threadId == thread ? selected?.pinnedMessageId : nil)
        return legacy.map { [$0] } ?? []
    }

    var canPinMessages: Bool {
        guard let peer = selected, peer.dm != true else { return false }
        return !peer.isGroup || (!companion && thread == peer.threadId)
    }

    func setPin(_ target: String, pinned: Bool, in id: String) async {
        guard id == thread, let peer = selected, canPinMessages, pinnedMessages.contains(target) != pinned else { return }
        await perform("pin-" + target) {
            if peer.isGroup {
                try await server.change(peer.route, ["pinnedMessageId": pinned ? target : ""], method: "PATCH")
                try await refresh()
            } else if !pinned && currentTask?.pinnedMessageIds?.isEmpty != false {
                try await updateThread(peer, id, ["pinnedMessageId": ""])
            } else {
                try await updateThread(peer, id, ["messagePin": ["id": target, "pinned": pinned] as [String: any Sendable]])
            }
        }
    }

    func jump(owner: String?, thread id: String?, message: String? = nil) -> Bool {
        let match = peers.first { peer in
            if let owner, owner == peer.id { return true }
            guard let id else { return false }
            return id == peer.threadId || peer.thread(id) != nil
        }
        guard let match else { notice = "未找到对应的对话，请刷新列表。"; return false }
        open(match, thread: id, message: message)
        return true
    }

    func reply(to message: Message) {
        guard draft.editID == nil else { notice = "请先完成或取消这次编辑。"; return }
        draft.replyID = message.id
    }

    func edit(_ message: Message) {
        guard draft == Draft(), uploading[thread] == nil, message.text != nil else { notice = "请先处理输入框里的草稿。"; return }
        let body = MessageContent(message)
        draft = Draft(text: body.text, files: body.files, editID: message.id)
    }

    func recover(_ item: Outgoing) {
        guard !sending.contains(item.id), local.pending.contains(item), thread == item.thread else { return }
        guard draft == Draft(), uploading[thread] == nil else { notice = "输入框里有草稿，原消息已保留。"; return }
        draft = item.draft
        local.pending.removeAll { $0.id == item.id }
        save()
    }

    func react(to message: Message, emoji: String) async {
        let id = thread
        await perform("react-" + message.id) {
            struct Response: Decodable { let message: Message }
            let response: Response = try await server.post("threads/\(id)/messages/\(message.id)/reactions",
                                                            ["emoji": emoji, "badgeOnly": true])
            accept(response.message, in: id, patch: true)
        }
    }

    func respond(_ message: Message, behavior: String, answer: String?) async throws {
        let id = thread
        guard let card = message.card, let request = card.requestId, card.isOpen, !card.needsDesktop,
              displayed.openCards.contains(where: { $0.id == message.id && $0.card == card }),
              (card.permission ? ["allow", "deny"].contains(behavior) : behavior == "answer" && answer?.nonempty != nil)
        else { throw ClientError.server(409, "") }
        var fields = ["requestId": request, "behavior": behavior]
        fields["message"] = answer
        do {
            struct Result: Decodable {
                let ok: Bool?
                let outcome: String?
                let alreadySettled: Bool?
            }
            let result: Result = try await server.post("threads/\(id)/respond", fields)
            guard result.ok != false, result.alreadySettled != true, result.outcome != "unavailable" else {
                throw ClientError.server(409, "")
            }
        } catch {
            if id == thread { reload() }
            throw error
        }
        if id == thread {
            var resolved = message
            resolved.card?.answered = answer ?? behavior
            resolved.card?.dismissed = true
            accept(resolved, in: id, patch: true)
            reload()
        }
        refreshExtras()
    }

    func queueAction(_ entry: QueueEntry, steer: Bool) async {
        let id = thread
        guard let peer = selected else { return }
        await perform("queue-" + entry.id) {
            let base = peer.route + "/queue/" + entry.id
            if steer {
                let result: Receipt = try await server.post(base + "/steer", ["threadId": id])
                if result.queued == true { notice = "当前任务暂时不能插话，消息仍在排队。" }
            } else {
                try await server.change(base, ["threadId": id], method: "DELETE")
                queueVersion += 1
                queues[id]?.removeAll { $0.id == entry.id }
            }
            try await refresh()
        }
    }

    func changeModel(_ peer: Peer, to choice: ModelChoice) async throws {
        guard !updating.contains("model"), !working else { throw ClientError.server(409, "") }
        updating.insert("model")
        defer { updating.remove("model") }
        var selection = ["model": choice.model, "instanceId": choice.instanceId]
        selection["effort"] = choice.effort
        selection["variant"] = choice.variant
        if companion {
            try await server.change(peer.route + "/model", selection, method: "PATCH")
        } else {
            try await server.change(peer.route, ["modelSelection": selection, "threadId": thread], method: "PATCH")
        }
        try await refresh()
    }

    func removeFile(_ attachment: Attachment) {
        draft.files.removeAll { $0.path == attachment.path }
        guard let asset = attachment.assetName, draft.editID == nil else { return }
        Task { try? await server.change("attachments/" + asset, method: "DELETE") }
    }
}

struct RoomRequest {
    let name: String
    let memberIDs: [String]
    func submit(on server: Server) async throws -> Peer {
        let setup: [String: any Sendable] = ["bulletin": "", "defaultResponder": ["kind": "mentions"]]
        let result: Workspace.UpdatedOwner = try await server.post("groups", ["name": name, "memberIds": memberIDs, "setup": setup])
        guard let group = result.group else { throw ClientError.invalidResponse }
        return group
    }
}

extension Workspace {
    func install(_ peer: Peer) {
        guard !closed else { return }
        rosterOrder.invalidate()
        if let index = peers.firstIndex(where: { $0.id == peer.id }) { peers[index] = peer }
        else { peers.append(peer) }
        open(peer)
        Task {
            do { try await refresh() }
            catch { report(error) }
        }
    }
}
