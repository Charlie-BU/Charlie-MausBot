#if os(iOS)
import SwiftUI
import VisionKit
import Vision
import UIKit
import AVFoundation

#if !targetEnvironment(macCatalyst)
struct QRReader: View {
    static var supported: Bool { DataScannerViewController.isSupported }
    var handle: (Result<String, Error>) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var ready: Bool?
    var body: some View {
        VStack {
            SheetTitle("扫描配对二维码")
            if ready == true {
                Scanner(handle: handle)
            } else if ready == false {
                BlankSlate(symbol: "camera", title: "相机不可用", hint: "检查相机权限，或返回从相册识别二维码、手动填写配对码。")
                Button("返回") { dismiss() }.buttonStyle(InkButton()).padding()
            } else { ProgressView() }
        }
        .sheetSurface()
        .task {
            let allowed = await AVCaptureDevice.requestAccess(for: .video)
            if !Task.isCancelled { ready = allowed && DataScannerViewController.isAvailable }
        }
    }

    private struct Scanner: UIViewControllerRepresentable {
        let handle: (Result<String, Error>) -> Void
        func makeCoordinator() -> Coordinator { Coordinator(handle) }
        func makeUIViewController(context: Context) -> DataScannerViewController {
            let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])],
                                                    recognizesMultipleItems: false, isHighlightingEnabled: true)
            let coordinator = context.coordinator
            scanner.delegate = coordinator
            Task { @MainActor [weak scanner, weak coordinator] in
                guard let scanner, let coordinator, coordinator.handle != nil else { return }
                do { try scanner.startScanning() }
                catch { coordinator.finish(scanner, .failure(error)) }
            }
            return scanner
        }
        func updateUIViewController(_ controller: DataScannerViewController, context: Context) {}
        static func dismantleUIViewController(_ controller: DataScannerViewController, coordinator: Coordinator) {
            coordinator.handle = nil
            controller.delegate = nil
            controller.stopScanning()
        }

        @MainActor final class Coordinator: NSObject, DataScannerViewControllerDelegate {
            var handle: ((Result<String, Error>) -> Void)?
            init(_ handle: @escaping (Result<String, Error>) -> Void) { self.handle = handle }
            func dataScanner(_ scanner: DataScannerViewController, didAdd addedItems: [RecognizedItem],
                             allItems: [RecognizedItem]) {
                guard case let .barcode(code) = addedItems.first, let value = code.payloadStringValue else { return }
                finish(scanner, .success(value))
            }

            func dataScanner(_ scanner: DataScannerViewController, becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
                finish(scanner, .failure(error))
            }

            func finish(_ scanner: DataScannerViewController, _ result: Result<String, Error>) {
                guard let callback = handle else { return }
                handle = nil
                scanner.stopScanning()
                callback(result)
            }
        }
    }
}

#endif

struct Camera: UIViewControllerRepresentable {
    var photo: (Data?) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(photo) }
    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }
    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}
    @MainActor final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let onPhoto: (Data?) -> Void
        init(_ action: @escaping (Data?) -> Void) { onPhoto = action }
        func imagePickerController(_ picker: UIImagePickerController,
                                   didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            onPhoto((info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.9))
        }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { onPhoto(nil) }
    }
}
#endif
