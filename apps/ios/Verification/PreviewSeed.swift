import Foundation

enum PreviewSeed {
    struct Snapshot: Codable {
        let peers: [Peer]
        let messages: [Message]
    }

    static func prepare(_ server: Server) async throws {
        let fleet = try await server.fleet()
        guard let chief = fleet.bots.first else { throw ClientError.invalidResponse }
        try await server.change(chief.route + "/profile", ["name": "MausBot", "description": "本地预览中的首席助理"], method: "PATCH")
        try await server.change(chief.route, ["color": "blue"], method: "PATCH")
        _ = try await Outgoing(peer: chief, thread: chief.threadId, draft: Draft(text: "周五的走查，大家都能参加吗？")).send(using: server)
        let profiles = [("小满", "clover", "green"), ("旅伴", "cloud", "purple"), ("开发搭档", "hex", "blue"), ("小绘", "flower", "pink")]
        var agents = [Peer]()
        for (name, shape, color) in profiles {
            let fields: [String: any Sendable] = [
                "name": name,
                "description": "本地样例",
                "settings": ["color": color, "mascotBody": "glyph-" + shape + "-" + color]
            ]
            let response: Workspace.UpdatedOwner = try await server.post("bots", fields)
            guard let peer = response.bot else { throw ClientError.invalidResponse }
            agents.append(peer)
        }
        let group = RoomRequest(name: "发布小组", memberIDs: agents.suffix(2).map(\.id))
        _ = try await group.submit(on: server)
    }
}
