import Foundation

struct LinkFrame {
    enum Kind: UInt8 { case data, window, ping, goAway }
    struct Flags: OptionSet {
        let rawValue: UInt16
        static let syn = Flags(rawValue: 1)
        static let ack = Flags(rawValue: 2)
        static let fin = Flags(rawValue: 4)
        static let reset = Flags(rawValue: 8)
    }
    static let capacity = 65_507

    let kind: Kind
    let flags: Flags
    let id: UInt32
    let length: UInt32
    let payload: Data

    init(_ kind: Kind, _ flags: Flags = [], id: UInt32 = 0, length: UInt32 = 0, payload: Data = Data()) {
        self.kind = kind
        self.flags = flags
        self.id = id
        self.length = kind == .data ? UInt32(payload.count) : length
        self.payload = payload
    }

    init(decoding bytes: Data) throws {
        guard bytes.count >= 12, bytes.first == 0, let kind = Kind(rawValue: bytes[bytes.startIndex + 1]) else {
            throw LinkFailure.protocolError
        }
        self.kind = kind
        flags = Flags(rawValue: bytes.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: 2, as: UInt16.self).bigEndian })
        id = bytes.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: 4, as: UInt32.self).bigEndian }
        length = bytes.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: 8, as: UInt32.self).bigEndian }
        payload = bytes.dropFirst(12)
        guard flags.rawValue < 16, (kind == .ping || kind == .goAway) == (id == 0),
              kind == .data ? (payload.count == length && length <= Self.capacity) : payload.isEmpty,
              kind != .ping || flags == .syn || flags == .ack,
              kind != .goAway || flags.isEmpty else { throw LinkFailure.protocolError }
    }

    var bytes: Data {
        var bytes = Data([0, kind.rawValue])
        bytes.append(Data(bigEndian: flags.rawValue))
        bytes.append(Data(bigEndian: id))
        bytes.append(Data(bigEndian: length))
        bytes.append(payload)
        return bytes
    }
}

struct PhoneMux {
    private struct Stream {
        var writable = 256 * 1024
        var readable = 2 * 1024 * 1024
        var consumed = 0
        var accepted = false
        var localFin = false
        var remoteFin = false
    }
    enum Event {
        case ignore, writable, reset, bytes(Data, final: Bool), pong(UInt32), send(LinkFrame), closed(UInt32)
    }
    private var highest: UInt32 = 0
    private var streams: [UInt32: Stream] = [:]

    func contains(_ id: UInt32) -> Bool { streams[id] != nil }

    func capacity(_ id: UInt32) -> Int {
        guard let stream = streams[id], !stream.localFin else { return 0 }
        return min(LinkFrame.capacity, stream.writable)
    }

    mutating func open() throws -> LinkFrame {
        guard streams.count < 64, highest < Int32.max else { throw LinkFailure.busy }
        highest = highest == 0 ? 1 : highest + 2
        streams[highest] = Stream()
        return LinkFrame(.window, .syn, id: highest, length: 1_835_008)
    }

    mutating func write(_ id: UInt32, bytes: Data) throws -> LinkFrame {
        guard !bytes.isEmpty, bytes.count <= capacity(id) else { throw LinkFailure.protocolError }
        streams[id]?.writable -= bytes.count
        return LinkFrame(.data, id: id, payload: bytes)
    }

    mutating func finish(_ id: UInt32) -> LinkFrame? {
        guard let stream = streams[id], !stream.localFin else { return nil }
        if stream.remoteFin { streams[id] = nil }
        else { streams[id]?.localFin = true }
        return LinkFrame(.window, .fin, id: id)
    }

    mutating func reset(_ id: UInt32) -> LinkFrame? {
        guard streams.removeValue(forKey: id) != nil else { return nil }
        return LinkFrame(.window, .reset, id: id)
    }

    mutating func consumed(_ id: UInt32, count: Int) -> LinkFrame? {
        guard var stream = streams[id], !stream.remoteFin else { return nil }
        stream.consumed += count
        defer { streams[id] = stream }
        guard stream.consumed >= 1_048_576 else { return nil }
        let amount = stream.consumed
        stream.consumed = 0
        stream.readable += amount
        return LinkFrame(.window, id: id, length: UInt32(amount))
    }

    mutating func receive(_ frame: LinkFrame) throws -> Event {
        let id = frame.id
        if frame.kind == .ping {
            return frame.flags == .syn ? .send(LinkFrame(.ping, .ack, length: frame.length)) : .pong(frame.length)
        }
        if frame.kind == .goAway { return .closed(frame.length) }
        guard !frame.flags.contains(.syn), !id.isMultiple(of: 2), id <= highest else { throw LinkFailure.protocolError }
        // RST and previously queued data may cross after either endpoint has closed the stream.
        guard var stream = streams[id] else { return .ignore }
        if frame.flags.contains(.ack) {
            guard frame.kind == .window, !stream.accepted else { throw LinkFailure.protocolError }
            stream.accepted = true
        }
        if frame.flags.contains(.reset) {
            streams[id] = nil
            return .reset
        }
        let final = frame.flags.contains(.fin)
        guard !stream.remoteFin || (!final && frame.kind != .data) else { throw LinkFailure.protocolError }
        if frame.kind == .data {
            guard stream.accepted, frame.length <= stream.readable else { throw LinkFailure.protocolError }
            stream.readable -= Int(frame.length)
        } else {
            guard stream.writable <= Int(UInt32.max) - Int(frame.length) else { throw LinkFailure.protocolError }
            stream.writable += Int(frame.length)
        }
        if final { stream.remoteFin = true }
        streams[id] = stream.remoteFin && stream.localFin ? nil : stream
        if frame.kind == .data || final { return .bytes(frame.payload, final: final) }
        return .writable
    }
}
