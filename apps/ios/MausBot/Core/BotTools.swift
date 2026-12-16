import Foundation

struct FollowUps: Decodable {
    struct Matter: Decodable, Identifiable {
        let id: String
        let botId: String
        let threadId: String
        let title: String
        let status: String
        let version: Int
        var updatedAt: Double?
        var sourceUnavailable: Bool?
        var nextWakeAt: Double?
        var label: String {
            switch status {
            case "active": sourceUnavailable == true ? "来源不可用" : "跟进中"
            case "completed": "已完成"
            case "stopped": "已停止"
            default: status
            }
        }
    }
    struct Detail: Decodable {
        struct Entry: Decodable {
            let at: Double
            var text: String?
            var detail: String?
            var source: String?
            var kind: String?
            var status: String?
            var retryAt: Double?
            var url: String?
        }
        struct Watch: Decodable {
            var source: String
            var repository: String?
            var object: String?
            var query: String?
            var ref: String?
            var label: String { [source, repository, object, query, ref].compactMap { $0?.nonempty }.joined(separator: " · ") }
        }
        let id: String
        let botId: String
        let summary: String
        var draft: String?
        let evidence: [Entry]
        let trace: [Entry]
        let wakes: [Entry]
        let watches: [Watch]
        var checks: [Entry]?
    }
    var matters: [Matter]
    var detail: Detail?
    var canManage: Bool?
}

struct BotMemory: Decodable {
    struct Capacity: Decodable {
        let lines: Int
        let maxLines: Int
        let bytes: Int
        let maxBytes: Int
        let truncated: Bool
    }
    struct Item: Decodable, Identifiable {
        let path: String
        let name: String
        let bytes: Int
        var modifiedAt: Double?
        var id: String { path }
    }
    struct Document: Decodable {
        let path: String
        let text: String
        let hash: String
    }
    struct Journal: Decodable {
        struct Entry: Decodable, Identifiable {
            let id: String
            let path: String
            let at: Double
            let actor: String
            let kind: String
            let diff: String
            let added: Int
            let removed: Int
        }
        let entries: [Entry]
    }
    let botId: String
    let index: Capacity
    let topics: [Item]
    let logs: [Item]
}

extension Server {
    func botSchedule(_ id: String) async throws -> Schedule {
        let snapshot: Schedule = try await get("routines")
        return snapshot.scoped(to: id)
    }

    func botFollowUps(_ id: String, detail: String? = nil) async throws -> FollowUps {
        var query = ["view": "summary"]
        query["detail"] = detail
        var snapshot: FollowUps = try await get("bots/\(id)/followups", query)
        snapshot.matters.removeAll { $0.botId != id }
        if let detail {
            guard snapshot.detail?.id == detail, snapshot.detail?.botId == id,
                  snapshot.matters.contains(where: { $0.id == detail }) else { throw ClientError.server(404, "") }
        }
        return snapshot
    }

    func setSkill(_ name: String, for peer: Peer, enabled: Bool, library: Bool = false) async throws {
        guard !peer.isGroup else { throw ClientError.invalidResponse }
        if library {
            let current: SkillMenu = try await get(peer.route + "/skills", ["threadId": peer.primaryThread])
            if enabled {
                guard current.library?.contains(where: { $0.name == name && $0.enabled == true }) == true else {
                    throw ClientError.server(409, "")
                }
                var assigned = current.assignedSkills ?? []
                if !assigned.contains(name) { assigned.append(name) }
                try await change(peer.route + "/skills-library", ["skills": assigned], method: "PUT")
            } else {
                guard current.skills.first(where: { $0.name == name })?.origin == "library" else {
                    throw ClientError.server(409, "")
                }
                try await change(peer.route + "/skills/" + name, method: "DELETE", query: ["origin": "library"])
            }
        } else {
            try await change(peer.route + "/skills/" + name, ["enabled": enabled], method: "PATCH")
        }
    }

    func memoryFile(_ path: String, peer: Peer) async throws -> BotMemory.Document {
        let value: BotMemory.Document = try await get(peer.route + "/memory/file", ["path": path])
        guard value.path == path else { throw ClientError.invalidResponse }
        return value
    }

    func saveMemory(_ original: BotMemory.Document, text: String, peer: Peer) async throws -> BotMemory.Document {
        try await post(peer.route + "/memory/file", ["path": original.path, "text": text, "expectedHash": original.hash], method: "PUT")
    }
}
