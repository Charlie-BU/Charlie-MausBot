#if DEBUG && os(iOS)
import CryptoKit
import Foundation

struct RailwayDebug {
    let origin: URL

    init?(environment: [String: String] = ProcessInfo.processInfo.environment) {
        guard let value = environment["MAUSBOT_XCODE_RAILWAY"],
              let url = try? Invitation.origin(value),
              url.scheme == "https" || url.host == "127.0.0.1" else { return nil }
        origin = url
    }

    struct Challenge: Decodable {
        let id: String
        let code: String
        let expiresAt: Double
        let intervalMs: Int
    }

    struct Reply: Decodable {
        struct Session: Decodable { let id: String }
        struct Environment: Decodable { let label: String? }
        let state: String
        let session: Session?
        let token: String?
        let environment: Environment?
    }

    @MainActor func login(showCode: (String) -> Void) async throws -> Connection {
        let server = Server(connection: Connection(origin: origin, token: "", deviceID: "", serverName: ""))
        // Only the hash leaves the device before approval, as in server/headless/login.ts.
        let verifier = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0).base64URL }
        let hash = Data(SHA256.hash(data: Data(verifier.utf8))).base64URL
        let path = "auth/cli-login"
        let ticket: Challenge = try await server.post(path, [
            "verifierHash": hash, "label": "MausBot · Xcode iOS", "scope": "admin"
        ])
        guard ticket.id.range(of: #"^[a-zA-Z0-9_-]{16,64}$"#, options: .regularExpression) != nil,
              ticket.code.range(of: #"^[A-Z0-9]{4}-[A-Z0-9]{4}$"#, options: .regularExpression) != nil
        else { throw ClientError.invalidResponse }
        try Task.checkCancellation()
        showCode(ticket.code)
        let deadline = min(ticket.expiresAt / 1000, Date.now.timeIntervalSince1970 + 600)
        while Date.now.timeIntervalSince1970 < deadline {
            try await Task.sleep(for: .milliseconds(min(5000, max(500, ticket.intervalMs))))
            let reply: Reply = try await server.post(path + "/" + ticket.id, ["verifier": verifier])
            if reply.state == "waiting" { continue }
            guard reply.state == "allowed", let token = reply.token, !token.isEmpty,
                  let id = reply.session?.id, !id.isEmpty else { throw ClientError.invalidResponse }
            return Connection(origin: origin, token: token, deviceID: id,
                              serverName: reply.environment?.label?.nonempty ?? origin.host ?? "MausBot")
        }
        throw ClientError.interrupted
    }
}
#endif
