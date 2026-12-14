import Foundation
import CoreImage
import Vision

enum PairPhoto {
    enum Problem: LocalizedError {
        case missing, multiple
        var errorDescription: String? {
            switch self {
            case .missing: "没找到 MausBot 配对二维码。请选择完整、清晰的配对截图。"
            case .multiple: "照片中有多个配对二维码。请裁剪到只剩需要连接的那一个。"
            }
        }
    }

    static func read(_ data: Data) async throws -> Invitation {
        guard !data.isEmpty, data.count <= Upload.fileMaximum,
              let image = Upload.thumbnail(data, bound: 3072) else { throw ClientError.invalidFile }
        try Task.checkCancellation()
        let request = VNDetectBarcodesRequest()
        request.symbologies = [.qr]
        let payloads: [String]
        do {
            try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
            payloads = request.results?.compactMap(\.payloadStringValue) ?? []
        } catch {
            try Task.checkCancellation()
            // Vision can fail to initialize its barcode model on the iOS 27.2 simulator.
            let context = CIContext(options: [.useSoftwareRenderer: true])
            guard let detector = CIDetector(ofType: CIDetectorTypeQRCode, context: context,
                                            options: [CIDetectorAccuracy: CIDetectorAccuracyHigh]) else { throw error }
            payloads = detector.features(in: CIImage(cgImage: image)).compactMap { ($0 as? CIQRCodeFeature)?.messageString }
        }
        try Task.checkCancellation()
        return try select(payloads)
    }

    static func select(_ values: [String]) throws -> Invitation {
        let links = Set(values.filter { value in
            guard let parts = URLComponents(string: value), let scheme = parts.scheme?.lowercased() else { return false }
            if scheme == "openmausbot" { return parts.host == "pair" }
            return (scheme == "https" || scheme == "http") && parts.path == "/pair" && parts.fragment != nil
        })
        guard let link = links.first else { throw Problem.missing }
        guard links.count == 1 else { throw Problem.multiple }
        return try Invitation(address: link, code: "")
    }
}
