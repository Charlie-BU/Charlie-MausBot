import SwiftUI
#if os(iOS)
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

struct AttachmentStrip<Badge: View>: View {
    let files: [Attachment]
    let thread: String
    let message: String
    let mine: Bool
    let badge: Badge?
    @Environment(Navigation.self) private var navigation
    @Namespace private var mediaSpace
    var body: some View {
        let column = GridItem(.flexible(), spacing: 5, alignment: mine ? .bottomTrailing : .bottomLeading)
        let columns = Array(repeating: column, count: min(2, max(1, files.count)))
        LazyVGrid(columns: columns, alignment: mine ? .trailing : .leading, spacing: 5) {
            ForEach(Array(files.enumerated()), id: \.offset) { index, file in
                let origin = SheetOrigin(space: mediaSpace, index: index)
                let corner = index == files.count - 1 ? badge : nil
                Button {
                    let context = MessageFiles(thread: thread, message: message, files: files)
                    navigation.panel = .attachment(file, context, origin: origin)
                } label: {
                    if file.visual {
                        FileThumbnail(file: file, thread: thread, message: message, mine: mine,
                                      maximum: files.count == 1 ? (mine ? 150 : 192) : 132)
                    } else {
                        HStack(spacing: 9) {
                            Image(systemName: file.symbol)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(file.filename).font(.subheadline).lineLimit(2).truncationMode(.middle)
                                Text(file.imageFile ? "查看图片" : (file.kind == "audio" ? "语音" : "查看文件")).font(.caption).foregroundStyle(Palette.inkSecondary)
                            }
                        }
                        .padding(12).padding(.bottom, corner == nil ? 0 : 8)
                        .background(Palette.inset, in: RoundedRectangle(cornerRadius: 14))
                    }
                }
                .zoomSource(origin)
                .accessibilityLabel("打开 " + file.filename)
                .overlay(alignment: .bottomTrailing) { corner }
            }
        }.frame(maxWidth: files.count == 1 ? (files[0].visual ? (mine ? 150 : 192) : 256) : 270)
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
        let request = phase != .background && model.online ? key : nil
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
            } else if failed == key || request == nil {
                Image(systemName: "photo.badge.exclamationmark").foregroundStyle(Palette.inkSecondary)
            } else { ProgressView().controlSize(.small) }
        }.frame(width: width, height: height).clipShape(RoundedRectangle(cornerRadius: min(14, maximum * 0.16)))
        .task(id: request) {
            if loaded?.key != key || phase == .background { loaded = nil }
            guard request != nil, loaded == nil else { return }
            failed = nil
            do {
                let image = try await model.thumbnails.load(file, thread: thread, message: message, using: model.server)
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

struct AttachmentView: View {
    let context: MessageFiles
    private let items: [Attachment]
    @State private var index: Int
    @State private var forward = true
    @Environment(\.accessibilityReduceMotion) private var reduced

    init(file: Attachment, context: MessageFiles) {
        self.context = context
        items = context.gallery(for: file)
        _index = State(initialValue: items.firstIndex(of: file) ?? 0)
    }

    var body: some View {
        VStack(spacing: 0) {
            SheetTitle(items[index].filename).lineLimit(1).truncationMode(.middle)
            AttachmentPage(file: items[index], thread: context.thread, message: context.message, step: step)
                .id(index)
                .transition(reduced ? .opacity : .asymmetric(
                    insertion: .move(edge: forward ? .trailing : .leading),
                    removal: .move(edge: forward ? .leading : .trailing)))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .clipped()
            if items.count > 1 {
                HStack(spacing: 18) {
                    IconButton("chevron.backward", "上一张", size: 15) { step(-1) }.disabled(index == 0)
                    Text("\(index + 1) / \(items.count)").font(.subheadline).monospacedDigit()
                        .accessibilityLabel("第 \(index + 1) 张，共 \(items.count) 张")
                    IconButton("chevron.forward", "下一张", size: 15) { step(1) }.disabled(index == items.count - 1)
                }.padding(.bottom, 6)
            }
        }.sheetSurface()
    }

    private func step(_ change: Int) {
        guard items.indices.contains(index + change) else { return }
        forward = change > 0
        withAnimation(reduced ? nil : .snappy(duration: 0.28)) { index += change }
    }
}

private final class DownloadedFile {
    let url: URL
    init(_ url: URL) { self.url = url }
    deinit { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
}

private struct AttachmentPage: View {
    let file: Attachment
    let thread: String
    let message: String
    let step: (Int) -> Void
    @Environment(Workspace.self) private var model
    @State private var download: DownloadedFile?
    @State private var preview: URL?
    @State private var failure: String?
    @State private var attempt = 0
    @State private var full: CGImage?

    var body: some View {
        VStack(spacing: 0) {
            if let failure {
                BlankSlate(symbol: "arrow.down.doc", title: "无法打开", hint: failure)
                Button("重新下载") { attempt += 1 }.buttonStyle(InkButton()).padding()
            } else if let url = download?.url {
                if let full {
                    ZoomableImage(pixels: full, step: step).accessibilityLabel(file.filename)
                } else {
                    BlankSlate(symbol: file.symbol, title: file.filename)
                }
                HStack(spacing: 18) {
                    #if os(iOS)
                    if full == nil || url.pathExtension.lowercased() == "gif" {
                        Button("预览") { preview = url }.buttonStyle(InkButton())
                    }
                    #endif
                    ShareLink(item: url) { Label("保存或分享", systemImage: "square.and.arrow.up") }
                        .buttonStyle(InkButton())
                }.padding()
            } else {
                ProgressView("正在下载…").frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        #if os(iOS)
        .quickLookPreview($preview)
        #endif
        .task(id: attempt) {
            guard download == nil else { return }
            failure = nil
            do {
                let target = try await model.server.export(file, thread: thread, message: message)
                let retained = DownloadedFile(target)
                try Task.checkCancellation()
                if file.imageFile {
                    let image = await Task.detached(priority: .userInitiated) {
                        Upload.thumbnail(target, bound: 4096)
                    }.value
                    try Task.checkCancellation()
                    full = image
                }
                download = retained
            } catch {
                guard !Task.isCancelled else { return }
                if case ClientError.server(401, _) = error { model.report(error) }
                failure = error.localizedDescription
            }
        }
    }
}

private struct ZoomableImage: View {
    let pixels: CGImage
    var step: (Int) -> Void
    @State private var scale: CGFloat = 1
    @State private var pan = CGSize.zero
    @GestureState private var zoom: CGFloat = 1
    @GestureState private var move = CGSize.zero
    @Environment(\.accessibilityReduceMotion) private var reduced

    var body: some View {
        GeometryReader { geo in
            let factor = min(6, max(1, scale * zoom))
            let end = clamp(geo.size, factor, move)
            Image(decorative: pixels, scale: 1).resizable().scaledToFit()
                .frame(width: geo.size.width, height: geo.size.height)
                .scaleEffect(factor).offset(end).contentShape(Rectangle())
                .gesture(MagnifyGesture()
                    .updating($zoom) { value, state, _ in state = value.magnification }
                    .onEnded { value in
                        scale = min(6, max(1, scale * value.magnification))
                        pan = clamp(geo.size, scale, .zero)
                    })
                .simultaneousGesture(DragGesture().updating($move) { value, state, _ in state = value.translation }
                    .onEnded { value in
                        let delta = value.translation
                        if scale == 1, zoom == 1, abs(delta.width) > max(48, abs(delta.height) * 1.4) {
                            step(delta.width < 0 ? 1 : -1)
                        } else { pan = clamp(geo.size, scale, delta) }
                    })
                .onTapGesture(count: 2) {
                    withAnimation(reduced ? nil : .snappy) {
                        scale = scale == 1 ? 2.5 : 1
                        pan = .zero
                    }
                }
        }.clipped()
    }

    private func clamp(_ size: CGSize, _ factor: CGFloat, _ delta: CGSize) -> CGSize {
        let w = CGFloat(pixels.width), h = CGFloat(pixels.height)
        let fit = min(size.width / w, size.height / h) * factor
        let x = max(0, (w * fit - size.width) / 2)
        let y = max(0, (h * fit - size.height) / 2)
        return CGSize(width: min(x, max(-x, pan.width + delta.width)), height: min(y, max(-y, pan.height + delta.height)))
    }
}
