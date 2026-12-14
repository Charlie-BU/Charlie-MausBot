import Foundation

struct PhoneEndpoint: Codable, Equatable {
    let url: String
    let kind: String
    let priority: Int
}

struct PhoneRoutes: Codable, Equatable {
    var identity: TransportIdentity
    var direct: [URL]

    init(identity: TransportIdentity, origin: URL, hosts: [String], endpoints: [PhoneEndpoint]) throws {
        self.identity = identity
        var ordered: [URL] = []
        func add(_ candidate: String) {
            guard let url = try? Invitation.origin(candidate, protected: true),
                  url.scheme == "http", url.host != "relay-only.invalid", !ordered.contains(url),
                  ordered.count < 8 else { return }
            ordered.append(url)
        }
        let hosted = endpoints.filter { $0.kind == "hosted" }.compactMap { URL(string: $0.url)?.host }
        if !hosted.contains(origin.host ?? "") { add(origin.absoluteString) }
        for endpoint in endpoints.sorted(by: { $0.priority < $1.priority })
        where ["lan", "bonjour", "tailnet"].contains(endpoint.kind) && (0...1_000_000).contains(endpoint.priority) {
            if endpoint.kind == "tailnet" && URL(string: endpoint.url)?.host?.hasSuffix(".ts.net") != true { continue }
            add(endpoint.url)
        }
        if let port = origin.port {
            for host in hosts.prefix(8) where !hosted.contains(host) {
                let address = host.contains(":") && !host.hasPrefix("[") ? "[\(host)]" : host
                add("http://\(address):\(port)")
            }
        }
        direct = ordered
        guard !direct.isEmpty || !identity.relays.isEmpty else { throw LinkFailure.unavailable }
    }

    mutating func refresh(identity updated: TransportIdentity?, endpoints: [PhoneEndpoint]?, hosts: [String]?, origin: URL) throws {
        try identity.validate(updated)
        guard let updated else { throw LinkFailure.unverified }
        identity = updated
        if let endpoints, !endpoints.isEmpty || hosts?.isEmpty == false {
            let routes = try Self(identity: updated, origin: origin, hosts: hosts ?? [], endpoints: endpoints)
            direct = routes.direct
        }
    }

    var candidates: [PhoneTarget] {
        let local: [PhoneTarget] = direct.compactMap { url in
            guard var parts = URLComponents(url: url, resolvingAgainstBaseURL: false), parts.scheme == "http" else { return nil }
            parts.scheme = "ws"
            parts.path = "/v1/e2e"
            return parts.url.map { PhoneTarget(url: $0, route: .direct) }
        }
        if identity.localOnly { return local }
        let remote = identity.relays.compactMap { host in
            URL(string: "wss://\(host)/v1/phone").map { PhoneTarget(url: $0, route: .relay) }
        }
        return Array(local.prefix(2)) + remote + Array(local.dropFirst(2))
    }
}

struct PhoneTarget: Equatable, Sendable {
    let url: URL
    let route: PhoneHandshake.Route

    func open(identity: TransportIdentity, token: String, transport: URLSession) async throws -> (URLSessionWebSocketTask, PhoneRecords) {
        let relayed = route == .relay
        let keys = PhoneSecrets(token: token, key: identity.key, host: identity.host)
        let socket = transport.webSocketTask(with: url, protocols: [relayed ? "omb-relay.v1" : "omb-e2e.v1"])
        socket.maximumMessageSize = 65_535
        let deadline = Task {
            try await Task.sleep(for: .seconds(relayed ? 10 : 5))
            socket.cancel(with: .goingAway, reason: nil)
        }
        defer { deadline.cancel() }
        do {
            let records = try await withTaskCancellationHandler {
                socket.resume()
                if relayed {
                    guard let host = identity.host, let admission = keys.admission else { throw LinkFailure.invalid }
                    let request = try JSONSerialization.data(withJSONObject: [
                        "t": "phone", "v": 1, "hid": host.base64URL, "adm": admission.base64URL
                    ])
                    try await socket.send(.string(String(decoding: request, as: UTF8.self)))
                    guard case .string(let text) = try await socket.receive(), text.utf8.count < 4096,
                          let fields = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
                          fields["t"] as? String == "ready" else { throw LinkFailure.unavailable }
                }
                let hello = try PhoneHandshake(peer: identity.key, psk: keys.psk, route: route)
                try await socket.send(.data(hello.opening))
                guard case .data(let reply) = try await socket.receive() else { throw LinkFailure.unverified }
                try Task.checkCancellation()
                return try hello.finish(reply)
            } onCancel: { socket.cancel(with: .goingAway, reason: nil) }
            return (socket, records)
        } catch {
            let status = socket.closeCode.rawValue
            socket.cancel(with: .goingAway, reason: nil)
            if status == 4001 && !relayed { throw LinkFailure.removed }
            if status == 4429 { throw LinkFailure.busy }
            throw error
        }
    }
}

actor PhoneTunnel {
    private let token: String
    private let outer: URLSession
    private var routes: PhoneRoutes
    private var pipe: PhonePipe?
    private var attempt: Task<PhonePipe, Error>?
    private var generation = 0
    private var blocked: LinkFailure?
    private var throttle: Date?
    private var preferred: PhoneTarget?

    init(routes: PhoneRoutes, token: String, outer: URLSession) {
        self.routes = routes
        self.token = token
        self.outer = outer
    }

    func access(_ request: URLRequest) async throws -> HTTPAccess {
        try Task.checkCancellation()
        let current = try await connection()
        try Task.checkCancellation()
        return try await current.access(request)
    }

    private func connection() async throws -> PhonePipe {
        if let blocked { throw blocked }
        if let throttle, throttle > Date() { throw LinkFailure.busy }
        if let current = pipe {
            let ended = await current.failure
            guard current === pipe else { return try await connection() }
            guard let ended else { return current }
            pipe = nil
            if ended.requiresPairing {
                blocked = ended
                throw ended
            }
        }
        if let attempt { return try await attempt.value }
        generation += 1
        let id = generation
        let dial = Task { try await self.dial() }
        attempt = dial
        do {
            let ready = try await dial.value
            guard generation == id else { await ready.stop(); throw CancellationError() }
            pipe = ready
            attempt = nil
            return ready
        } catch {
            if generation == id {
                attempt = nil
                if let failure = error as? LinkFailure, failure.requiresPairing { blocked = failure }
                if error as? LinkFailure == .busy { throttle = Date().addingTimeInterval(30) }
            }
            throw error
        }
    }

    private func dial() async throws -> PhonePipe {
        let config = routes
        var targets = config.candidates
        if let preferred, let i = targets.firstIndex(of: preferred) {
            targets.remove(at: i)
            targets.insert(preferred, at: 0)
        }
        for target in targets {
            try Task.checkCancellation()
            do {
                let (socket, records) = try await target.open(identity: config.identity, token: token, transport: outer)
                do {
                    let connection = try PhonePipe(socket: socket, records: records, relay: target.route == .relay)
                    try await connection.start()
                    preferred = target
                    return connection
                } catch {
                    socket.cancel(with: .goingAway, reason: nil)
                    throw error
                }
            } catch let failure as LinkFailure where failure.requiresPairing || failure == .busy {
                throw failure
            } catch { try Task.checkCancellation() }
        }
        throw config.identity.localOnly ? LinkFailure.restricted : LinkFailure.unavailable
    }

    func update(_ next: PhoneRoutes) async throws {
        try routes.identity.validate(next.identity)
        routes = next
        if next.identity.localOnly, let pipe, await pipe.relayed { await disconnect() }
    }

    func disconnect() async {
        generation += 1
        let current = pipe
        let dial = attempt
        attempt = nil
        pipe = nil
        dial?.cancel()
        await current?.stop()
        if let surplus = try? await dial?.value { await surplus.stop() }
    }
}
