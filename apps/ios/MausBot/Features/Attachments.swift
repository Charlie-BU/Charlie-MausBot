import SwiftUI
import AVFoundation
#if os(iOS)
import AVKit
import PDFKit
import QuickLook
#endif

extension Attachment {
    var symbol: String {
        if imageFile { return "photo" }
        if kind == "audio" { return "waveform" }
        if mime == "application/pdf" { return "doc.richtext" }
        return "doc"
    }
}

struct AttachmentPreview: Identifiable {
    let id = UUID()
    let file: Attachment
    let context: MessageFiles
    var origin: SheetOrigin?
    var originIDs: Set<String> = []
    var inventory: ImageInventory?

    static func originID(message: String, file: Attachment) -> String {
        message + ":" + file.path
    }

    func resolvedOrigin(for item: ChatImage?) -> SheetOrigin? {
        guard let origin else { return nil }
        guard let item else { return origin }
        let candidate = Self.originID(message: item.message, file: item.file)
        if !originIDs.isEmpty {
            // Keep the zoom modifier branch stable when swiping to another message; an unmatched id dissolves cleanly.
            return SheetOrigin(space: origin.space, id: originIDs.contains(candidate) ? candidate : "")
        }
        return SheetOrigin(space: origin.space, id: candidate == origin.id ? candidate : "")
    }

    var gallery: Gallery {
        let items = inventory?.gallery(file: file, context: context) ??
            context.gallery(for: file).map { ChatImage(file: $0, thread: context.thread, message: context.message) }
        let index = items.firstIndex { $0.message == context.message && $0.file == file } ?? 0
        return Gallery(items: items, index: index)
    }
}

private struct PreviewPresenter: ViewModifier {
    @Binding var selection: AttachmentPreview?
    @Environment(Workspace.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var activeImage: ChatImage?

    func body(content: Content) -> some View {
        #if os(iOS)
        content.fullScreenCover(item: $selection, onDismiss: { activeImage = nil }) { item in
            let nativeZoom = !reduced && item.origin != nil
            let resolved = nativeZoom ? item.resolvedOrigin(for: item.file.imageFile ? activeImage : nil) : nil
            viewer(item, usesNativeZoom: nativeZoom)
                .environment(model)
                .zoomSheet(from: resolved)
        }
        #else
        content.sheet(item: $selection, onDismiss: { activeImage = nil }) { item in
            viewer(item, usesNativeZoom: false).environment(model).frame(minWidth: 540, minHeight: 440)
        }
        #endif
    }

    @ViewBuilder private func viewer(_ item: AttachmentPreview, usesNativeZoom: Bool) -> some View {
        if item.file.imageFile {
            ImageGallery(gallery: item.gallery, usesNativeZoom: usesNativeZoom) { selected in
                activeImage = selected
            }
        } else {
            AttachmentView(file: item.file, context: item.context)
        }
    }
}

extension View {
    func attachmentPreview(_ selection: Binding<AttachmentPreview?>) -> some View {
        modifier(PreviewPresenter(selection: selection))
    }
}

struct AttachmentStrip<Badge: View>: View {
    let files: [Attachment]
    let thread: String
    let message: String
    let mine: Bool
    let badge: Badge?
    var present: ((AttachmentPreview) -> Void)?
    @Environment(Navigation.self) private var navigation
    @Namespace private var mediaSpace
    var body: some View {
        let column = GridItem(.flexible(), spacing: 5, alignment: mine ? .bottomTrailing : .bottomLeading)
        let columns = Array(repeating: column, count: min(2, max(1, files.count)))
        let originIDs = Set(files.map { AttachmentPreview.originID(message: message, file: $0) })
        LazyVGrid(columns: columns, alignment: mine ? .trailing : .leading, spacing: 5) {
            ForEach(Array(files.enumerated()), id: \.offset) { index, file in
                let origin = SheetOrigin(space: mediaSpace, id: AttachmentPreview.originID(message: message, file: file))
                let corner = index == files.count - 1 ? badge : nil
                Button {
                    let context = MessageFiles(thread: thread, message: message, files: files, ownUpload: mine)
                    if let present {
                        present(AttachmentPreview(file: file, context: context, origin: origin, originIDs: originIDs))
                    } else {
                        navigation.preview(file, in: context, origin: origin, originIDs: originIDs)
                    }
                } label: {
                    if file.hasThumbnail {
                        FileThumbnail(file: file, thread: thread, message: message, mine: mine,
                                      maximum: files.count == 1 ? (mine ? 150 : 192) : 132)
                    } else {
                        HStack(spacing: 9) {
                            Image(systemName: file.symbol)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(file.filename).font(.subheadline).lineLimit(2).truncationMode(.middle)
                                Text(file.kind == "audio" ? "语音" : "查看文件").font(.caption).foregroundStyle(Palette.inkSecondary)
                            }
                        }
                        .multilineTextAlignment(.leading).padding(12).padding(.bottom, corner == nil ? 0 : 8)
                        .background(Palette.inset, in: RoundedRectangle(cornerRadius: 14))
                    }
                }
                .zoomSource(origin)
                .accessibilityLabel("打开 " + file.filename)
                .overlay(alignment: .bottomTrailing) { corner }
            }
        }.frame(maxWidth: files.count == 1 ? (files[0].hasThumbnail ? (mine ? 150 : 192) : 256) : 270)
    }
}

struct FileThumbnail: View {
    let file: Attachment
    let thread: String
    let message: String
    let mine: Bool
    let maximum: CGFloat
    @State private var loaded: (key: Key, image: CGImage)?
    @State private var failed: Key?
    @Environment(Workspace.self) private var model
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduced

    private struct Key: Equatable {
        let file: Attachment
        let thread: String
        let message: String
    }

    var body: some View {
        let key = Key(file: file, thread: thread, message: message)
        let request = phase != .background ? key : nil
        let pixels = loaded?.key == key ? loaded?.image : model.thumbnails.cached(file, thread: thread, message: message)
        let tall = (pixels?.height ?? 0) > (pixels?.width ?? 0)
        let width = mine || !tall ? maximum : maximum * 0.75
        let height = mine || tall ? maximum : maximum * 0.75
        ZStack {
            Palette.inset
            if let pixels {
                Image(decorative: pixels, scale: 1)
                    .resizable().aspectRatio(contentMode: mine ? .fill : .fit)
                    .transition(.opacity)
            } else if file.videoFile {
                Image(systemName: "film").font(.system(size: maximum * 0.5)).foregroundStyle(Palette.hairline)
            } else if failed == key || request == nil {
                Image(systemName: "photo.badge.exclamationmark").foregroundStyle(Palette.inkSecondary)
            } else { ProgressView().controlSize(.small) }
            if file.videoFile {
                Image(systemName: "play.fill").font(.system(size: min(20, maximum * 0.22)))
                    .foregroundStyle(.white).padding(min(14, maximum * 0.12))
                    .background(.black.opacity(0.58), in: Circle())
            }
        }.frame(width: width, height: height).clipShape(RoundedRectangle(cornerRadius: min(14, maximum * 0.16)))
        .task(id: request.map { $0.file.path + ":" + $0.message + (model.online ? "/online" : "/local") }) {
            if loaded?.key != key || phase == .background { loaded = nil }
            guard request != nil, loaded == nil else { return }
            if file.videoFile {
                guard pixels == nil, mine, let url = try? await model.documents.export(file, in: thread) else { return }
                let local = DownloadedFile(url)
                defer { withExtendedLifetime(local) {} }
                guard let frame = await videoFrame(url), !Task.isCancelled else { return }
                model.thumbnails.store(frame, for: file, thread: thread, message: message)
                loaded = (key, frame)
                return
            }
            failed = nil
            do {
                let image = try await model.thumbnails.load(file, thread: thread, message: message, using: model.server, online: model.online)
                try Task.checkCancellation()
                withAnimation(reduced ? nil : MausMotion.message) { loaded = (key, image) }
            } catch {
                if !Task.isCancelled {
                    failed = key
                    if case ClientError.server(401, _) = error { model.report(error) }
                }
            }
        }
        .onChange(of: phase) { if phase == .background { loaded = nil } }
    }
}

@concurrent private func videoFrame(_ url: URL) async -> CGImage? {
    let generator = AVAssetImageGenerator(asset: AVURLAsset(url: url))
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: 576, height: 576)
    return try? await generator.image(at: .zero).image
}

private final class DownloadedFile {
    let url: URL
    init(_ url: URL) { self.url = url }
    deinit { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
}

#if os(iOS)
private struct PDFReader: UIViewRepresentable {
    let document: PDFDocument

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.displayMode = .singlePageContinuous
        view.displayDirection = .vertical
        view.backgroundColor = UIColor(Palette.app)
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.setContentCompressionResistancePriority(.defaultLow, for: .vertical)
        view.document = document
        view.autoScales = true
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {}

    @concurrent static func read(_ url: URL) async -> sending PDFDocument? {
        guard let document = PDFDocument(url: url), !document.isLocked, document.pageCount > 0 else { return nil }
        return document
    }
}

private struct FileReader: UIViewControllerRepresentable {
    let file: DownloadedFile

    static func supports(_ url: URL) -> Bool {
        #if targetEnvironment(macCatalyst)
        QLPreviewController.canPreviewItem(url as NSURL)
        #else
        QLPreviewController.canPreview(url as NSURL)
        #endif
    }

    final class Source: NSObject, QLPreviewControllerDataSource {
        let file: DownloadedFile
        init(file: DownloadedFile) { self.file = file }
        func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }
        func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> any QLPreviewItem {
            file.url as NSURL
        }
    }

    func makeCoordinator() -> Source { Source(file: file) }

    func makeUIViewController(context: Context) -> QLPreviewController {
        let controller = QLPreviewController()
        controller.dataSource = context.coordinator
        return controller
    }

    func updateUIViewController(_ controller: QLPreviewController, context: Context) {}
}
#endif

private struct AttachmentView: View {
    let file: Attachment
    let context: MessageFiles
    @Environment(Workspace.self) private var model
    @State private var download: DownloadedFile?
    #if os(iOS)
    @State private var pdf: PDFDocument?
    @State private var player: AVPlayer?
    #endif
    @State private var failure: String?
    @State private var attempt = 0

    var body: some View {
        VStack(spacing: 10) {
            SheetTitle(file.filename) {
                if let download {
                    ShareLink(item: download.url) {
                        Image(systemName: "square.and.arrow.up").frame(width: 44, height: 44)
                    }.plate(interactive: true).accessibilityLabel("保存或分享")
                }
            }.lineLimit(1).truncationMode(.middle)
            if let failure {
                BlankSlate(symbol: "arrow.down.doc", title: "无法打开", hint: failure)
                Button("重试") { attempt += 1 }.buttonStyle(InkButton()).padding()
            } else if let download {
                #if os(iOS)
                if let player {
                    VideoPlayer(player: player)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(.black)
                        .onAppear { player.play() }
                        .onDisappear { player.pause() }
                        .accessibilityIdentifier("video-preview")
                } else if let pdf {
                    PDFReader(document: pdf)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .accessibilityIdentifier("file-preview")
                } else if FileReader.supports(download.url) {
                    FileReader(file: download).accessibilityIdentifier("file-preview")
                } else {
                    BlankSlate(symbol: file.symbol, title: "无法预览此格式", hint: "可以通过右上角的分享按钮在其他 App 中打开。")
                }
                #else
                BlankSlate(symbol: file.symbol, title: file.filename)
                #endif
            } else {
                ProgressView("正在打开…").frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Palette.app.ignoresSafeArea()).mausStyle()
        .task(id: attempt) {
            guard download == nil else { return }
            failure = nil
            do {
                let temporary: URL
                if context.ownUpload, let local = try await model.documents.export(file, in: context.thread) {
                    temporary = local
                } else if context.message.isEmpty || context.message.hasPrefix("local-") {
                    failure = "本地预览已不可用。可以重新选择文件，或在消息送达后再打开。"
                    return
                } else {
                    temporary = try await model.server.export(file, thread: context.thread, message: context.message)
                }
                let retained = DownloadedFile(temporary)
                #if os(iOS)
                if file.videoFile {
                    let asset = AVURLAsset(url: temporary)
                    if (try? await asset.load(.isPlayable)) == true,
                       let tracks = try? await asset.loadTracks(withMediaType: .video), !tracks.isEmpty {
                        try Task.checkCancellation()
                        player = AVPlayer(playerItem: AVPlayerItem(asset: asset))
                    }
                } else if file.mime == "application/pdf" || temporary.pathExtension.lowercased() == "pdf" {
                    let document = await PDFReader.read(temporary)
                    try Task.checkCancellation()
                    pdf = document
                }
                #endif
                try Task.checkCancellation()
                download = retained
                if file.videoFile, model.thumbnails.cached(file, thread: context.thread, message: context.message) == nil,
                   let frame = await videoFrame(temporary), !Task.isCancelled {
                    model.thumbnails.store(frame, for: file, thread: context.thread, message: context.message)
                }
            } catch {
                guard !Task.isCancelled else { return }
                if case ClientError.server(401, _) = error { model.report(error) }
                failure = error.localizedDescription
            }
        }
    }
}
