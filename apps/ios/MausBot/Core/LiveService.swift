import Foundation

struct LiveState: Decodable, Sendable, Equatable {
    let callId: String
    let botId: String
    let threadId: String
    let status: String
    var startedAt: Double?
    var endReason: String?
    var active: Bool { status == "connecting" || status == "live" || status == "ending" }
}

struct LiveLine: Decodable, Sendable {
    var call: LiveState?
    let revision = UUID()
    enum CodingKeys: String, CodingKey { case call }
    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        guard box.contains(.call) else { throw ClientError.invalidResponse }
        call = try box.decodeIfPresent(LiveState.self, forKey: .call)
    }
}

struct LiveSettings: Decodable, Sendable {
    let configured: Bool
    var provider: String?
    var name: String { provider ?? "openai" }
    var peerConnection: Bool { ["openai", "azure", "custom"].contains(name) }
}

struct LiveTransport: Decodable, Sendable {
    struct Session: Decodable, Sendable {
        let session_id: String
        var livekit_url: String?
        var signed_url: String?
        var ws_url: String?
        var token: String?
        var model: String?
        var instructions: String?

        func socket(_ type: String) throws -> URL {
            let raw = type == "gemini" ? ws_url : type == "fish" ? livekit_url : signed_url
            guard let raw, raw.utf8.count < 32_768, var parts = URLComponents(string: raw),
                  parts.scheme == "wss", parts.host?.isEmpty == false, parts.user == nil, parts.password == nil, parts.fragment == nil else {
                throw ClientError.invalidAddress
            }
            if type == "gemini" {
                guard let token, !token.isEmpty, model?.isEmpty == false else { throw ClientError.invalidResponse }
                parts.queryItems = [URLQueryItem(name: "access_token", value: token)]
                parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
            }
            guard let url = parts.url else { throw ClientError.invalidAddress }
            return url
        }
    }
    let type: String
    var sdp: String?
    var session: Session?
    var relayToken: String?
}

struct LiveJoin: Decodable, Sendable {
    let call: LiveState
    let transport: LiveTransport
}

struct VoiceRelay: Decodable, Sendable {
    struct Command: Decodable, Sendable {
        let type: String
        var kind: String?
        var content: String?
        var delegationId: String?
    }
    let commands: [Command]
    let closed: Bool
}

typealias RelayFields = [String: any Sendable]

extension Server {
    func startLive(bot: String, thread: String, sdp: String?) async throws -> LiveJoin {
        var fields: RelayFields = ["botId": bot, "threadId": thread, "client": "ios"]
        if let sdp { fields["sdp"] = sdp }
        return try await post("live/session", fields)
    }

    func endLive(_ id: String) async throws {
        do { try await change("live/call/end", ["callId": id]) }
        catch ClientError.server(404, _) { return }
    }

    func relay(session: String, token: String, events: [RelayFields], from index: Int) async throws -> VoiceRelay {
        var body: RelayFields = ["sessionId": session, "token": token]
        if events.isEmpty { body["wait"] = true }
        else { body["events"] = events; body["from"] = index }
        return try await post("live/relay", body)
    }
}
