import CryptoKit
import Foundation

enum LinkFailure: LocalizedError, Equatable {
    case invalid, update, unverified, protocolError, disconnected, unavailable, restricted, busy, removed

    var errorDescription: String? {
        switch self {
        case .invalid: return "无法读取这个加密配对码，请重新扫描。"
        case .update: return "请更新 MausBot 后再配对此电脑。"
        case .unverified: return "无法验证你的电脑，请重新配对。"
        case .protocolError: return "无法验证连接数据。已停止连接，请重新配对。"
        case .disconnected: return "连接中断，正在重试。"
        case .unavailable: return "无法连接电脑，请确认它已唤醒，且网络可用。"
        case .restricted: return "此设备仅允许通过同一局域网或 Tailscale 连接。"
        case .busy: return "中继繁忙，稍后将自动重试。"
        case .removed: return "电脑已移除此设备，请重新配对。"
        }
    }

    var requiresPairing: Bool {
        switch self {
        case .unverified, .protocolError, .removed, .invalid, .update: true
        default: false
        }
    }
}

extension Data {
    var base64URL: String {
        base64EncodedString().replacingOccurrences(of: "=", with: "")
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
    }

    init(base64URL text: String, count: Int? = nil) throws {
        let raw = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        guard !raw.isEmpty,
              let data = Data(base64Encoded: raw + String(repeating: "=", count: (4 - raw.utf8.count % 4) % 4)),
              count == nil || data.count == count, data.base64URL == text else { throw LinkFailure.invalid }
        self = data
    }

    init<T: FixedWidthInteger>(bigEndian number: T) {
        self = Swift.withUnsafeBytes(of: number.bigEndian) { Data($0) }
    }

    func matches(_ other: Data) -> Bool {
        count == other.count && SymmetricKey(data: self) == SymmetricKey(data: other)
    }
}

struct TransportIdentity: Codable, Equatable {
    let key: Data
    let host: Data?
    let relays: [String]
    let localOnly: Bool
    private enum CodingKeys: CodingKey { case v, k, h, r, routes }

    static func scan(_ value: String) throws -> Self {
        guard value.utf8.count <= 1024 else { throw LinkFailure.invalid }
        do { return try JSONDecoder().decode(Self.self, from: Data(base64URL: value)) }
        catch LinkFailure.update { throw LinkFailure.update }
        catch { throw LinkFailure.invalid }
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let version = try container.decode(Int.self, forKey: .v)
        guard version == 1 else { throw version > 1 ? LinkFailure.update : LinkFailure.invalid }
        key = try Data(base64URL: container.decode(String.self, forKey: .k), count: 65)
        guard key.first == 4, (try? P256.KeyAgreement.PublicKey(x963Representation: key)) != nil,
              container.contains(.h) == container.contains(.r) else { throw LinkFailure.invalid }
        if container.contains(.h) {
            host = try Data(base64URL: container.decode(String.self, forKey: .h), count: 16)
            relays = try container.decode([String].self, forKey: .r)
            guard (1...4).contains(relays.count), relays.allSatisfy({
                $0.range(of: #"^relay[1-9][0-9]?\.openmausbot\.com\z"#, options: .regularExpression) != nil
            }) else { throw LinkFailure.invalid }
        } else {
            host = nil
            relays = []
        }
        let policy = container.contains(.routes) ? try container.decode(String.self, forKey: .routes) : "any"
        guard ["local", "any"].contains(policy) else { throw LinkFailure.invalid }
        localOnly = policy == "local"
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(1, forKey: .v)
        try container.encode(key.base64URL, forKey: .k)
        if let host {
            try container.encode(host.base64URL, forKey: .h)
            try container.encode(relays, forKey: .r)
        }
        if localOnly { try container.encode("local", forKey: .routes) }
    }

    func validate(_ updated: Self?) throws {
        guard let updated, key.matches(updated.key) else { throw LinkFailure.unverified }
    }
}

private func mac(_ key: Data, _ input: Data) -> Data {
    Data(HMAC<SHA256>.authenticationCode(for: input, using: SymmetricKey(data: key)))
}

struct PhoneSecrets {
    let psk: Data
    let admission: Data?

    init(token: String, key: Data, host: Data?) {
        let digest = Data(SHA256.hash(data: Data(token.utf8)))
        let keyID = SHA256.hash(data: key).prefix(16)
        psk = mac(digest, Data("omb-e2e psk v1".utf8) + keyID)
        admission = host.map { mac(digest, Data("omb-relay admission v1".utf8) + $0) }
    }
}

private func derive(_ chain: Data, _ input: Data, count: Int = 2) -> [Data] {
    let temporary = mac(chain, input)
    var last = Data()
    return (1...count).map {
        last = mac(temporary, last + [UInt8($0)])
        return last
    }
}

private enum GCM {
    static func nonce(_ counter: UInt64) throws -> AES.GCM.Nonce {
        try AES.GCM.Nonce(data: Data(repeating: 0, count: 4) + Data(bigEndian: counter))
    }

    static func encrypt(_ data: Data, key: SymmetricKey, counter: UInt64 = 0, aad: Data = Data()) throws -> Data {
        let box = try AES.GCM.seal(data, using: key, nonce: nonce(counter), authenticating: aad)
        return box.ciphertext + box.tag
    }

    static func decrypt(_ data: Data, key: SymmetricKey, counter: UInt64 = 0, aad: Data = Data()) throws -> Data {
        guard data.count >= 16 else { throw LinkFailure.protocolError }
        let box = try AES.GCM.SealedBox(nonce: nonce(counter), ciphertext: data.dropLast(16), tag: data.suffix(16))
        return try AES.GCM.open(box, using: key, authenticating: aad)
    }
}

struct PhoneRecords {
    let outgoing: SymmetricKey
    let incoming: SymmetricKey
    private var sent: UInt64 = 0
    private var received: UInt64 = 0

    init(outgoing: Data, incoming: Data) {
        self.outgoing = SymmetricKey(data: outgoing)
        self.incoming = SymmetricKey(data: incoming)
    }

    mutating func seal(_ frame: Data) throws -> Data {
        guard sent < 1 << 32 else { throw LinkFailure.disconnected }
        guard frame.count <= 65_519 else { throw LinkFailure.protocolError }
        let record = try GCM.encrypt(frame, key: outgoing, counter: sent)
        sent += 1
        return record
    }

    mutating func open(_ record: Data) throws -> Data {
        guard received < 1 << 32 else { throw LinkFailure.disconnected }
        guard (16...65_535).contains(record.count) else { throw LinkFailure.protocolError }
        do {
            let plain = try GCM.decrypt(record, key: incoming, counter: received)
            received += 1
            return plain
        } catch { throw LinkFailure.protocolError }
    }
}

struct PhoneHandshake {
    enum Route: UInt8 { case relay = 1, direct = 2 }

    private struct Ack: Decodable { let v: Int; let conn: String }
    private let ephemeral: P256.KeyAgreement.PrivateKey
    private let connection: Data
    private var chain: Data
    private var hash: Data
    let opening: Data

    init(peer: Data, psk: Data, route: Route, ephemeral: P256.KeyAgreement.PrivateKey = .init(),
         connection: Data? = nil, payload: Data? = nil) throws {
        self.ephemeral = ephemeral
        let nonce = connection ?? SymmetricKey(size: .bits128).withUnsafeBytes { Data($0) }
        self.connection = nonce
        let body = try payload ?? JSONSerialization.data(withJSONObject: [
            "v": 1, "conn": nonce.base64URL, "app": "ios/1.0"
        ])
        guard nonce.count == 16, body.count <= 512 else { throw LinkFailure.invalid }
        let key = try P256.KeyAgreement.PublicKey(x963Representation: peer)
        let initial = Data("Noise_NKpsk0_P256_AESGCM_SHA256".utf8) + [0]
        let prologue = Data("omb-e2e/1".utf8) + [0, route.rawValue]
        var digest = Data(SHA256.hash(data: initial + prologue))
        digest = Data(SHA256.hash(data: digest + peer))
        let mixed = derive(initial, psk, count: 3)
        digest = Data(SHA256.hash(data: digest + mixed[1]))
        let point = ephemeral.publicKey.x963Representation
        digest = Data(SHA256.hash(data: digest + point))
        let secret = try ephemeral.sharedSecretFromKeyAgreement(with: key).withUnsafeBytes { Data($0) }
        let keys = derive(derive(mixed[0], point)[0], secret)
        let message = try GCM.encrypt(body, key: SymmetricKey(data: keys[1]), aad: digest)
        opening = point + message
        chain = keys[0]
        hash = Data(SHA256.hash(data: digest + message))
    }

    func finish(_ message: Data) throws -> PhoneRecords {
        guard (81...593).contains(message.count) else { throw LinkFailure.unverified }
        do {
            let point = message.prefix(65)
            let peer = try P256.KeyAgreement.PublicKey(x963Representation: point)
            let digest = Data(SHA256.hash(data: hash + point))
            let secret = try ephemeral.sharedSecretFromKeyAgreement(with: peer).withUnsafeBytes { Data($0) }
            let keys = derive(derive(chain, point)[0], secret)
            let plain = try GCM.decrypt(message.dropFirst(65), key: SymmetricKey(data: keys[1]), aad: digest)
            let ack = try JSONDecoder().decode(Ack.self, from: plain)
            guard ack.v == 1, try connection.matches(Data(base64URL: ack.conn, count: 16)) else {
                throw LinkFailure.unverified
            }
            let pair = derive(keys[0], Data())
            return PhoneRecords(outgoing: pair[0], incoming: pair[1])
        } catch { throw LinkFailure.unverified }
    }
}
