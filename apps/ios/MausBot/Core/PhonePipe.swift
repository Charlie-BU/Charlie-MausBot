import CryptoKit
import Foundation
import Network

struct HTTPAccess: Sendable {
    let session: URLSession
    let request: URLRequest
}

actor PhonePipe {
    private let socket: URLSessionWebSocketTask
    private let relay: Bool
    private var records: PhoneRecords
    private var mux = PhoneMux()
    private let listener: NWListener
    private let queue = DispatchQueue(label: "app.mausbot.loopback")
    private let secret = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0).base64URL }
    private let http = Server.makeTransport(local: true)
    private var ready: CheckedContinuation<Void, Error>?
    private var port: UInt16?
    private var pending: [ObjectIdentifier: NWConnection] = [:]
    private var channels: [UInt32: NWConnection] = [:]
    private var reading: Set<UInt32> = []
    private var inFlight = 0
    private var paused = false
    private var receiving: Task<Void, Never>?
    private var heartbeat: Task<Void, Never>?
    private var awaitingPong: UInt32?
    private(set) var failure: LinkFailure?
    var relayed: Bool { relay }

    init(socket: URLSessionWebSocketTask, records: PhoneRecords, relay: Bool) throws {
        self.socket = socket
        self.records = records
        self.relay = relay
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)
        listener = try NWListener(using: params)
    }

    func start() async throws {
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (ready: CheckedContinuation<Void, Error>) in
                self.ready = ready
                listener.stateUpdateHandler = { [weak self] state in
                    switch state {
                    case .ready: Task { await self?.becameReady() }
                    case .failed, .cancelled: Task { await self?.stop() }
                    default: break
                    }
                }
                listener.newConnectionHandler = { [weak self] connection in
                    Task { await self?.authenticate(connection) }
                }
                listener.start(queue: queue)
                Task { [weak self] in
                    try? await Task.sleep(for: .seconds(3))
                    if await self?.port == nil { await self?.stop() }
                }
            }
            try Task.checkCancellation()
        } onCancel: { Task { await self.stop() } }
    }

    private func becameReady() {
        guard let port = listener.port?.rawValue, failure == nil else { stop(); return }
        self.port = port
        receiving = Task { [weak self, socket] in
            do {
                while !Task.isCancelled {
                    let message = try await socket.receive()
                    guard case let .data(record) = message else { throw LinkFailure.protocolError }
                    guard let self else { return }
                    try await self.receive(record)
                }
            } catch let error as LinkFailure { await self?.stop(error) }
            catch { await self?.dropped() }
        }
        heartbeat = Task { [weak self] in
            var delay = 20
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(delay))
                guard !Task.isCancelled else { break }
                await self?.ping()
                try? await Task.sleep(for: .seconds(10))
                guard !Task.isCancelled else { break }
                if await self?.awaitingPong != nil { await self?.stop(); break }
                delay = 10
            }
        }
        ready?.resume()
        ready = nil
    }

    func access(_ original: URLRequest) throws -> HTTPAccess {
        if let failure { throw failure }
        guard let port, let url = original.url,
              var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { throw LinkFailure.disconnected }
        parts.scheme = "http"
        parts.host = "127.0.0.1"
        parts.port = Int(port)
        guard let localURL = parts.url else { throw LinkFailure.invalid }
        var request = original
        request.url = localURL
        request.setValue(secret, forHTTPHeaderField: "X-OMB-Loopback")
        return HTTPAccess(session: http, request: request)
    }

    // No loopback peer may open a stream on the computer before proving knowledge of this listener's secret.
    static func validHead(_ head: Data, secret: String) -> Bool {
        guard head.count <= 16_384, let end = head.range(of: Data("\r\n\r\n".utf8)) else { return false }
        let headers = String(decoding: head[..<end.lowerBound], as: UTF8.self).components(separatedBy: "\r\n")
        let values = headers.dropFirst().compactMap { line -> String? in
            let parts = line.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
            guard parts.count == 2, parts[0].lowercased() == "x-omb-loopback" else { return nil }
            return String(parts[1]).trimmed
        }
        return values.count == 1 && Data(values[0].utf8).matches(Data(secret.utf8))
    }

    private func authenticate(_ client: NWConnection) {
        guard failure == nil, pending.count < 32 else { client.cancel(); return }
        let key = ObjectIdentifier(client)
        pending[key] = client
        client.start(queue: queue)
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            await self?.discard(key)
        }
        readHead(client, soFar: Data())
    }

    private func discard(_ key: ObjectIdentifier) { pending.removeValue(forKey: key)?.cancel() }

    private func readHead(_ client: NWConnection, soFar: Data) {
        client.receive(minimumIncompleteLength: 1, maximumLength: 16_384 - soFar.count) { [weak self] data, _, end, error in
            let chunk = error == nil ? data : nil
            Task { await self?.checkHead(client, prefix: soFar, chunk: chunk, end: end) }
        }
    }

    private func checkHead(_ client: NWConnection, prefix: Data, chunk: Data?, end: Bool) {
        let key = ObjectIdentifier(client)
        guard pending[key] != nil else { return }
        guard let chunk, !chunk.isEmpty else { discard(key); return }
        let bytes = prefix + chunk
        if !end && bytes.count < 16_384 && bytes.range(of: Data("\r\n\r\n".utf8)) == nil {
            readHead(client, soFar: bytes)
            return
        }
        pending[key] = nil
        guard Self.validHead(bytes, secret: secret), let opening = try? mux.open() else { client.cancel(); return }
        channels[opening.id] = client
        send(opening)
        read(opening.id, chunk: bytes, end: end, error: false)
    }

    private func pump(_ id: UInt32) {
        let size = mux.capacity(id)
        guard failure == nil, !paused, size > 0, let client = channels[id], reading.insert(id).inserted else { return }
        client.receive(minimumIncompleteLength: 1, maximumLength: size) { [weak self] data, _, end, error in
            let failed = error != nil
            Task { await self?.read(id, chunk: data, end: end, error: failed) }
        }
    }

    private func read(_ id: UInt32, chunk: Data?, end: Bool, error: Bool) {
        reading.remove(id)
        guard channels[id] != nil else { return }
        if error || (chunk == nil && !end) { reset(id); return }
        if let chunk, !chunk.isEmpty {
            do { send(try mux.write(id, bytes: chunk)) }
            catch { stop(.protocolError); return }
        }
        if end {
            if let fin = mux.finish(id) { send(fin) }
            if !mux.contains(id) { channels[id] = nil }
        } else { pump(id) }
    }

    private func reset(_ id: UInt32) {
        if let reset = mux.reset(id) { send(reset) }
        channels.removeValue(forKey: id)?.cancel()
        reading.remove(id)
    }

    private func delivered(_ id: UInt32, count: Int, error: Bool) {
        if error { reset(id); return }
        if let delta = mux.consumed(id, count: count) { send(delta) }
        if !mux.contains(id) { channels[id] = nil }
    }

    private func receive(_ record: Data) throws {
        guard failure == nil else { return }
        let bytes = try records.open(record)
        do {
            let frame = try LinkFrame(decoding: bytes)
            let id = frame.id
            switch try mux.receive(frame) {
            case .ignore: break
            case .writable: pump(id)
            case .reset: reset(id)
            case let .send(frame): send(frame)
            case let .pong(value):
                if value == awaitingPong { awaitingPong = nil }
            case let .closed(code):
                stop(code == 3 ? .removed : .disconnected)
            case let .bytes(payload, final):
                guard let client = channels[id] else { throw LinkFailure.protocolError }
                let count = payload.count
                client.send(content: payload.isEmpty ? nil : payload,
                            contentContext: final ? .finalMessage : .defaultMessage, isComplete: true,
                            completion: .contentProcessed { [weak self] error in
                    let failed = error != nil
                    Task { await self?.delivered(id, count: count, error: failed) }
                })
                if final { pump(id) }
            }
        } catch {
            send(LinkFrame(.goAway, length: 1))
            throw error
        }
    }

    private func ping() {
        let value = UInt32.random(in: 1...UInt32.max)
        awaitingPong = value
        send(LinkFrame(.ping, .syn, length: value))
    }

    private func send(_ frame: LinkFrame) {
        guard failure == nil else { return }
        do {
            let bytes = try records.seal(frame.bytes)
            let count = bytes.count
            inFlight += count
            if inFlight >= 1_048_576 { paused = true }
            socket.send(.data(bytes)) { [weak self] error in
                let failed = error != nil
                Task { await self?.sent(count, error: failed) }
            }
        } catch { stop(.disconnected) }
    }

    private func sent(_ count: Int, error: Bool) {
        if error { dropped(); return }
        inFlight -= count
        if paused && inFlight < 262_144 {
            paused = false
            for id in channels.keys { pump(id) }
        }
    }

    private func dropped() {
        stop(socket.closeCode.rawValue == 4001 && !relay ? .removed : .disconnected)
    }

    func stop(_ reason: LinkFailure = .disconnected) {
        guard failure == nil else { return }
        failure = reason
        ready?.resume(throwing: reason)
        ready = nil
        heartbeat?.cancel()
        receiving?.cancel()
        http.invalidateAndCancel()
        listener.cancel()
        for client in pending.values { client.cancel() }
        pending.removeAll()
        for client in channels.values { client.cancel() }
        channels.removeAll()
        let code = reason == .protocolError ? URLSessionWebSocketTask.CloseCode(rawValue: 4000) : nil
        socket.cancel(with: code ?? .goingAway, reason: nil)
    }
}
