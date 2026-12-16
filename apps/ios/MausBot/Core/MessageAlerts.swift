import CryptoKit
import Foundation

struct MessageAlert: Decodable, Equatable, Identifiable, Sendable {
    let kind: String
    let threadId: String
    let botId: String
    let botName: String
    var id: String = UUID().uuidString
    var groupId: String?
    var title: String?
    var messageId: String?
    var at: Double?
    var read: Bool?
    var pairing: String?
    private(set) var collapseSequence: Int?

    private enum CodingKeys: String, CodingKey {
        case kind, threadId, botId, botName, id, groupId, roomId, title, messageId, at, read, pairing
    }
    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        kind = try box.decode(String.self, forKey: .kind)
        threadId = try box.decode(String.self, forKey: .threadId)
        botId = try box.decode(String.self, forKey: .botId)
        botName = try box.decode(String.self, forKey: .botName)
        id = try box.decodeIfPresent(String.self, forKey: .id) ?? id
        groupId = try box.decodeIfPresent(String.self, forKey: .groupId) ?? box.decodeIfPresent(String.self, forKey: .roomId)
        title = try box.decodeIfPresent(String.self, forKey: .title)
        messageId = try box.decodeIfPresent(String.self, forKey: .messageId)
        at = try box.decodeIfPresent(Double.self, forKey: .at)
        read = try box.decodeIfPresent(Bool.self, forKey: .read)
        pairing = try box.decodeIfPresent(String.self, forKey: .pairing)
    }

    static func remote(_ info: [AnyHashable: Any], identifier: String) -> MessageAlert? {
        guard let fields = info["omb"] as? [String: Any], (fields["v"] as? Int) == 1,
              let pairing = fields["pairing"] as? String, !pairing.isEmpty,
              let data = try? JSONSerialization.data(withJSONObject: fields),
              var alert = try? JSONDecoder().decode(Self.self, from: data), !alert.threadId.isEmpty else { return nil }
        if alert.title?.nonempty == nil, let aps = info["aps"] as? [String: Any],
           let display = aps["alert"] as? [String: Any], let title = display["title"] as? String {
            alert.title = title.nonempty
        }
        let prefix = "openmaus.\(alert.threadId)."
        if identifier.hasPrefix(prefix), let seq = Int(identifier.dropFirst(prefix.count)), seq >= 0 {
            alert.collapseSequence = seq
        }
        alert.id = "push." + identifier
        return alert
    }

    var label: String {
        if let title = title?.nonempty { return title }
        switch kind {
        case "question": return "有问题等你回答"
        case "approval": return "有请求等待审批"
        case "sign-in": return "需要登录"
        case "routine-failed": return "定时任务未完成"
        case "followup": return "有新的跟进"
        default: return "有新消息"
        }
    }
}

extension Connection {
    var notificationKey: String {
        Data(SHA256.hash(data: Data((deviceID + "\u{0}" + token).utf8))).base64URL
    }
}

struct AlertHistory {
    private var seen = [String]()
    mutating func record(_ alert: MessageAlert, sequence: Int?, pairing: String) -> Bool {
        guard !alert.threadId.isEmpty, alert.pairing == nil || alert.pairing == pairing else { return false }
        let key = pairing + "." + alert.threadId + "."
        let keys = [key + "id." + alert.id] + ((sequence ?? alert.collapseSequence).map { [key + "seq." + String($0)] } ?? [])
        guard !keys.contains(where: seen.contains) else { return false }
        seen += keys
        if seen.count > 320 { seen.removeFirst(seen.count - 320) }
        return alert.read != true
    }
}

struct PushRegistration: Decodable, Sendable {
    struct Device: Decodable, Sendable {
        let platform: String
        let environment: String
        let pairing: String?
    }
    let push: String
    let device: Device?
    var relay: String?
}

extension Server {
    func registerPush(_ token: Data, environment: String, bundleID: String) async throws -> PushRegistration {
        guard (32...100).contains(token.count), ["sandbox", "production"].contains(environment),
              !bundleID.isEmpty else { throw ClientError.invalidResponse }
        return try await post("push/device", [
            "platform": "apns", "token": token.map { String(format: "%02x", $0) }.joined(),
            "pairing": connection.notificationKey, "environment": environment, "topic": bundleID
        ], method: "PUT")
    }
}

extension Workspace {
    func receive(_ alert: MessageAlert, sequence: Int?) {
        guard alertHistory.record(alert, sequence: sequence, pairing: server.connection.notificationKey),
              online, !closed, local.alertsEnabled, alert.at.map({ $0 > Double.nowMS - 90_000 }) != false,
              listVisible || thread != alert.threadId || !readingLatest || !atBottom else { return }
        incomingAlert = alert
    }

    func alertPeer(_ alert: MessageAlert) -> Peer? {
        peers.first { $0.id == (alert.groupId ?? alert.botId) && $0.primaryThread == alert.threadId }
            ?? peers.first { $0.primaryThread == alert.threadId }
    }
}
