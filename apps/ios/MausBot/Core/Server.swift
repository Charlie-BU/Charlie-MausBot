import Foundation
import Security

// Old servers could clip an emoji between UTF-16 units in a stored preview.
// Only retry failed decodes. Leave escaped backslashes and complete pairs intact.
enum WireJSON {
    static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        do { return try JSONDecoder().decode(type, from: data) }
        catch let error as DecodingError {
            guard case .dataCorrupted = error, let repaired = repairSurrogates(data) else { throw error }
            return try JSONDecoder().decode(type, from: repaired)
        }
    }

    private static func repairSurrogates(_ data: Data) -> Data? {
        var bytes = Array(data)
        let slash = UInt8(ascii: "\\")
        func surrogate(at i: Int) -> UInt16? {
            guard i + 6 <= bytes.count, bytes[i] == slash, bytes[i + 1] == UInt8(ascii: "u"),
                  let unit = UInt16(String(decoding: bytes[(i + 2)..<(i + 6)], as: UTF8.self), radix: 16),
                  (0xD800...0xDFFF).contains(unit) else { return nil }
            return unit
        }
        var changed = false
        var i = 0
        while i < bytes.count {
            guard bytes[i] == slash else { i += 1; continue }
            guard let unit = surrogate(at: i) else { i += 2; continue }
            if unit <= 0xDBFF, let next = surrogate(at: i + 6), next >= 0xDC00 {
                i += 12
                continue
            }
            bytes.replaceSubrange((i + 2)..<(i + 6), with: "fffd".utf8)
            changed = true
            i += 6
        }
        return changed ? Data(bytes) : nil
    }
}

enum ClientError: LocalizedError, Equatable {
    case invalidAddress, untrusted, invalidCode, invalidResponse, invalidFile, keychain, interrupted
    case server(Int, String)
    var errorDescription: String? {
        switch self {
        case .invalidAddress: return "请输入电脑或服务器地址，例如 https://maus.example.com"
        case .untrusted: return "公网连接需要 HTTPS。局域网地址请使用受信任的私人网络。"
        case .invalidCode: return "请输入 12 位服务器配对码、电脑端的 6 位短码，或扫描配对二维码。"
        case .invalidResponse: return "未收到有效的 MausBot 数据，请检查服务地址和版本。"
        case .invalidFile: return "文件无法读取、格式不支持或超过大小限制。"
        case .keychain: return "无法访问钥匙串，请解锁设备后再试。"
        case .interrupted: return "连接中断，正在重新连接。"
        case .server(401, _): return "配对码或设备授权已失效，请重新配对。"
        case .server(403, _): return "此设备没有这项权限，请在电脑上操作。"
        case .server(404, _): return "内容已移除，或此连接不支持这项功能。"
        case .server(409, _): return "状态已在别处更新，请刷新后重试。"
        case .server(429, _): return "请求过于频繁，请稍后再试。"
        case let .server(status, reason): return reason.nonempty ?? "服务器暂时无法完成请求（\(status)）。"
        }
    }
}

struct Invitation: Equatable {
    let origin: URL
    let credential: String
    let routes: PhoneRoutes?

    init(address: String, code: String) throws {
        let input = address.trimmed
        guard input.utf8.count <= 16_384 else { throw ClientError.invalidAddress }
        var endpoint = input
        var pin: TransportIdentity?
        var hosts: [String] = []
        var endpoints: [PhoneEndpoint] = []
        var secret = code.trimmed
        if let parts = URLComponents(string: input), let scheme = parts.scheme?.lowercased() {
            if scheme == "openmausbot" && parts.host == "pair" {
                let fields = parts.queryItems ?? []
                func value(_ key: String) -> String? { fields.first { $0.name == key }?.value }
                guard parts.user == nil, parts.password == nil, parts.port == nil, parts.fragment == nil,
                      parts.path.isEmpty, Set(fields.map(\.name)).count == fields.count else { throw ClientError.invalidAddress }
                if fields.contains(where: { $0.name == "e2e" }) {
                    pin = try TransportIdentity.scan(value("e2e") ?? "")
                    guard value("token")?.hasPrefix("omb_pair_") == true else { throw ClientError.invalidCode }
                    hosts = value("hosts")?.split(separator: ",").map(String.init) ?? []
                    if let encoded = value("endpoints") {
                        endpoints = try JSONDecoder().decode([PhoneEndpoint].self, from: Data(base64URL: encoded))
                    }
                }
                guard let address = value("address") else { throw ClientError.invalidAddress }
                endpoint = address
                secret = value("token") ?? value("code") ?? secret
            } else if ["http", "https"].contains(scheme), parts.path == "/pair" {
                var base = parts
                base.fragment = nil
                base.path = ""
                endpoint = base.string ?? ""
                let fields = URLComponents(string: "?" + (parts.fragment ?? ""))?.queryItems
                secret = fields?.first { $0.name == "code" }?.value ?? secret
            }
        }
        if pin != nil, !endpoint.contains("://"), endpoint.hasSuffix(":443"),
           (endpoint == "relay-only.invalid:443" || endpoints.contains(where: { $0.kind == "hosted" })) {
            endpoint = "https://" + endpoint
        }
        let base = try Self.origin(endpoint, protected: pin != nil)
        origin = base
        routes = try pin.map { try PhoneRoutes(identity: $0, origin: base, hosts: hosts, endpoints: endpoints) }
        if secret.hasPrefix("omb_pair_") {
            guard secret.range(of: #"^omb_pair_[a-zA-Z0-9_-]{43}$"#, options: .regularExpression) != nil else {
                throw ClientError.invalidCode
            }
            credential = secret
        } else {
            let normalized = secret.uppercased().filter { !$0.isWhitespace && $0 != "-" }
            guard normalized.range(of: #"^(?:[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}|[0-9]{6})$"#, options: .regularExpression) != nil else {
                throw ClientError.invalidCode
            }
            credential = normalized
        }
    }

    static func origin(_ address: String, protected: Bool = false) throws -> URL {
        let raw = address.contains("://") ? address : "http://" + address
        guard !raw.contains("\\"), var parts = URLComponents(string: raw),
              let scheme = parts.scheme?.lowercased(), ["https", "http"].contains(scheme),
              let host = parts.host?.lowercased(), !host.isEmpty, parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil, parts.path == "" || parts.path == "/",
              (1...65535).contains(parts.port ?? 80) else { throw ClientError.invalidAddress }
        if scheme == "http" {
            let octets = host.split(separator: ".", omittingEmptySubsequences: false)
            let ip = octets.compactMap { part -> UInt8? in
                guard let n = UInt8(part), String(n) == part else { return nil }
                return n
            }
            let local = ip.count == 4 && octets.count == 4 && (ip[0] == 10 ||
                (ip[0] == 172 && (16...31).contains(ip[1])) || (ip[0] == 192 && ip[1] == 168))
            let privateTail = protected && (host.hasSuffix(".ts.net") || host.hasPrefix("[fd7a:115c:a1e0:") ||
                (ip.count == 4 && octets.count == 4 && ip[0] == 100 && (64...127).contains(ip[1])))
            guard local || privateTail || host.hasSuffix(".local") || ["localhost", "127.0.0.1", "[::1]"].contains(host)
            else { throw ClientError.untrusted }
        }
        parts.path = ""
        guard let url = parts.url else { throw ClientError.invalidAddress }
        return url
    }
}

struct Connection: Codable, Equatable {
    let origin: URL
    let token: String
    let deviceID: String
    let serverName: String
    var routes: PhoneRoutes?
}

enum CredentialStore {
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: "active-phone",
         kSecAttrService as String: Bundle.main.bundleIdentifier ?? "MausBot"]
    }

    static func load() throws -> Connection? {
        var request = query
        request[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw ClientError.keychain }
        return try JSONDecoder().decode(Connection.self, from: data)
    }

    static func save(_ value: Connection) throws {
        let attributes: [String: Any] = [
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
            kSecValueData as String: try JSONEncoder().encode(value)
        ]
        var status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(query.merging(attributes) { $1 } as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw ClientError.keychain }
    }

    static func clear() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw ClientError.keychain }
    }
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct Server: Sendable {
    private static let transport = makeTransport(local: false)

    static func makeTransport(local: Bool) -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.urlCache = nil
        if local { config.connectionProxyDictionary = [:] }
        return URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
    }

    let connection: Connection
    private let tunnel: PhoneTunnel?

    init(connection: Connection, pairing: String? = nil) {
        self.connection = connection
        tunnel = connection.routes.map {
            PhoneTunnel(routes: $0, token: pairing ?? connection.token, outer: Self.transport)
        }
    }

    func disconnect() async { await tunnel?.disconnect() }
    func updateRoutes(_ routes: PhoneRoutes) async throws { try await tunnel?.update(routes) }

    private func route(_ request: URLRequest) async throws -> HTTPAccess {
        if let tunnel { return try await tunnel.access(request) }
        return HTTPAccess(session: Self.transport, request: request)
    }

    static func pair(_ invitation: Invitation, attempt: UUID) async throws -> Connection {
        struct Pair: Decodable {
            struct Device: Decodable { let id: String }
            let device: Device
            let token: String
            let serverName: String?
            let e2e: TransportIdentity?
            let endpoints: [PhoneEndpoint]?
            let hosts: [String]?
        }
        let candidate = Connection(origin: invitation.origin, token: "", deviceID: "", serverName: "", routes: invitation.routes)
        let server = Server(connection: candidate, pairing: invitation.credential)
        let identity: Pair
        do {
            identity = try await server.post("pair", [
                "credential": invitation.credential, "deviceName": "MausBot · iPhone", "pairRequestId": attempt.uuidString
            ])
        } catch {
            await server.disconnect()
            throw error
        }
        await server.disconnect()
        var routes = invitation.routes
        if routes != nil {
            try routes?.refresh(identity: identity.e2e, endpoints: identity.endpoints, hosts: identity.hosts, origin: invitation.origin)
        } else if let descriptor = identity.e2e {
            routes = try PhoneRoutes(identity: descriptor, origin: invitation.origin, hosts: identity.hosts ?? [],
                                     endpoints: identity.endpoints ?? [])
        }
        guard !identity.token.isEmpty, !identity.device.id.isEmpty else { throw ClientError.invalidResponse }
        return Connection(origin: invitation.origin, token: identity.token, deviceID: identity.device.id,
                          serverName: identity.serverName?.nonempty ?? invitation.origin.host ?? "MausBot", routes: routes)
    }

    func request(_ path: String, method: String = "GET", query: [String: String] = [:],
                 body: Data? = nil, mime: String = "application/json", timeout: TimeInterval? = nil) throws -> URLRequest {
        #if DEBUG || VERIFICATION
        if connection.origin.host == "ios-fixture.invalid" { throw ClientError.invalidResponse }
        #endif
        guard path.range(of: #"^[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*(?:\.[a-zA-Z0-9]+)?$"#,
                         options: .regularExpression) != nil,
              var parts = URLComponents(url: connection.origin, resolvingAgainstBaseURL: false) else {
            throw ClientError.invalidAddress
        }
        parts.path = "/api/" + path
        if !query.isEmpty {
            parts.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
            parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        }
        guard let url = parts.url else { throw ClientError.invalidAddress }
        let interval = timeout ?? (body?.count ?? 0 > 512_000 ? 120 : 30)
        var request = URLRequest(url: url, timeoutInterval: interval)
        request.httpMethod = method
        if !connection.token.isEmpty {
            request.setValue("Bearer \(connection.token)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            request.setValue(mime, forHTTPHeaderField: "Content-Type")
            request.httpBody = body
        }
        return request
    }

    private func checked(_ request: URLRequest) async throws -> Data {
        let access = try await route(request)
        let (data, response) = try await access.session.data(for: access.request)
        guard let http = response as? HTTPURLResponse else { throw ClientError.invalidResponse }
        guard (200..<300).contains(http.statusCode) else {
            let fields = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            let reason = String(((fields?["error"] as? String) ?? "").prefix(250))
            throw ClientError.server(http.statusCode, reason)
        }
        return data
    }

    func get<T: Decodable>(_ path: String, _ query: [String: String] = [:], timeout: TimeInterval? = nil) async throws -> T {
        #if DEBUG || VERIFICATION
        if connection.origin.host == "ios-fixture.invalid", let sample = Showcase.tools(path: path, query: query) {
            return try WireJSON.decode(T.self, from: sample)
        }
        #endif
        return try await decode(request(path, query: query, timeout: timeout))
    }

    func post<T: Decodable>(_ path: String, _ fields: [String: any Sendable], method: String = "POST") async throws -> T {
        try await decode(request(path, method: method, body: JSONSerialization.data(withJSONObject: fields)))
    }

    func sendJSON<T: Decodable>(_ path: String, query: [String: String] = [:], body: Data, method: String = "POST", timeout: TimeInterval? = nil) async throws -> T {
        try await decode(request(path, method: method, query: query, body: body, timeout: timeout))
    }

    func getRaw(_ path: String, timeout: TimeInterval? = nil) async throws -> Data {
        try await checked(request(path, timeout: timeout))
    }

    func sendRaw<T: Decodable>(_ path: String, body: Data, mime: String, timeout: TimeInterval? = nil) async throws -> T {
        try await decode(request(path, method: "POST", body: body, mime: mime, timeout: timeout))
    }

    func delete(_ path: String) async throws {
        _ = try await checked(request(path, method: "DELETE"))
    }

    private func decode<T: Decodable>(_ request: URLRequest) async throws -> T {
        let data = try await checked(request)
        do { return try WireJSON.decode(T.self, from: data) }
        catch let error as LinkFailure { throw error }
        catch { throw ClientError.invalidResponse }
    }

    func change(_ path: String, _ fields: [String: any Sendable] = [:], method: String = "POST",
                query: [String: String] = [:]) async throws {
        _ = try await checked(request(path, method: method, query: query, body: JSONSerialization.data(withJSONObject: fields)))
    }

    func fleet() async throws -> Fleet {
        try await get("bots", ["messages": "0", "preview": "1"])
    }

    func history(_ thread: String, before: String? = nil, around: String? = nil) async throws -> Page {
        var fields = ["view": "chat", "limit": "80"]
        fields["before"] = before
        fields["around"] = around
        return try await get("threads/\(thread)/messages", fields)
    }

    func upload(_ data: Data, name: String, mime: String, image: Bool, uploadID: String) async throws -> Attachment {
        struct Uploaded: Decodable { let path: String; let mime: String?; let name: String? }
        var fields = ["uploadId": uploadID]
        if !image { fields["name"] = name }
        let result: Uploaded = try await decode(request(image ? "attachments" : "files", method: "POST",
                                                        query: fields, body: data, mime: mime))
        return Attachment(kind: image ? "image" : "file", path: result.path,
                          name: result.name ?? name, mime: result.mime ?? mime, size: data.count)
    }

    private func assetRequest(_ file: Attachment, thread: String, message: String) throws -> URLRequest {
        let root = "threads/\(thread)/messages/\(message)"
        if file.kind == "screen" { return try request(root + "/image") }
        if file.kind == "remoteImage" {
            guard let ref = file.imageReference, ref >= 0, !message.isEmpty else { throw ClientError.invalidFile }
            return try request(root + "/file", query: ["preview": "1", "ref": String(ref)])
        }
        if (file.kind == "image" || file.kind == "audio"), let name = file.assetName {
            return try request("attachments/" + name)
        }
        return try request(root + "/file", method: "POST", body: JSONSerialization.data(withJSONObject: ["path": file.path]))
    }

    func download(_ file: Attachment, thread: String, message: String) async throws -> Data {
        try await checked(assetRequest(file, thread: thread, message: message))
    }

    func export(_ file: Attachment, thread: String, message: String) async throws -> URL {
        let access = try await route(assetRequest(file, thread: thread, message: message))
        let (source, response) = try await access.session.download(for: access.request)
        defer { try? FileManager.default.removeItem(at: source) }
        guard let http = response as? HTTPURLResponse else { throw ClientError.invalidResponse }
        guard (200..<300).contains(http.statusCode) else { throw ClientError.server(http.statusCode, "") }
        try Task.checkCancellation()
        return try Self.previewFile(file) { try FileManager.default.moveItem(at: source, to: $0) }
    }

    static func previewFile(_ file: Attachment, prepare: (URL) throws -> Void) throws -> URL {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        let target = folder.appending(component: file.filename)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        do {
            try prepare(target)
            #if os(iOS)
            try FileManager.default.setAttributes([.protectionKey: FileProtectionType.complete], ofItemAtPath: target.path)
            #endif
            return target
        } catch {
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
    }

    func listen(since: String?, consume: @escaping @MainActor @Sendable (Event, String?) async throws -> Void) async throws {
        var fields = ["screens": "off", "window": "1"]
        fields["since"] = since
        var stream = try request("events", query: fields)
        stream.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        stream.timeoutInterval = 90
        let access = try await route(stream)
        let (bytes, response) = try await access.session.bytes(for: access.request)
        guard let http = response as? HTTPURLResponse else { throw ClientError.invalidResponse }
        guard http.statusCode == 200, http.mimeType == "text/event-stream" else {
            throw ClientError.server(http.statusCode, "")
        }
        var parser = EventParser()
        // AsyncLineSequence drops empty lines, which terminate an SSE event.
        var line = Data()
        for try await byte in bytes {
            guard byte == 10 else {
                if byte != 13 { line.append(byte) }
                guard line.count <= 12_000_000 else { throw ClientError.invalidResponse }
                continue
            }
            try Task.checkCancellation()
            let value = String(decoding: line, as: UTF8.self)
            line.removeAll(keepingCapacity: true)
            if let frame = try parser.receive(value) {
                try await consume(frame.event, frame.id)
            }
        }
        throw ClientError.interrupted
    }

    func stream(_ path: String, query: [String: String] = [:], timeout: TimeInterval = 90,
                consume: @escaping @MainActor @Sendable (String, Data) async throws -> Void) async throws {
        var req = try request(path, query: query, timeout: timeout)
        req.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        let access = try await route(req)
        let (bytes, response) = try await access.session.bytes(for: access.request)
        guard let http = response as? HTTPURLResponse else { throw ClientError.invalidResponse }
        guard http.statusCode == 200 else {
            var body = Data()
            for try await byte in bytes {
                body.append(byte)
                if body.count >= 4096 { break }
            }
            let fields = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
            let reason = String(((fields?["error"] as? String) ?? "").prefix(250))
            throw ClientError.server(http.statusCode, reason)
        }
        guard http.mimeType == "text/event-stream" else { throw ClientError.invalidResponse }
        var parser = SSEFrameParser()
        var line = Data()
        for try await byte in bytes {
            guard byte == 10 else {
                if byte != 13 { line.append(byte) }
                guard line.count <= 12_000_000 else { throw ClientError.invalidResponse }
                continue
            }
            try Task.checkCancellation()
            let value = String(decoding: line, as: UTF8.self)
            line.removeAll(keepingCapacity: true)
            if let frame = try parser.receive(value) {
                try await consume(frame.event, frame.data)
            }
        }
        throw ClientError.interrupted
    }
}

struct SSEFrameParser {
    private var lines: [String] = []
    private var size = 0
    private var id: String?
    private var eventName: String?

    mutating func receive(_ line: String) throws -> (event: String, data: Data, id: String?)? {
        if line.hasPrefix("id:") { id = String(line.dropFirst(3)).trimmed }
        else if line.hasPrefix("event:") { eventName = String(line.dropFirst(6)).trimmed }
        else if line.hasPrefix("data:") {
            var data = line.dropFirst(5)
            if data.first == " " { data = data.dropFirst() }
            size += data.utf8.count
            guard size <= 12_000_000 else { throw ClientError.invalidResponse }
            lines.append(String(data))
        }
        guard line.isEmpty else { return nil }
        let name = eventName?.nonempty ?? "message"
        let currentID = id
        let payload = lines
        lines.removeAll(keepingCapacity: true)
        size = 0
        id = nil
        eventName = nil
        guard !payload.isEmpty else { return nil }
        return (name, Data(payload.joined(separator: "\n").utf8), currentID)
    }
}

struct EventParser {
    private var sse = SSEFrameParser()

    mutating func receive(_ line: String) throws -> (event: Event, id: String?)? {
        guard let frame = try sse.receive(line), frame.event == "message" else { return nil }
        do { return try (WireJSON.decode(Event.self, from: frame.data), frame.id) }
        catch let error as LinkFailure { throw error }
        catch { throw ClientError.invalidResponse }
    }
}
