import CryptoKit
import Foundation

private struct Vectors: Decodable {
    let inputs: [String: String]
    struct Primitives: Decodable {
        struct Token: Decodable { let name, token, psk, adm: String }
        let transportPublic: String
        let credentials: [Token]
    }
    struct Handshake: Decodable {
        let transport: UInt8
        let psk, payload1, message1, message2, kPc, kCp: String
    }
    struct Frames: Decodable {
        struct Sample: Decodable { let direction, frame, record: String }
        let records: [Sample]
    }
    struct Frame: Decodable { let name, hex: String }
    struct Errors: Decodable {
        struct BadHello: Decodable { let side, name: String; let message2: String? }
        struct BadRecords: Decodable { let receiver, name: String; let records: [String]; let failsAt: Int }
        struct Session: Decodable {
            struct Step: Decodable {
                struct Inbound: Decodable { let header: String; let fill: UInt8? }
                let open: Bool?
                let `in`: Inbound?
            }
            struct Expectation: Decodable { let errorAt: Int?; let sent: [String]? }
            let name, role: String
            let steps: [Step]
            let expect: Expectation
        }
        let handshake: [BadHello]
        let records: [BadRecords]
        let frames: [Frame]
        let sessions: [Session]
    }
    struct Descriptors: Decodable {
        struct Example: Decodable { let name, value: String; let outcome: String? }
        let valid, invalid: [Example]
    }
    let V1: Primitives
    let V2, V3: Handshake
    let V4: Frames
    let V5: [Frame]
    let V6: Errors
    let V7: Descriptors
}

private struct Failure: Error { let label: String }

private extension String {
    var bytes: Data {
        let text = Array(utf8)
        func digit(_ n: UInt8) -> UInt8 { n <= 57 ? n - 48 : n - 87 }
        return Data(stride(from: 0, to: text.count, by: 2).map { digit(text[$0]) * 16 + digit(text[$0 + 1]) })
    }
}

private func verify(_ condition: Bool, _ name: String) throws {
    guard condition else { throw Failure(label: name) }
    print("✓", name)
}

@main
struct TransportChecks {
    static func main() {
        do {
            let data = try Data(contentsOf: URL(filePath: CommandLine.arguments[1]))
            try run(JSONDecoder().decode(Vectors.self, from: data))
        } catch {
            print("FAILED", error)
            exit(1)
        }
    }

    private static func run(_ v: Vectors) throws {
        let key = v.V1.transportPublic.bytes
        let host = v.inputs["hostId"]!.bytes
        var secrets: [String: Data] = [:]
        for sample in v.V1.credentials {
            let pair = PhoneSecrets(token: sample.token, key: key, host: host)
            try verify(pair.psk == sample.psk.bytes && pair.admission == sample.adm.bytes, "V1 " + sample.name)
            secrets[sample.name] = pair.psk
        }
        let ephemeral = try P256.KeyAgreement.PrivateKey(rawRepresentation: v.inputs["phoneEphemeralPrivate"]!.bytes)
        func hello(_ h: Vectors.Handshake) throws -> PhoneHandshake {
            try PhoneHandshake(peer: key, psk: secrets[h.psk]!, route: .init(rawValue: h.transport)!,
                               ephemeral: ephemeral, connection: v.inputs["conn"]!.bytes, payload: h.payload1.bytes)
        }
        for (name, sample) in [("V2", v.V2), ("V3", v.V3)] {
            let handshake = try hello(sample)
            try verify(handshake.opening == sample.message1.bytes, name + " client hello")
            let pair = try handshake.finish(sample.message2.bytes)
            try verify(pair.outgoing == SymmetricKey(data: sample.kPc.bytes) &&
                       pair.incoming == SymmetricKey(data: sample.kCp.bytes), name + " traffic keys")
        }
        let setup = try hello(v.V2)
        var cipher = try setup.finish(v.V2.message2.bytes)
        for sample in v.V4.records {
            if sample.direction == "pc" {
                try verify(try cipher.seal(sample.frame.bytes) == sample.record.bytes, "V4 send")
            } else {
                try verify(try cipher.open(sample.record.bytes) == sample.frame.bytes, "V4 receive")
            }
        }
        for sample in v.V5 {
            let frame = try LinkFrame(decoding: sample.hex.bytes)
            try verify(frame.bytes == sample.hex.bytes, "V5 " + sample.name)
        }
        for sample in v.V6.handshake where sample.side == "phone" {
            do {
                _ = try setup.finish(sample.message2!.bytes)
                throw Failure(label: sample.name)
            } catch LinkFailure.unverified { try verify(true, "V6 " + sample.name) }
        }
        for sample in v.V6.records {
            var reader = PhoneRecords(outgoing: Data(repeating: 0, count: 32),
                                      incoming: (sample.receiver == "phone" ? v.V2.kCp : v.V2.kPc).bytes)
            var failure: Int?
            for (i, record) in sample.records.enumerated() {
                do { _ = try reader.open(record.bytes) }
                catch LinkFailure.protocolError { failure = i; break }
            }
            try verify(failure == sample.failsAt, "V6 " + sample.name)
        }
        for sample in v.V6.frames {
            do {
                _ = try LinkFrame(decoding: sample.hex.bytes)
                throw Failure(label: sample.name)
            } catch LinkFailure.protocolError { try verify(true, "V6 " + sample.name) }
        }
        for sample in v.V6.sessions where sample.role == "phone" {
            var mux = PhoneMux()
            var sent: [Data] = []
            var failed: Int?
            for (i, step) in sample.steps.enumerated() {
                do {
                    if step.open == true { sent.append(try mux.open().bytes) }
                    if let part = step.in {
                        var bytes = part.header.bytes
                        if let fill = part.fill {
                            let size = bytes.suffix(4).reduce(0) { $0 * 256 + Int($1) }
                            bytes += Data(repeating: fill, count: size)
                        }
                        let action = try mux.receive(LinkFrame(decoding: bytes))
                        if case let .send(frame) = action { sent.append(frame.bytes) }
                        if sample.name == "phone_hears_removed" {
                            guard case .closed(3) = action else { throw Failure(label: sample.name) }
                        }
                    }
                } catch LinkFailure.protocolError { failed = i; break }
            }
            let expected = sample.expect.sent?.map(\.bytes)
            try verify(failed == sample.expect.errorAt && (expected == nil || expected == sent), "V6 " + sample.name)
        }
        for sample in v.V7.valid {
            let descriptor = try TransportIdentity.scan(sample.value)
            let decoded = try JSONDecoder().decode(TransportIdentity.self, from: JSONEncoder().encode(descriptor))
            try descriptor.validate(decoded)
            try verify(decoded == descriptor, "V7 " + sample.name)
        }
        for sample in v.V7.invalid {
            do {
                _ = try TransportIdentity.scan(sample.value)
                throw Failure(label: sample.name)
            } catch let error as LinkFailure {
                try verify(error == (sample.outcome == "update" ? .update : .invalid), "V7 " + sample.name)
            }
        }
    }
}
