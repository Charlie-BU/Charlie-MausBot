import CoreImage
import Foundation

struct DeviceOffer: Decodable, Sendable {
    let id: String
    let code: String
    let expiresAt: Double
    let inviteUrl: String?
    let url: String?

    var link: String? {
        guard let inviteUrl, inviteUrl.utf8.count < 2_320,
              (try? Invitation(address: inviteUrl, code: "")) != nil else { return nil }
        return inviteUrl
    }

    func address(fallback: URL) -> String? {
        if let url, let origin = try? Invitation(address: url, code: "").origin {
            return origin.absoluteString
        }
        if let inviteUrl, let route = try? Invitation(address: inviteUrl, code: ""),
           route.origin.host == "relay-only.invalid" || route.routes != nil { return nil }
        guard fallback.host != "relay-only.invalid" else { return nil }
        return fallback.absoluteString
    }

    func qr() async -> CGImage? {
        guard let link, let filter = CIFilter(name: "CIQRCodeGenerator") else { return nil }
        filter.setValue(Data(link.utf8), forKey: "inputMessage")
        filter.setValue("M", forKey: "inputCorrectionLevel")
        guard let image = filter.outputImage else { return nil }
        let scale = max(3, floor(800 / image.extent.width))
        let enlarged = image.transformed(by: .init(scaleX: scale, y: scale))
        let extent = enlarged.extent.insetBy(dx: -4 * scale, dy: -4 * scale)
        let result = enlarged.composited(over: CIImage(color: .white).cropped(to: extent))
        return CIContext(options: [.cacheIntermediates: false]).createCGImage(result, from: extent)
    }
}

extension Server {
    func offer(administrator: Bool) async throws -> DeviceOffer {
        #if DEBUG || VERIFICATION
        if connection.origin.host == "ios-fixture.invalid" {
            let code = "ABCD-EFGH-JKLM"
            let url = "https://ios-fixture.invalid/pair#code=" + code
            return DeviceOffer(id: UUID().uuidString, code: code, expiresAt: Double.nowMS + 300_000, inviteUrl: url, url: url)
        }
        #endif
        return try await post("auth/pairing", ["scopes": administrator ? ["admin", "client"] : ["client"]])
    }

    func cancelOffer(_ id: String) async throws {
        guard UUID(uuidString: id) != nil else { throw ClientError.invalidResponse }
        #if DEBUG || VERIFICATION
        if connection.origin.host == "ios-fixture.invalid" { return }
        #endif
        do { try await change("auth/pairing/" + id, method: "DELETE") }
        catch ClientError.server(404, _) { return }
    }

    func offerOpen(_ id: String) async throws -> Bool {
        struct Listing: Decodable {
            struct Entry: Decodable { let id: String }
            let pairings: [Entry]
        }
        #if DEBUG || VERIFICATION
        if connection.origin.host == "ios-fixture.invalid" { return true }
        #endif
        let listing: Listing = try await get("auth/pairing")
        return listing.pairings.contains { $0.id == id }
    }

    func deviceSessions() async throws -> Set<String> {
        struct Devices: Decodable {
            struct Session: Decodable { let id: String }
            let sessions: [Session]
        }
        #if DEBUG || VERIFICATION
        if connection.origin.host == "ios-fixture.invalid" { return [] }
        #endif
        let devices: Devices = try await get("auth/sessions")
        return Set(devices.sessions.map(\.id))
    }
}
