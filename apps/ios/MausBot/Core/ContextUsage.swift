import Foundation

struct ContextReport: Decodable {
    let threadId: String
    let breakdown: Breakdown?

    struct Breakdown: Decodable, Equatable {
        let tokens: Int
        let window: Int
        struct Category: Decodable, Equatable {
            let id: String
            let kind: String
            let tokens: Int
        }
        struct Messages: Decodable, Equatable {
            var toolCalls: Int?
            var toolResults: Int?
        }
        let categories: [Category]
        var messages: Messages?
        var autoCompact: Bool?
        var autoCompactAt: Int?
        var reading: Usage.Context? { tokens > 0 ? .init(tokens: tokens, window: window > 0 ? window : nil) : nil }

        enum Part: String, CaseIterable, Identifiable {
            case system = "系统提示", memory = "记忆文件", tools = "工具定义", skills = "Skills", calls = "工具调用和结果"
            case messages = "消息", other = "其他", reserved = "压缩预留", free = "空余"
            var id: String { rawValue }
        }

        var rows: [(part: Part, tokens: Int)] {
            guard window > 0 else { return [] }
            var totals = [Part: Int]()
            for row in categories where row.tokens > 0 {
                let part: Part
                switch (row.kind, row.id) {
                case ("buffer", _): part = .reserved
                case ("free", _): part = .free
                case (_, "system_prompt"): part = .system
                case (_, "memory_files"): part = .memory
                case (_, "system_tools"), (_, "mcp_tools"), (_, "mcp_instructions"): part = .tools
                case (_, "skills"), (_, "custom_agents"): part = .skills
                case (_, "messages"): part = .messages
                default: part = .other
                }
                let sum = totals[part, default: 0].addingReportingOverflow(row.tokens)
                guard !sum.overflow else { return [] }
                totals[part] = sum.partialValue
            }
            let count = totals[.messages] ?? 0
            let calls = min(count, max(0, messages?.toolCalls ?? 0))
            let results = min(count - calls, max(0, messages?.toolResults ?? 0))
            totals[.messages] = count - calls - results
            totals[.calls] = calls + results
            guard totals.contains(where: { $0.key != .reserved && $0.key != .free && $0.value > 0 }) else { return [] }
            return Part.allCases.compactMap { item in
                guard let tokens = totals[item], tokens > 0 else { return nil }
                return (item, tokens)
            }
        }
    }
}

extension Usage.Context {
    var percent: Int? {
        guard tokens > 0, let window, window > 0 else { return nil }
        return Int(min(999, (Double(tokens) * 100 / Double(window)).rounded()))
    }
}

struct ContextMoment: Equatable {
    let thread: String
    let busy: Bool
    let summary: String?
    let withheld: Bool
    let fresh: Bool
    let empty: Bool

    init(thread: String, messages: [Message], busy: Bool) {
        self.thread = thread
        self.busy = busy
        empty = messages.isEmpty
        fresh = messages.last?.compaction?.fresh == true
        guard let index = messages.lastIndex(where: { $0.kind == "compaction" }) else {
            summary = nil
            withheld = false
            return
        }
        summary = messages[index].id
        let end = busy ? max(index + 1, messages.lastIndex(where: { $0.role == "user" }) ?? 0) : messages.count
        withheld = !messages[(index + 1)..<end].contains(where: { $0.role == "bot" && $0.kind == "text" })
    }

    var canReset: Bool { !busy && !fresh && !empty }
    var canCompact: Bool { canReset && !withheld }
}

extension Workspace {
    var contextMoment: ContextMoment {
        .init(thread: thread, messages: history.messages, busy: working)
    }

    var reading: Usage.Context? {
        guard let selected else { return nil }
        if selected.isGroup {
            return selected.memberIds?.compactMap { selected.memberContext?[$0] }.filter { $0.tokens > 0 }
                .max { ($0.percent ?? -1) < ($1.percent ?? -1) }
        }
        guard !contextMoment.withheld else { return nil }
        let reading = currentTask?.usage?.context ?? (thread == selected.threadId ? selected.usage?.context : nil)
        return (reading?.tokens ?? 0) > 0 ? reading : nil
    }

    func inspectContext(_ peer: Peer, moment: ContextMoment) async throws -> ContextReport.Breakdown? {
        guard peer.id == selectedID, !peer.isGroup, !moment.withheld, moment.thread == thread else { return nil }
        #if DEBUG || VERIFICATION
        if preview {
            return .init(tokens: 75000, window: 200000, categories: [
                .init(id: "system_prompt", kind: "used", tokens: 3100),
                .init(id: "memory_files", kind: "used", tokens: 4500),
                .init(id: "system_tools", kind: "used", tokens: 7000),
                .init(id: "skills", kind: "used", tokens: 400),
                .init(id: "messages", kind: "used", tokens: 60000),
                .init(id: "autocompact_buffer", kind: "buffer", tokens: 22000),
                .init(id: "free_space", kind: "free", tokens: 103000)
            ], messages: .init(toolCalls: 1000, toolResults: 9000), autoCompact: true)
        }
        #endif
        let report: ContextReport = try await server.post(peer.route + "/context", ["threadId": moment.thread])
        guard report.threadId == thread, peer.id == selectedID, moment == contextMoment else { return nil }
        return report.breakdown
    }

    enum ContextAction: Equatable { case compact, fresh, member(String) }

    func applyContext(_ action: ContextAction, peer: Peer, in id: String) async throws {
        let key = "context-" + id
        guard let target = selected, target.id == peer.id, id == thread, online, !updating.contains(key) else {
            throw ClientError.server(409, "")
        }
        updating.insert(key)
        defer { updating.remove(key) }
        switch action {
        case .member(let member):
            guard target.memberIds?.contains(member) == true, let usage = target.memberContext?[member],
                  usage.tokens > 0, usage.compactRequested != true else { throw ClientError.server(409, "") }
            try await server.change(target.route + "/members/" + member + "/compact")
        case .fresh, .compact:
            guard !target.isGroup, (action == .fresh ? contextMoment.canReset : contextMoment.canCompact) else {
                throw ClientError.server(409, "")
            }
            try await server.change(target.route + (action == .fresh ? "/start-fresh" : "/compact"), ["threadId": id])
        }
        if thread == id, !browsing { reload(force: true) }
        try? await refresh()
    }
}
