import Foundation

struct CheckFailed: Error, CustomStringConvertible {
    var description: String
    init(_ description: String) { self.description = description }
}

func check(_ passed: Bool, _ label: String) throws {
    guard passed else { throw CheckFailed(label) }
    print("✓", label)
}

@main
struct Smoke {
    struct SeedThread: Decodable { var task: Conversation? }
    @MainActor static func wait(_ label: String, seconds: Int = 12, until done: () -> Bool) async throws {
        let clock = ContinuousClock()
        let end = clock.now.advanced(by: .seconds(seconds))
        while !done(), clock.now < end { try await Task.sleep(for: .milliseconds(50)) }
        try check(done(), label)
    }

    @MainActor static func main() async {
        do { try await run() }
        catch { print("FAILED:", error); exit(1) }
    }

    @MainActor static func run() async throws {
        guard let address = readLine(), address.hasPrefix("http://127.0.0.1:"), let code = readLine() else {
            throw CheckFailed("Expected the isolated fixture address and a one-use code on stdin.")
        }
        guard let adminCode = readLine() else { throw CheckFailed("Missing temporary admin invitation") }
        let mode = readLine()
        if mode == "relay" {
            try await relay(qr: code, local: adminCode)
            return
        }
        let encrypted = mode == "companion"
        let invitation = try Invitation(address: encrypted ? code : address, code: encrypted ? "" : code)
        if encrypted {
            guard let routes = invitation.routes, routes.direct.count == 1, routes.direct.first?.host == "127.0.0.1",
                  routes.identity.relays.isEmpty else { throw CheckFailed("Expected a local encrypted QR") }
        }
        let connection = try await Server.pair(invitation, attempt: UUID())
        let server = Server(connection: connection)
        let workspace = Workspace(server: server, file: nil)
        defer { workspace.suspend() }
        if mode == "sample" {
            try await PreviewSeed.prepare(server)
            try await workspace.refresh()
            guard let chief = workspace.peers.first(where: { $0.chiefOfStaff == true }) else { throw CheckFailed("Missing preview chief") }
            try check(chief.name == "MausBot" && workspace.peers.filter { !$0.isGroup }.count == 5, "Interactive preview has five Bots and the original identity")
            try check(workspace.peers.contains { $0.isGroup && $0.name == "发布小组" }, "Sample group ready")
            workspace.connect()
            try await wait("Preview session can manage its own Bots") { workspace.online && workspace.admin }
            workspace.open(chief)
            try await wait("Preview opens with the Chinese sample reply") {
                workspace.history.messages.contains { !$0.isMine && $0.text?.contains("拍照") == true } && !workspace.working
            }
            workspace.draft = Draft(text: "那就两点。先帮我整理一份议程。")
            workspace.send()
            try await wait("Preview can send a follow-up and receive Markdown") {
                workspace.history.messages.contains { !$0.isMine && $0.text?.contains("放进日历邀请吗？") == true } && !workspace.working
            }
            if let path = ProcessInfo.processInfo.environment["MAUS_IOS_SAMPLE_OUTPUT"] {
                try await workspace.refresh()
                let snapshot = PreviewSeed.Snapshot(peers: workspace.peers, messages: workspace.history.messages)
                try JSONEncoder().encode(snapshot).write(to: URL(filePath: path), options: .atomic)
            }
            return
        }
        let fleet = try await server.fleet()
        try check(!fleet.bots.isEmpty, "Paired fleet")
        workspace.connect()
        do {
            try await wait("SSE hello and snapshot") { workspace.online && !workspace.peers.isEmpty }
        } catch {
            print("Handshake failed:", workspace.lastError ?? "timeout")
            throw error
        }
        guard let peer = workspace.peers.first else { throw CheckFailed("Missing bot") }
        let id = peer.threadId
        if mode == "voice" {
            workspace.open(peer)
            try await wait("Live test has a primary chat") { !workspace.loading && workspace.admin }
            let configuration: ClientConfig = try await server.get("config")
            try check(configuration.live?.configured == true && configuration.live?.peerConnection == true, "iOS can check the configured call provider")
            let before: LiveLine = try await server.get("live/call")
            try check(before.call == nil, "The voice line starts free")
            let start = try await server.startLive(bot: peer.id, thread: id, sdp: "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n")
            let key = start.call.callId
            try check(start.transport.type == "webrtc" && start.transport.sdp?.nonempty != nil, "iOS exchanged SDP with the isolated fake audio provider")
            try await wait("SSE confirms the iOS call is live") { workspace.liveLine?.call?.callId == key && workspace.liveLine?.call?.status == "live" }
            do {
                _ = try await server.startLive(bot: peer.id, thread: id, sdp: "v=0\r\n")
                throw CheckFailed("Another call displaced the active user")
            } catch ClientError.server(409, _) { try check(true, "A busy voice line cannot be taken over") }
            try await server.endLive(key)
            try await server.endLive(key)
            try await wait("Hangup persisted one record even with a repeated end request") {
                workspace.history.messages.filter { $0.call?.callId == key }.count == 1
            }
            let after: LiveLine = try await server.get("live/call")
            try check(after.call?.active != true, "No orphan call is left on the server")
            return
        }
        if encrypted {
            let skills: SkillMenu = try await server.get(peer.route + "/skills", ["threadId": id])
            try check(skills.enabled.allSatisfy { $0.enabled == true }, "Companion can read enabled skills")
            await workspace.phoneBridge.loadOverview(in: workspace)
            try check(workspace.phoneBridge.overview != nil && workspace.phoneBridge.overviewError == nil,
                      "Companion can read connections overview without secrets")
            workspace.phoneBridge.setPermissionOverride(.authorized(grant: "full"), for: .alarms)
            await workspace.phoneBridge.setEnabled(true, for: .alarms, in: workspace)
            try check(workspace.phoneBridge.syncIssue == nil && !workspace.phoneBridge.phoneNotOffered &&
                      workspace.local.phoneRegistered,
                      "Companion phone registers its enabled capabilities via /api/phones/self")
            await workspace.phoneBridge.setEnabled(false, for: .alarms, in: workspace)
            try check(!workspace.local.phoneRegistered && workspace.phoneBridge.syncIssue == nil,
                      "Disabling the last phone capability removes /api/phones/self")
        }
        let key = "iOS-" + UUID().uuidString
        if mode == "basic" || mode == "companion" {
            workspace.local.cache([Message(id: "cache-only", role: "bot", kind: "text", text: "上次的离线记录", at: 1)],
                                  hasMore: true, in: id)
            workspace.open(peer)
            try check(workspace.history.messages.first?.id == "cache-only", "Cached page visible before first history response")
            workspace.suspend()
            workspace.connect()
            try await wait("Interrupted first page reloads even on a resumed stream") {
                workspace.online && workspace.readTarget(visible: true) != nil &&
                    !workspace.history.messages.contains { $0.id == "cache-only" }
            }
        } else {
            workspace.open(peer)
        }
        try await wait("Initial page loaded") { !workspace.loading && !workspace.history.messages.isEmpty }
        if mode == "goal" {
            do {
                let _: SkillMenu = try await server.get(peer.route + "/skills", ["threadId": id])
                throw CheckFailed("Unexpected skills access")
            } catch ClientError.server(403, _) { try check(true, "Client-only device cannot list admin skills") }
            let admin = try await Server.pair(Invitation(address: address, code: adminCode), attempt: UUID())
            let editor = Server(connection: admin)
            let menu: SkillMenu = try await editor.get(peer.route + "/skills", ["threadId": id])
            try check(menu.enabled.allSatisfy { $0.enabled == true }, "Skill suggestions use the current thread")
            try await botMemory(editor, peer: peer)
            let cancelled = try await editor.offer(administrator: false)
            try check(try await editor.offerOpen(cancelled.id), "An admin phone can issue an ordinary one-use invitation")
            try await editor.cancelOffer(cancelled.id)
            try check(try await !editor.offerOpen(cancelled.id), "Refreshing retires the original invitation")
            let next = try await editor.offer(administrator: false)
            let known = try await editor.deviceSessions()
            let invitation = try Invitation(address: address, code: next.code)
            let second = try await Server.pair(invitation, attempt: UUID())
            let devices = try await editor.deviceSessions()
            try check(devices.count == known.count + 1 && next.id != cancelled.id, "A fresh code connects one new phone")
            try check(try await !editor.offerOpen(next.id), "Redeemed offer no longer listed")
            do {
                _ = try await Server.pair(invitation, attempt: UUID())
                throw CheckFailed("Pairing replay succeeded")
            } catch ClientError.server(401, _) { try check(true, "One-use code cannot be redeemed twice") }
            let phone = Server(connection: second)
            do {
                _ = try await phone.offer(administrator: true)
                throw CheckFailed("Client-only privilege escalation")
            } catch ClientError.server(403, _) { try check(true, "Client-only phone cannot issue invitations") }
            do {
                let payload = try JSONEncoder().encode(PhoneRegistrationPayload(
                    installId: "client-only-1234", name: "Guest iPhone", platform: "ios",
                    appVersion: "1.0", timeZone: "UTC", capabilities: ["calendar": "full"]
                ))
                struct Reg: Decodable { let phone: PhoneJSON? }
                let _: Reg = try await phone.sendJSON("phones/self", body: payload, method: "PUT")
                throw CheckFailed("Client-only phone registered as owner phone")
            } catch ClientError.server(403, _) { try check(true, "Client-only phone cannot register personal phone apps") }
            let adminOverview: ConnectionsOverview = try await editor.get("connections/overview")
            try check(adminOverview.customMcp.isEmpty, "Admin phone reads connections overview")
            let disabled = try await phone.registerPush(Data(repeating: 27, count: 32), environment: "sandbox", bundleID: "app.mausbot.fixture")
            try check(disabled.push != "on" && disabled.relay == "off", "A signed-out relay cannot be presented as a working push service")
            try await phone.change("push/device", method: "DELETE")
            try await phone.change("auth/logout")
            try await editor.change("auth/logout")
            workspace.draft = Draft(text: "/goal ")
            try check(!workspace.canSend, "Goal without an instruction stays a draft")
            workspace.draft = Draft(text: "/goal 只测试目标卡状态")
            workspace.send()
            guard let goal = workspace.pending.first else { throw CheckFailed("Expected a pending goal") }
            try await wait("Goal card received and working") {
                workspace.pending.isEmpty && workspace.history.messages.contains { $0.goalRun?.running == true }
            }
            let goalReceipt = try await goal.send(using: server)
            try check(goalReceipt.message?.channelMode == "goal" && goalReceipt.message?.text == "只测试目标卡状态",
                      "Goal retry uses the same send ID and strips the command")
            workspace.draft = Draft(text: "/goal 另一个目标")
            try check(!workspace.canSend, "An active goal blocks duplicate starts")
            workspace.draft = Draft()
            await workspace.stop()
            try await wait("Stop updates the original goal card", seconds: 18) {
                workspace.history.messages.contains { $0.goalRun?.status == "stopped" }
            }
            let saved = try await server.history(id)
            try check(saved.messages.filter { $0.sendId == goal.id }.count == 1 &&
                      saved.messages.filter { $0.goalRun != nil }.count == 1, "One durable goal receipt after replay and stop")
            workspace.suspend()
            try await server.change("auth/logout")
            return
        }
        if mode == "documents" {
            workspace.draft = Draft(text: "给我本周的记录和插图。")
            workspace.send()
            try await wait("Bot delivers document links over SSE") {
                workspace.history.messages.contains { $0.text?.contains("ios-assets/") == true && !$0.isMine }
            }
            guard let message = workspace.history.messages.first(where: { $0.text?.contains("ios-assets/") == true }),
                  let user = workspace.history.messages.last(where: \.isMine) else { throw CheckFailed("Missing linked files") }
            let files = MessageContent(message).files
            guard let note = files.first(where: { $0.filename == "资料 A.txt" }),
                  let art = files.first(where: { $0.filename == "illustration.png" }) else {
                throw CheckFailed("Did not resolve documents " + files.map(\.filename).joined(separator: ", "))
            }
            let url = try await server.export(note, thread: id, message: message.id)
            defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
            let body = try String(contentsOf: url, encoding: .utf8)
            try check(url.lastPathComponent == "资料 A.txt" && body == "周五下午两点。", "Download preserves Chinese filenames and spaces")
            let inventory = ImageInventory(thread: id, messages: workspace.history.messages)
            workspace.thumbnails.prefetch(inventory.near(user.id), using: server)
            try await wait("Nearby linked illustration is decoded before scrolling into view") {
                workspace.thumbnails.cached(art, thread: id, message: message.id) != nil
            }
            let pixels = try await workspace.thumbnails.load(art, thread: id, message: message.id, using: server, online: false)
            try check(pixels.width == 720 && pixels.height == 720, "Linked illustration uses the authorized message file route")
            let offline = try await workspace.thumbnails.originals.data(for: ChatImage(file: art, thread: id, message: message.id),
                                                                        using: server, online: false)
            try check(Upload.thumbnail(offline, bound: 1024)?.width == 1024, "A preloaded thumbnail keeps the complete original")
            do {
                _ = try await server.download(note, thread: id, message: user.id)
                throw CheckFailed("Wrong message context could download a linked file")
            } catch ClientError.server(403, _) { try check(true, "Files stay bound to their originating message") }
            workspace.suspend()
            try await server.change("auth/logout")
            return
        }
        if mode == "relaunch" {
            workspace.suspend()
            let session = try await Server.pair(Invitation(address: address, code: adminCode), attempt: UUID())
            try await relaunch(server, editor: Server(connection: session), peer: peer)
            return
        }
        if mode == "receipts" {
            try await recovery(workspace)
            workspace.suspend()
            try await server.change("auth/logout")
            return
        }
        if mode == "stream" || mode == "request" {
            try await live(workspace, mode: mode!)
            if mode == "request" {
                let admin = try await Server.pair(Invitation(address: address, code: adminCode), attempt: UUID())
                let owner = Server(connection: admin)
                try await groupQueue(workspace, using: owner)
                try await owner.change("auth/logout")
            }
            workspace.suspend()
            try await server.change("auth/logout")
            return
        }
        workspace.setDraft(Draft(text: key), in: id)
        workspace.send()
        guard let sent = workspace.pending.first else { throw CheckFailed("No optimistic item") }
        try await wait("Saved message replaced optimistic row") {
            workspace.pending.isEmpty && workspace.history.messages.contains { $0.sendId == sent.id }
        }
        try await wait("Reply over SSE") {
            workspace.history.messages.contains { !$0.isMine && $0.kind == "text" && $0.at >= sent.at }
        }
        try await wait("Last message available for visibility checks") { !workspace.working && workspace.readTarget(visible: true) != nil }
        guard let receiptTarget = workspace.readTarget(visible: true) else { throw CheckFailed("Missing read target") }
        try check(workspace.readTarget(visible: false) == nil, "Sheet or inactive scene does not mark messages read")
        workspace.listVisible = true
        try check(workspace.readTarget(visible: true) == nil, "Drawer hides chat from the reader")
        workspace.listVisible = false
        workspace.atBottom = false
        try check(workspace.readTarget(visible: true) == nil, "Scrolling away disarms reads")
        workspace.atBottom = true
        await workspace.markRead(receiptTarget)
        let read = try await server.fleet().bots.first { $0.id == peer.id }
        try check(read?.thread(id)?.lastReadMessageId == receiptTarget.last || read?.lastReadMessageId == receiptTarget.last,
                  "Visible conversation advances the server read cursor")
        let duplicate = try await sent.send(using: server)
        let saved = try await server.history(id)
        try check(saved.messages.filter { $0.sendId == sent.id }.count == 1 && duplicate.message?.sendId == sent.id, "Same sendId never doubles the turn")
        try await scheduling(on: server, owner: peer.id)
        let hits: ResultPage = try await server.get("search", ["q": key, "limit": "10"])
        try check(hits.hits.contains { $0.threadId == id }, "Search reaches sent message")
        workspace.suspend()
        if encrypted { await server.disconnect() }
        let second = Outgoing(peer: peer, thread: id, draft: Draft(text: "恢复测试 " + key))
        _ = try await second.send(using: server)
        workspace.connect()
        try await wait("Missed turn recovered after background") {
            workspace.history.messages.contains { $0.sendId == second.id }
        }
        try check(workspace.history.messages.filter { $0.sendId == sent.id }.count == 1, "Replay is idempotent")
        try await wait("Quiet before suspending an up-to-date cursor") { workspace.online && !workspace.working }
        try await Task.sleep(for: .milliseconds(450))
        workspace.suspend()
        let stale = "local-stale-" + key
        workspace.peers[0].name = stale
        workspace.queues[id] = [QueueEntry(queueId: stale, text: "pending")]
        workspace.draft = Draft(text: "切换网络之前的草稿")
        workspace.connect()
        try await wait("Reconnect reconciles a stale roster and queues even without new events", seconds: 5) {
            workspace.online && workspace.peers.first?.name == peer.name && workspace.queue.isEmpty
        }
        try check(workspace.draft.text == "切换网络之前的草稿" &&
                  workspace.history.messages.filter { $0.sendId == second.id }.count == 1,
                  "Refreshing the list keeps drafts and the conversation intact")
        workspace.reconnect()
        try await wait("Replacing the active transport reconnects with the same draft and history") {
            workspace.online && workspace.draft.text == "切换网络之前的草稿" &&
                workspace.history.messages.filter { $0.sendId == second.id }.count == 1
        }
        workspace.draft = Draft()
        let payload = encrypted ? Data(repeating: 65, count: 3_145_767) : Data(key.utf8)
        let file = try await server.upload(payload, name: "iOS QA+.txt", mime: "text/plain", image: false, uploadID: UUID().uuidString)
        let outgoing = Outgoing(peer: peer, thread: id, draft: Draft(text: "文件", files: [file], replyID: duplicate.message?.id))
        _ = try await outgoing.send(using: server)
        try await wait("File and quote delivered", seconds: 20) {
            workspace.history.messages.contains { $0.sendId == outgoing.id }
        }
        guard let row = workspace.history.messages.first(where: { $0.sendId == outgoing.id }) else { throw CheckFailed("File missing") }
        let bytes = try await server.download(file, thread: id, message: row.id)
        try check(bytes == payload, "Authenticated file round trip")
        let decoded = MessageContent(row)
        try check(decoded.text == "文件" && decoded.files.first?.path == file.path, "Native parser recognizes Web attachment tags")
        let target = try await server.export(file, thread: id, message: row.id)
        try check(try Data(contentsOf: target) == bytes, "Shared file uses authenticated download")
        try FileManager.default.removeItem(at: target.deletingLastPathComponent())
        if encrypted {
            try check(connection.routes != nil, "Transport identity is retained")
            try await wait("Desktop mode selected with model catalog") { workspace.companion && workspace.engines != nil }
            try await wait("Companion returned to idle") { !workspace.working }
            guard let engine = workspace.engines?.instances.first, let model = engine.models?.options.first(where: {
                $0.id != peer.modelSelection?.model && $0.needsCliUpdate == nil && $0.orgBlocked != true && !$0.id.contains("[")
            }) else { throw CheckFailed("No available desktop engine") }
            try await workspace.changeModel(peer, to: ModelChoice(instanceId: engine.id, model: model.id))
            try check(workspace.selected?.modelSelection?.model == model.id, "Companion model saved")
            let _: Schedule = try await server.get("routines")
            let _: FollowUps = try await server.get(peer.route + "/followups", ["view": "summary"])
            try check(true, "Companion schedule and follow-ups")
            workspace.suspend()
            await server.disconnect()
            return
        }
        let _: Schedule = try await server.get("routines")
        let _: Inbox = try await server.get("inbox")
        try check(true, "Routines and inbox decoded")
        try await wait("Bot returns to idle") { !workspace.working }
        let _: FollowUps = try await server.get(peer.route + "/followups", ["view": "summary"])
        try check(true, "Follow-up overview decoded")
        do {
            let _: Engines = try await server.get("instances")
            throw CheckFailed("Client received admin-only engines")
        } catch ClientError.server(403, _) { try check(true, "Client privileges are limited") }
        workspace.suspend()
        let admin = try await Server.pair(Invitation(address: address, code: adminCode), attempt: UUID())
        try await administration(Server(connection: admin), client: server, first: peer)
        try await server.change("auth/logout")
        do {
            _ = try await server.fleet()
            throw CheckFailed("Revoked session still succeeded")
        } catch ClientError.server(401, _) { try check(true, "Revoked token rejected") }
    }
}

extension Smoke {
    private static func botMemory(_ server: Server, peer: Peer) async throws {
        let overview: BotMemory = try await server.get(peer.route + "/memory")
        try check(overview.botId == peer.id && overview.index.maxBytes > 0, "Memory overview scoped to the requested Bot")
        let original = try await server.memoryFile("MEMORY.md", peer: peer)
        let text = original.text + "\n验证记忆保存与冲突检查"
        let edited = try await server.saveMemory(original, text: text, peer: peer)
        try check(edited.hash != original.hash && edited.text == text, "An admin can edit the temporary Bot's memory")
        do {
            _ = try await server.saveMemory(original, text: "stale edit", peer: peer)
            throw CheckFailed("Stale memory overwrote the current revision")
        } catch ClientError.server(409, _) {
            try check(try await server.memoryFile(original.path, peer: peer).text == text, "A stale editor cannot overwrite a later memory revision")
        }
        let changes: BotMemory.Journal = try await server.get(peer.route + "/memory/journal", ["limit": "80"])
        try check(changes.entries.contains { $0.path == original.path && $0.actor == "person" && $0.added > 0 },
                  "The memory journal returns the saved edit and diff")
    }

    private static func scheduling(on server: Server, owner: String) async throws {
        struct Response: Decodable { let routine: Schedule.Routine }
        var plan = RoutinePlan(owner: owner)
        plan.name = "周报测试"
        plan.prompt = "本地禁用的验收样例"
        plan.date = Date.now.addingTimeInterval(7 * 86400)
        var payload = plan.fields
        payload["enabled"] = false
        let created: Response = try await server.post("routines", payload)
        let item = created.routine
        try check(!item.enabled && item.botId == owner && item.schedule?.type == "once", "Disabled one-time routine survives round trip")
        var change = RoutinePlan(owner: owner, original: item)
        change.frequency = .weekly
        change.weekdays = [0, 2, 4]
        let weekly = try await change.save(on: server)
        try check(weekly.schedule?.weekdays == [0, 2, 4] && weekly.schedule?.time == change.pattern.time &&
                  !weekly.enabled && weekly.prompt == item.prompt, "Weekly change preserves prompt and pause state")
        change.name = "旧版本"
        do {
            _ = try await change.save(on: server)
            throw CheckFailed("A stale editor changed a saved routine")
        } catch ClientError.server(409, _) { try check(true, "Stale routine edit refused") }
        try await server.change("routines/" + item.id, method: "DELETE")
        let final: Schedule = try await server.get("routines")
        try check(!final.routines.contains { $0.id == item.id }, "Only the disabled fixture routine was removed")
    }

    @MainActor static func administration(_ server: Server, client: Server, first: Peer) async throws {
        let workspace = Workspace(server: server, file: nil)
        workspace.connect()
        defer { workspace.suspend() }
        try await wait("Admin scope and model options") { workspace.admin && workspace.engines?.instances.first?.models != nil }
        let key = "iOS QA " + UUID().uuidString.prefix(5)
        let profile: [String: any Sendable] = [
            "name": key, "description": "隔离的验收 Bot", "settings": ["mascotBody": "glyph-star-blue", "color": "blue"]
        ]
        let created: Workspace.UpdatedOwner = try await server.post("bots", profile)
        guard let peer = created.bot else { throw CheckFailed("Missing created bot") }
        try check(peer.mascotBody == "glyph-star-blue" && peer.color == "blue", "Created Bot has correct glyph and palette")
        try await client.change(peer.route + "/profile", ["name": key + " 改"], method: "PATCH")
        try await client.change(peer.route, ["mascotBody": "glyph-hex-green", "color": "green"], method: "PATCH")
        try await workspace.refresh()
        let updated = workspace.peers.first { $0.id == peer.id }
        try check(updated?.name == key + " 改" && updated?.mascotBody == "glyph-hex-green" && updated?.color == "green", "Profile changes survive fleet refresh")
        workspace.install(updated ?? peer)
        try await wait("New bot opens") { workspace.selectedID == peer.id && !workspace.loading }
        let old = peer.threadId
        workspace.draft = Draft(text: "草稿")
        let seed: SeedThread = try await client.post(peer.route + "/tasks", [:])
        try await workspace.refresh()
        guard let id = seed.task?.id, let current = workspace.selected else { throw CheckFailed("Missing inbox example") }
        try check(workspace.open(current, thread: id, fromInbox: true) && old != id && workspace.draft == Draft() &&
                  workspace.local.drafts[old]?.text == "草稿", "Opening an inbox thread keeps the main draft separate")
        try await wait("Inbox conversation loads") { workspace.thread == id && !workspace.loading }
        guard let engine = workspace.engines?.instances.first, let option = engine.models?.options.first(where: {
            $0.id != peer.modelSelection?.model && $0.needsCliUpdate == nil && $0.orgBlocked != true && !$0.id.contains("[")
        }) else { throw CheckFailed("No additional model") }
        let pick = ModelChoice(instanceId: engine.id, model: option.id)
        try await workspace.changeModel(peer, to: pick)
        let changed = try await server.fleet().bots.first { $0.id == peer.id }
        try check(changed?.modelSelection?.model == pick.model && changed?.thread(old)?.modelSelection?.model == pick.model
                  && changed?.thread(id)?.modelSelection?.model == pick.model, "A model switch covers the Bot and both threads")
        try await conversation(workspace, peer: peer, thread: id)
        workspace.suspend()
        let room = try await RoomRequest(name: "测试群聊", memberIDs: [peer.id, first.id]).submit(on: client)
        try check(room.memberIds?.contains(peer.id) == true, "Client creates a group")
        try await group(client, peer: room, member: updated ?? peer)
        try await server.change("auth/logout")
    }

    @MainActor static func conversation(_ model: Workspace, peer: Peer, thread: String) async throws {
        let server = model.server
        model.draft = Draft(text: "第一版")
        model.send()
        let id = model.lastSendID
        try await wait("Bot accepted new conversation message") { model.history.messages.contains { $0.sendId == id } }
        guard let first = model.history.messages.first(where: { $0.sendId == id }) else { throw CheckFailed("User line missing") }
        try await wait("First response settled") {
            model.history.messages.contains { !$0.isMine && $0.kind == "text" && $0.at >= first.at } && !model.working
        }
        guard let reply = model.history.messages.last(where: { !$0.isMine && $0.kind == "text" }) else { throw CheckFailed("No reply available") }
        await model.setPin(first.id, pinned: true, in: thread)
        try check(model.pinnedMessages == [first.id], "Pin a message")
        await model.setPin(reply.id, pinned: true, in: thread)
        let pins: Page = try await server.get("threads/\(thread)/messages", ["view": "pins"])
        try check(pins.messages.map(\.id) == [reply.id, first.id] && model.pinnedMessages == [reply.id, first.id],
                  "Multiple pins are newest first")
        await model.setPin(first.id, pinned: false, in: thread)
        try check(model.pinnedMessages == [reply.id], "Remove a non-leading pin without touching the latest")
        await model.setPin(reply.id, pinned: false, in: thread)
        try check(model.pinnedMessages.isEmpty, "Unpin a message")
        await model.react(to: reply, emoji: "👍")
        let page = try await server.history(thread)
        try check(page.messages.contains { $0.id == reply.id && $0.reactions?.first?.emoji == "👍" }, "Reaction is stored")
        model.edit(first)
        try check(model.draft.editID == first.id, "Begin editing a sent message")
        model.draft.text = "第二版"
        model.send()
        try await wait("Edited branch replaces old messages") {
            model.pending.isEmpty && model.history.messages.contains { $0.text == "第二版" } &&
                !model.history.messages.contains { $0.id == first.id }
        }
        try await wait("Edited response settled") { !model.working && model.history.messages.last?.role == "bot" }
        guard let second = model.history.messages.first(where: { $0.text == "第二版" }) else {
            throw CheckFailed("Edited version missing")
        }
        let versions = Branch(peer: peer, thread: thread, current: second, target: second.id)
        let list = try await versions.versions(using: server)
        try check(list.map(\.id) == [second.id, first.id], "Edit history contains just the two sibling versions")
        let preview = Branch(peer: peer, thread: thread, current: nil, target: first.id)
        let old = try await preview.versions(using: server)
        try check(old.map(\.id) == [first.id] && !model.history.messages.contains(where: { $0.id == first.id }),
                  "Opening an older search match leaves the active branch unchanged")
        model.draft = Draft(text: "留在输入框")
        try await model.selectVersion(first.id, in: preview)
        try await wait("Switch to the first branch and its response") {
            !model.loading && model.history.messages.contains { $0.id == reply.id } &&
                !model.history.messages.contains { $0.id == second.id } && model.focus?.message == first.rowID
        }
        try await model.selectVersion(second.id, in: Branch(peer: peer, thread: thread, current: first, target: first.id))
        try await wait("Restore the edited branch, preserve the new draft") {
            !model.loading && model.history.messages.contains { $0.id == second.id } &&
                model.draft.text == "留在输入框" && model.focus?.message == second.rowID
        }
        let other = Workspace(server: server, file: nil)
        other.connect()
        defer { other.suspend() }
        try await wait("A second view is connected") { other.online }
        other.open(peer, thread: thread)
        try await wait("The other view starts on the edited branch") {
            !other.loading && other.history.messages.contains { $0.id == second.id }
        }
        other.draft = Draft(text: "独立的草稿")
        try await model.selectVersion(first.id, in: preview)
        try await wait("Branch changes propagate over SSE without moving another draft") {
            !other.loading && other.draft.text == "独立的草稿" && other.history.messages.contains { $0.id == first.id }
                && !other.history.messages.contains { $0.id == second.id }
        }
        let image = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")!
        let prepared = try await Upload.photo(image)
        let photo = try await server.upload(prepared.data, name: "验收.png", mime: prepared.mime,
                                            image: true, uploadID: UUID().uuidString)
        let bytes = try await server.download(photo, thread: thread, message: "")
        try check(!bytes.isEmpty && Upload.thumbnail(bytes, bound: 64) != nil, "Image upload and authenticated preview")
        let thumbnail = try await model.thumbnails.load(photo, thread: thread, message: "", using: server)
        try check(thumbnail.width == 1 && model.thumbnails.cached(photo, thread: thread, message: "saved") === thumbnail,
                  "A committed image can reuse the decoded draft thumbnail")
        try check(other.thumbnails.cached(photo, thread: thread, message: "") == nil, "No thumbnail crosses workspace boundaries")
        model.suspend()
        try check(model.thumbnails.cached(photo, thread: thread, message: "") == nil, "Suspending releases the thumbnail cache")
    }

    @MainActor static func relaunch(_ server: Server, editor: Server, peer: Peer) async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = LocalFile(connection: server.connection, directory: folder)
        let before = Workspace(server: server, file: file)
        defer { before.suspend() }
        before.connect()
        try await wait("Local workspace accepts the isolated session") { before.online }
        before.open(peer)
        try await wait("First page ready for cold launch") { before.readTarget(visible: true) != nil }
        let upload = try await server.upload(Data("附件内容".utf8), name: "说明.txt", mime: "text/plain",
                                             image: false, uploadID: UUID().uuidString)
        let note = Draft(text: "下一条 @朋友", files: [upload], replyID: before.history.lastID, nodes: [.init(id: "peer", name: "朋友", start: 4)])
        before.draft = Draft(text: "收到回执前关闭")
        before.send()
        guard let sent = before.pending.first else { throw CheckFailed("Missing durable outgoing item") }
        before.draft = note
        before.suspend()
        let interrupted = try file.load()
        try check(interrupted.pending == [sent] && interrupted.activeThread == peer.threadId &&
                  interrupted.drafts[peer.threadId] == note, "A send followed by immediate suspension preserves the next rich draft and retry ID")
        try await wait("Server accepted the send while its event stream was suspended") {
            before.pending.isEmpty && before.sending.isEmpty
        }
        let restoredFile = LocalFile(connection: server.connection, directory: folder.appending(path: "relaunch"))
        try restoredFile.write(interrupted)
        let after = Workspace(server: Server(connection: server.connection), file: restoredFile)
        defer { after.suspend() }
        try check(after.thread == peer.threadId && after.pending == [sent] && after.draft == note &&
                  after.history.messages == interrupted.cached(peer.threadId)?.messages && after.readTarget(visible: true) == nil,
                  "Cold launch restores offline content without reading or resending")
        after.connect()
        try await wait("Reconnect resolves a missing receipt from history and keeps the newer draft") {
            after.online && !after.working && after.pending.isEmpty && after.draft == note &&
                after.history.messages.filter { $0.sendId == sent.id }.count == 1 && after.history.messages.last?.isMine == false
        }
        after.deliver(sent)
        after.suspend()
        let recovered = try restoredFile.load()
        try check(recovered.pending.isEmpty && recovered.drafts[peer.threadId] == note &&
                  recovered.cached(peer.threadId)?.messages.filter { $0.sendId == sent.id }.count == 1,
                  "Reconciled receipt survives another suspension without replay")
        let added: SeedThread = try await editor.post(peer.route + "/tasks", [:])
        guard let id = added.task?.id, id != peer.threadId else { throw CheckFailed("Missing temporary thread") }
        after.connect()
        try await wait("Second conversation arrives from the desktop") {
            after.online && after.selected?.thread(id) != nil
        }
        guard let owner = after.selected else { throw CheckFailed("Missing thread owner") }
        after.open(owner, thread: id, fromInbox: true)
        try await wait("Temporary conversation loads") { after.thread == id && !after.loading && after.draft == Draft() }
        try await after.loadPage()
        after.draft = Draft(text: "保留在原位置")
        after.suspend()
        try await editor.change(peer.route + "/tasks/" + id, method: "DELETE")
        after.connect()
        try await wait("A conversation deleted by another device exits safely while its Bot remains", seconds: 5) {
            after.online && after.selectedID == nil && after.listVisible && after.thread.isEmpty &&
                after.history.messages.isEmpty && after.peers.contains { $0.id == peer.id }
        }
        try check(after.local.drafts[id]?.text == "保留在原位置" && after.local.drafts[peer.threadId] == note &&
                  after.local.cached(id) == nil && after.local.cached(peer.threadId)?.messages.isEmpty == false,
                  "Invalidated history is evicted without overwriting drafts")
        try check(after.jump(owner: peer.id, thread: peer.threadId, fromInbox: true) && after.draft == note &&
                  !after.history.messages.isEmpty,
                  "Surviving conversation still opens with its own draft")
        after.suspend()
        try await server.change("auth/logout")
        after.connect()
        try await wait("Revoked credentials close a previously cached session") { after.status == .revoked && after.closed }
        after.accept(sent.optimistic, in: peer.threadId)
        after.setDraft(note, in: peer.threadId)
        after.suspend()
        let erased = try restoredFile.load()
        try check(erased.drafts.isEmpty && erased.cachedThreads.isEmpty && erased.peers.isEmpty && after.history.messages.isEmpty,
                  "Late changes cannot recreate local state for a revoked account")
        try await editor.change("auth/logout")
    }

    @MainActor static func recovery(_ model: Workspace) async throws {
        let scenarios = ["HTTP before replay", "SSE before delayed HTTP", "Dropped receipt", "Failure followed by explicit retry"]
        let thread = model.thread
        var keys = Set<String>()
        for index in 1...20 {
            let scenario = (index - 1) % scenarios.count
            let expected = "已完成测试 \(index)"
            model.notice = nil
            model.draft = Draft(text: "网络测试 \(index)")
            model.send()
            guard let sent = model.pending.first, keys.insert(sent.id).inserted else { throw CheckFailed("Expected a new pending send") }
            model.draft = Draft(text: "下一条 \(index)")
            if scenario == 0 || scenario == 2 {
                model.suspend()
                try await wait(scenarios[scenario] + " recovers with SSE paused") {
                    !model.sending.contains(sent.id) && model.pending.isEmpty &&
                        model.history.messages.contains { $0.sendId == sent.id }
                }
                model.connect()
            } else if scenario == 1 {
                try await wait("SSE commits before the slow receipt") {
                    model.sending.contains(sent.id) && model.pending.isEmpty &&
                        model.history.messages.contains { $0.sendId == sent.id }
                }
            } else {
                try await wait("Unavailable service leaves one retryable row") {
                    model.pending == [sent] && !model.sending.contains(sent.id)
                }
                model.deliver(sent)
                model.deliver(sent)
            }
            try await wait("Recovery round \(index) received one completed reply", seconds: 15) {
                model.online && !model.working && model.pending.isEmpty && !model.sending.contains(sent.id) &&
                    model.history.messages.contains { $0.kind == "text" && $0.text == expected }
            }
            let duplicate = try await sent.send(using: model.server)
            guard duplicate.message?.sendId == sent.id, model.draft.text == "下一条 \(index)",
                  model.history.messages.filter({ $0.sendId == sent.id }).count == 1
            else { throw CheckFailed("Late receipt duplicated the turn or changed the next draft") }
        }
        let saved = try await model.server.history(thread)
        let accepted = saved.messages.filter(\.isMine)
        let replies = saved.messages.filter { !$0.isMine && $0.kind == "text" }
        try check(accepted.count == 20 && Set(accepted.compactMap(\.sendId)) == keys, "20 unique sends persisted on the server")
        try check(replies.count == 20 && Set(replies.compactMap(\.text)).count == 20, "20 real fake-engine turns without duplicate execution")
        let ids = saved.messages.map(\.id)
        do {
            try await wait("Server and client agree on the complete ordered transcript", seconds: 3) {
                ids == model.history.messages.map(\.id)
            }
        } catch {
            let client = model.history.messages
            let order = Dictionary(uniqueKeysWithValues: ids.enumerated().map { ($1, $0) })
            print("Expected", ids.count, "got", client.count)
            print("Order", client.map { order[$0.id].map(String.init) ?? $0.kind }.joined(separator: ","))
            print("Missing", saved.messages.enumerated().filter { !client.map(\.id).contains($0.element.id) }.map { "\($0.offset) " + $0.element.kind })
            throw error
        }
    }

    @MainActor static func group(_ server: Server, peer: Peer, member: Peer) async throws {
        let id = peer.threadId
        var first: Message?
        var unconfirmed: Outgoing?
        for index in 1...90 {
            let line = Outgoing(peer: peer, thread: id, draft: Draft(text: "历史 \(index)"))
            let receipt = try await line.send(using: server)
            guard let saved = receipt.message else { throw CheckFailed("Group receipt missing for row \(index)") }
            if index == 2 { first = saved; unconfirmed = line }
        }
        guard let first, let unconfirmed else { throw CheckFailed("Missing group line") }
        let model = Workspace(server: server, file: nil)
        defer { model.suspend() }
        model.connect()
        try await wait("Group appears in fleet") { model.online && model.peers.contains(where: { $0.id == peer.id }) }
        model.open(peer)
        try await wait("History limited to 80 messages") { model.history.messages.count == 80 && model.history.hasMore }
        await model.setPin(first.id, pinned: true, in: id)
        try check(model.pinnedMessages == [first.id], "Direct group pin")
        await model.setPin(first.id, pinned: false, in: id)
        try check(model.pinnedMessages.isEmpty, "Direct group unpin")
        model.local.pending = [unconfirmed]
        try await model.older()
        try check(model.history.messages.count == 90 && !model.history.hasMore && model.pending.isEmpty,
                  "Earlier messages resolve pending receipts without duplicating rows")
        model.local.pending = [unconfirmed]
        try await model.loadPage(message: first.id)
        try check(model.pending.isEmpty, "An older search window resolves a pending receipt outside the latest page")
        try check(model.browsing && model.focus?.message == first.rowID && model.history.messages.last?.text == "历史 90", "Jump directly to an old result without losing the live tail")
        let next = Outgoing(peer: peer, thread: id, draft: Draft(text: "新的消息"))
        _ = try await next.send(using: server)
        try await wait("Live arrival while reading an older page") { model.history.messages.last?.sendId == next.id }
        try check(!model.displayed.messages.contains { $0.sendId == next.id } && !model.atBottom, "Old page remains stable and unread")
        try check(model.readTarget(visible: true) == nil, "History window suppresses the new read cursor")
        model.showLatest()
        try check(!model.browsing && model.displayed.messages.last?.sendId == next.id, "Return to latest")
        model.draft = Draft(text: "@" + member.name + " 帮我核对", nodes: [.init(id: member.id, name: member.name, start: 0)])
        model.send()
        try await wait("Group mention and response") {
            model.pending.isEmpty && model.history.messages.contains { $0.from?.botId == member.id && $0.kind == "text" }
        }
    }
}

extension Smoke {
    @MainActor static func live(_ model: Workspace, mode: String) async throws {
        model.draft = Draft(text: "验证 " + mode)
        model.send()
        try await wait("Turn begins — " + mode) { model.working && model.pending.isEmpty }
        if mode == "stream" {
            try await wait("Partial response rendered before commit") { model.history.live.first?.text?.isEmpty == false }
            let partial = model.history.live.first!.text!
            let expected = String(repeating: "Swift 流式测试 🐭 ", count: 8) + "完成。"
            try check(expected.hasPrefix(partial) && partial != expected, "Unicode stream assembled in order")
            try await wait("Final answer replaces the stream, exactly once") {
                model.history.messages.filter { $0.text == expected }.count == 1 && !model.working && model.history.live.isEmpty
            }
        } else {
            try await wait("Permission card received") { !model.history.openCards.isEmpty }
            let request = model.history.openCards[0]
            try check(request.card?.permission == true && request.card?.needsDesktop == false, "Permission and persistent proposals are distinct")
            try await model.respond(request, behavior: "deny", answer: nil)
            try await wait("Answered card leaves the action dock") { model.history.openCards.isEmpty }
            do {
                try await model.respond(request, behavior: "allow", answer: nil)
                throw CheckFailed("Stale approval accepted")
            } catch ClientError.server(409, _) { try check(true, "Stale action prevented") }
            model.draft = Draft(text: "在运行时补充要求")
            model.send()
            let steer = model.lastSendID
            try await wait("Busy send uses native steering when supported") {
                model.history.messages.contains { $0.sendId == steer } && model.pending.isEmpty
            }
            // The host queues non-steerable API input but immediately records the same input from a person.
            let fixture = Server(connection: Connection(origin: model.server.connection.origin,
                                                        token: "", deviceID: "", serverName: "Fixture"))
            let queuedLine = Outgoing(peer: model.selected!, thread: model.thread, draft: Draft(text: "我在哪里？"))
            model.local.pending.append(queuedLine)
            model.draft.text = "保留下一条补充"
            let result = try await queuedLine.send(using: fixture)
            try check(result.queued == true && result.queueId != nil, "Harness queued an API message")
            try await wait("Phone received the queue update") { model.queue.first?.id == result.queueId }
            let queued = model.queue[0]
            await model.queueAction(.cancel(queued))
            try await wait("Queued message cancelled") { model.queue.isEmpty }
            try model.acknowledge(result, for: queuedLine)
            try check(model.queue.isEmpty && model.pending.isEmpty && model.draft.text == "保留下一条补充",
                      "A delayed send response cannot bring back a cancelled entry")
            try await checkQueueOrder(model, fixture: fixture, firstReceipt: result, first: queuedLine)
            await model.stop()
            try await wait("Interrupted turn stops") { !model.working }
        }
    }

    @MainActor static func groupQueue(_ model: Workspace, using admin: Server) async throws {
        guard let first = model.selected else { throw CheckFailed("Missing first Bot") }
        let created: Workspace.UpdatedOwner = try await admin.post("bots", ["name": "排队测试员"])
        guard let member = created.bot else { throw CheckFailed("Missing second Bot") }
        let room = try await RoomRequest(name: "排队的群聊", memberIDs: [first.id, member.id]).submit(on: model.server)
        try await model.refresh()
        model.open(room)
        let id = room.threadId
        try await wait("Group opened for queued follow-ups") { model.thread == id && !model.loading }
        model.draft = Draft(text: "@" + member.name + " 请核对", nodes: [.init(id: member.id, name: member.name, start: 0)])
        model.send()
        try await wait("The room started a member turn") { model.working && model.pending.isEmpty }

        let api = Server(connection: Connection(origin: admin.connection.origin, token: "", deviceID: "", serverName: "Fixture"))
        let line = Outgoing(peer: room, thread: id, draft: Draft(text: "群里的补充内容"))
        model.local.pending.append(line)
        let held = try await line.send(using: api)
        guard let key = held.queueId, held.queued == true else { throw CheckFailed("No room queue receipt") }
        try model.acknowledge(held, for: line)
        try await model.refresh()
        try check(model.pending.isEmpty && model.queue.map(\.id) == [key], "A bot snapshot does not erase a queue receipt for a group")
        model.suspend()
        model.connect()
        try await wait("Group receipt survives stream resumption") { model.online && model.queue.map(\.id) == [key] }
        guard let entry = model.queue.first else { throw CheckFailed("Group queue missing") }
        await model.queueAction(.cancel(entry))
        try model.acknowledge(held, for: line)
        try check(model.queue.isEmpty && model.notice == nil, "Cancelling a queued room message is stable under a late replay")
        let removed = Outgoing(peer: room, thread: id, draft: line.draft)
        model.local.pending.append(removed)
        let receipt = try await removed.send(using: api)
        try model.acknowledge(receipt, for: removed)
        guard let gone = model.queue.first else { throw CheckFailed("Second room receipt missing") }
        try await api.change(room.route + "/queue/" + gone.id, ["threadId": id], method: "DELETE")
        await model.queueAction(.cancel(gone))
        try check(model.queue.isEmpty, "A room cancellation already confirmed elsewhere clears its stale entry")
        model.notice = nil

        let offline = Outgoing(peer: room, thread: id, draft: Draft(text: "离线期间的排队消息"))
        model.local.pending.append(offline)
        let delayed = try await offline.send(using: api)
        try model.acknowledge(delayed, for: offline)
        guard let queueID = delayed.queueId else { throw CheckFailed("Missing offline room receipt") }
        model.suspend()
        try await admin.change(room.route + "/interrupt", ["threadId": id])
        let deadline = ContinuousClock.now + .seconds(10)
        while .now < deadline {
            let saved = try await admin.history(id)
            if saved.messages.contains(where: { $0.queueId == queueID }) { break }
            try await Task.sleep(for: .milliseconds(120))
        }
        try check(model.queue.map(\.id) == [queueID], "Suspended room still has its unconfirmed queue entry")
        try await model.loadPage()
        try check(model.queue.isEmpty && model.history.messages.contains { $0.queueId == queueID && $0.sendId == offline.id },
                  "History retires a room receipt delivered during disconnection")
        try model.acknowledge(delayed, for: offline)
        model.connect()
        try await wait("Interrupted group turn stops") { model.online && !model.working && model.queue.isEmpty }
    }

    @MainActor static func checkQueueOrder(_ model: Workspace, fixture: Server, firstReceipt: Receipt, first: Outgoing) async throws {
        guard let peer = model.selected else { throw CheckFailed("Missing active conversation") }
        let id = model.thread
        let draft = model.draft
        let old = Outgoing(peer: peer, thread: id, draft: first.draft)
        let next = Outgoing(peer: peer, thread: id, draft: first.draft)
        model.local.pending.append(contentsOf: [old, next])
        let left = try await old.send(using: fixture)
        let right = try await next.send(using: fixture)
        guard let leftID = left.queueId, let rightID = right.queueId, leftID != rightID else {
            throw CheckFailed("Expected two independent queue receipts")
        }
        try await wait("Identical queued texts retain different identifiers") {
            model.queue.map(\.id) == [leftID, rightID] && model.pending.count == 2
        }
        guard let stale = model.queue.first, let active = model.queue.last, stale.id == leftID, active.id == rightID else {
            throw CheckFailed("Expected the queue to match both receipts")
        }
        try await fixture.change(peer.route + "/queue/" + leftID, ["threadId": id], method: "DELETE")
        try await wait("Cancellation on another client removes only the chosen item") { model.queue.map(\.id) == [rightID] }
        try model.acknowledge(firstReceipt, for: first)
        try model.acknowledge(left, for: old)
        try check(model.pending == [next] && model.queue.map(\.id) == [rightID], "Replayed and late receipts leave the other send pending")
        model.notice = nil
        await model.queueAction(.cancel(stale))
        try check(model.notice == nil && model.queue.map(\.id) == [rightID], "A stale cancellation prompt does not issue a second deletion")

        let observer = Workspace(server: model.server, file: nil)
        observer.status = .online
        defer { observer.suspend() }
        observer.local.pending = [next]
        try observer.acknowledge(right, for: next)
        try check(observer.queues[id] == nil && observer.local.pending.isEmpty, "A receipt alone never creates a synthetic queue entry")
        try await wait("Missing queue event is recovered from the service snapshot") { observer.queues[id]?.map(\.id) == [rightID] }

        model.suspend()
        await model.queueAction(.cancel(active))
        model.connect()
        try await wait("Reconnect preserves the remaining queue and the next draft") {
            model.online && model.queue.map(\.id) == [rightID] && model.draft == draft && model.pending == [next]
        }
        try model.acknowledge(right, for: next)
        try check(model.pending.isEmpty && model.queue.map(\.id) == [rightID], "A receipt after reconnect does not duplicate the queue")
        let staleBatch = QueueAction.steer(model.queue)
        let extra = Outgoing(peer: peer, thread: id, draft: first.draft)
        let queuedExtra = try await extra.send(using: fixture)
        guard let extraID = queuedExtra.queueId else { throw CheckFailed("Expected a second message to be queued") }
        try await wait("A new receipt changes the batch before confirmation") { model.queue.map(\.id) == [rightID, extraID] }
        await model.queueAction(staleBatch)
        let before = try await fixture.fleet()
        try check(before.botQueuedMessages?[id]?.map(\.id) == [rightID, extraID] && model.notice == nil,
                  "A stale confirmation does not steer newer messages")
        let batch = QueueAction.steer(model.queue)
        try check(batch.target(in: model.queue, group: true) == nil, "Room messages cannot be steered in bulk")
        await model.queueAction(batch)
        try await wait("The final queue is empty on the phone") { model.queue.isEmpty }
        try await wait("One steer delivers the confirmed batch in order") {
            let ids = model.history.messages.compactMap(\.queueId)
            return ids.filter { $0 == rightID || $0 == extraID } == [rightID, extraID]
        }
        let fleet = try await fixture.fleet()
        try check(fleet.botQueuedMessages?[id]?.isEmpty != false && model.draft == draft, "Queue and draft state match the final server result")
    }
}

extension Smoke {
    static func relay(qr: String, local: String) async throws {
        let invite = try Invitation(address: qr, code: "")
        guard let routes = invite.routes, routes.candidates.map(\.route) == [.relay],
              let url = URL(string: local + "/v1/phone"), url.host == "127.0.0.1", url.scheme == "ws",
              url.user == nil, url.password == nil, url.port != nil, url.path == "/v1/phone" else {
            throw CheckFailed("Expected a loopback relay")
        }
        try check(routes.candidates.first?.url.absoluteString == "wss://relay1.openmausbot.com/v1/phone",
                  "Hosted addresses are never used for encrypted HTTP")
        let transport = Server.makeTransport(local: true)
        defer { transport.invalidateAndCancel() }
        func connect(_ credential: String) async throws -> PhonePipe {
            let target = PhoneTarget(url: url, route: .relay)
            let (socket, records) = try await target.open(identity: routes.identity, token: credential, transport: transport)
            let pipe = try PhonePipe(socket: socket, records: records, relay: true)
            try await pipe.start()
            return pipe
        }
        let link = try await connect(invite.credential)
        let endpoint = Server(connection: Connection(origin: invite.origin, token: "", deviceID: "", serverName: "Fixture"))
        let pair = try endpoint.request("pair", method: "POST", body: JSONSerialization.data(withJSONObject: [
            "deviceName": "Fixture iPhone", "credential": invite.credential, "pairRequestId": UUID().uuidString
        ]))
        let access = try await link.access(pair)
        let (data, status) = try await access.session.data(for: access.request)
        await link.stop()
        guard let http = status as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            throw CheckFailed("Relay HTTP \((status as? HTTPURLResponse)?.statusCode ?? -1): \(body?["error"] as? String ?? "unknown")")
        }
        try check(true, "Paired through an isolated relay")
        struct Response: Decodable { var token: String; var e2e: TransportIdentity }
        let saved = try JSONDecoder().decode(Response.self, from: data)
        try routes.identity.validate(saved.e2e)
        let authenticated = try await connect(saved.token)
        var list = try endpoint.request("bots")
        list.setValue("Bearer " + saved.token, forHTTPHeaderField: "Authorization")
        let roster = try await authenticated.access(list)
        let (snapshot, response) = try await roster.session.data(for: roster.request)
        await authenticated.stop()
        try check((response as? HTTPURLResponse)?.statusCode == 200, "Relay accepts the new device session")
        let fleet = try JSONDecoder().decode(Fleet.self, from: snapshot)
        try check(!fleet.bots.isEmpty, "Fleet received after the relay reconnects")
    }
}
