import Foundation

enum QueueAction: Equatable {
    case cancel(QueueEntry)
    case steer([QueueEntry])

    func target(in entries: [QueueEntry], group: Bool) -> String? {
        switch self {
        case .cancel(let entry): return entries.contains(where: { $0.id == entry.id }) ? entry.id : nil
        case .steer(let snapshot): return !group && snapshot == entries ? snapshot.first?.id : nil
        }
    }
}

extension Workspace {
    struct UpdatedOwner: Decodable {
        var bot: Peer?
        var group: Peer?
        var peer: Peer? { bot ?? group }
    }

    func updateThread(_ peer: Peer, _ task: String, _ patch: [String: any Sendable]) async throws {
        try await server.change(peer.route + "/tasks/" + task, patch, method: "PATCH")
        try await refresh()
    }

    var pinnedMessages: [String] {
        guard let peer = selected else { return [] }
        let task = peer.thread(thread)
        guard peer.isGroup else { return task?.pinnedMessageIds ?? [] }
        let pin = thread == peer.threadId ? peer.pinnedMessageId : task?.pinnedMessageId
        return pin.map { [$0] } ?? []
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
            } else {
                try await updateThread(peer, id, ["messagePin": ["id": target, "pinned": pinned] as [String: any Sendable]])
            }
        }
    }

    func jump(owner: String?, thread id: String?, message: String? = nil, fromInbox: Bool = false) -> Bool {
        let match = peers.first { peer in
            if let id { return peer.ownsThread(id) }
            return peer.id == owner
        }
        guard let match else { notice = "未找到对应的对话，请刷新列表。"; return false }
        return open(match, thread: id, message: message, fromInbox: fromInbox)
    }

    func reply(to message: Message) {
        guard draft.editID == nil else { notice = "请先完成或取消这次编辑。"; return }
        var changed = draft
        changed.replyID = message.id
        changed.replyPreview = message.replyExcerpt
        draft = changed
    }

    func edit(_ message: Message) {
        guard draft == Draft(), uploading[thread] == nil, message.text != nil else { notice = "请先处理输入框里的草稿。"; return }
        let body = MessageContent(message)
        draft = Draft(text: body.text, files: body.files, editID: message.id, citations: body.citations.isEmpty ? nil : body.citations)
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
        #if DEBUG || VERIFICATION
        if preview {
            var updated = message
            let existing = (message.reactions ?? []).first { $0.by == "user" }
            var reactions = (message.reactions ?? []).filter { $0.by != "user" }
            if existing?.emoji != emoji { reactions.append(.init(emoji: emoji, by: "user")) }
            updated.reactions = reactions
            accept(updated, in: id, patch: true)
            return
        }
        #endif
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
        requestInbox()
    }

    func queueAction(_ action: QueueAction) async {
        let id = thread
        guard online, let peer = selected, let target = action.target(in: queue, group: peer.isGroup) else { return }
        await perform("queue-" + id) {
            let base = peer.route + "/queue/" + target
            do {
                switch action {
                case .steer:
                    // The server holds the whole thread queue atomically, using one ID as a membership check.
                    let result: Receipt = try await server.post(base + "/steer", ["threadId": id])
                    if result.queued == true && thread == id { notice = "当前任务暂时不能插话，消息仍在排队。" }
                case .cancel:
                    try await server.change(base, ["threadId": id], method: "DELETE")
                    removeQueueEntry(target, from: id)
                }
            } catch ClientError.server(404, _) {
                removeQueueEntry(target, from: id)
                if thread == id { notice = "这条排队消息已失效。" }
            }
            try await refresh()
        }
    }

    private func removeQueueEntry(_ target: String, from id: String) {
        queueVersion += 1
        queues[id]?.removeAll { $0.id == target }
    }

    func changeModel(_ peer: Peer, to choice: ModelChoice, resetApproval: Bool = false) async throws {
        guard online, !updating.contains("model"), let owner = selected, owner.id == peer.id, !owner.isGroup,
              owner.ownsThread(thread), let engines,
              let instance = engines.instances.first(where: { $0.id == choice.instanceId }),
              instance.policy == nil, admin || companion else { throw ClientError.server(403, "") }
        let current = owner.modelSelection
        let same = current?.instanceId == choice.instanceId && current?.model == choice.model
        if working || owner.active {
            guard same, (instance.capabilities?.effortLevels?.isEmpty == false ||
                         instance.variants(for: choice, reported: modelSessions[thread])?.options.isEmpty == false) else {
                throw ClientError.server(409, "")
            }
        }
        guard resetApproval || !engines.needsAsk(owner, movingTo: instance) else { throw ClientError.server(403, "") }
        guard current != choice else { return }
        let target = thread
        updating.insert("model")
        defer { updating.remove("model") }
        var selection = ["model": choice.model, "instanceId": choice.instanceId]
        selection["effort"] = choice.effort
        selection["variant"] = choice.variant
        var fields: [String: any Sendable] = ["modelSelection": selection]
        if resetApproval { fields["resetApprovalToAsk"] = true }
        #if DEBUG || VERIFICATION
        if preview {
            if let i = peers.firstIndex(where: { $0.id == owner.id }) {
                peers[i].modelSelection = choice
                for j in peers[i].tasks?.indices ?? 0..<0 { peers[i].tasks?[j].modelSelection = choice }
            }
            return
        }
        #endif
        do {
            let saved: UpdatedOwner = try await server.post(owner.route + "/tasks/" + target, fields, method: "PATCH")
            guard let updated = saved.bot, updated.id == owner.id else { throw ClientError.invalidResponse }
            rosterOrder.invalidate()
            if let i = peers.firstIndex(where: { $0.id == updated.id }) {
                peers[i].modelSelection = updated.modelSelection
                peers[i].tasks = updated.tasks
                peers[i].approvalMode = updated.approvalMode
            }
            if !same { modelSessions = modelSessions.filter { !owner.ownsThread($0.key) } }
        } catch {
            try? await refresh()
            throw error
        }
        try? await refresh()
    }

    func removeFile(_ attachment: Attachment) {
        draft.files.removeAll { $0.path == attachment.path }
        guard draft.editID == nil else { return }
        if attachment.kind == "file" { Task { [documents, thread] in await documents.remove(attachment, in: thread) } }
        guard hasLiveServer, let asset = attachment.assetName else { return }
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
