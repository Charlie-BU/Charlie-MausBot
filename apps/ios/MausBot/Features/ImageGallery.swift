import SwiftUI
import ImageIO
#if os(iOS)
import Photos
import UniformTypeIdentifiers
#endif

struct Gallery {
    let items: [ChatImage]
    let index: Int
}

struct ImageGallery: View {
    let gallery: Gallery
    var usesNativeZoom = false
    var onSelect: (ChatImage) -> Void = { _ in }
    @State private var index: Int
    @State private var drag = CGFloat.zero
    @State private var zoomed = false
    @State private var notice: String?
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduced

    init(gallery: Gallery, usesNativeZoom: Bool = false, onSelect: @escaping (ChatImage) -> Void = { _ in }) {
        self.gallery = gallery
        self.usesNativeZoom = usesNativeZoom
        self.onSelect = onSelect
        _index = State(initialValue: gallery.index)
    }

    var body: some View {
        let activeDrag = usesNativeZoom ? 0 : drag
        ZStack {
            Color.black.opacity(1 - min(0.55, abs(activeDrag) / 560)).ignoresSafeArea()
            #if os(iOS)
            TabView(selection: $index) {
                ForEach(gallery.items.indices, id: \.self) { i in
                    GalleryPage(item: gallery.items[i], selected: i == index, zoomed: $zoomed, notice: $notice)
                        .tag(i)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .ignoresSafeArea()
            .offset(y: activeDrag)
            .scaleEffect(reduced || usesNativeZoom ? 1 : max(0.82, 1 - abs(activeDrag) / 1000))
            .simultaneousGesture(pullDown, isEnabled: !usesNativeZoom)
            .statusBarHidden()
            #else
            GalleryPage(item: gallery.items[index], selected: true, zoomed: $zoomed, notice: $notice).id(index)
            #endif
            VStack {
                HStack {
                    IconButton("xmark", "关闭图片", size: 16) { dismiss() }
                        .foregroundStyle(.white).background(.black.opacity(0.4), in: Circle())
                        .accessibilityIdentifier("close-gallery")
                    Spacer()
                    if gallery.items.count > 1 {
                        Text("\(index + 1) / \(gallery.items.count)").font(.footnote.weight(.medium))
                            .monospacedDigit().foregroundStyle(.white).padding(.horizontal, 12).frame(height: 34)
                            .background(.black.opacity(0.42), in: Capsule()).accessibilityIdentifier("gallery-page")
                    }
                }
                Spacer()
                #if os(macOS)
                HStack {
                    Button("上一张") { index -= 1 }.disabled(index == 0)
                    Button("下一张") { index += 1 }.disabled(index + 1 == gallery.items.count)
                }
                #endif
                if let notice {
                    Text(notice).font(.callout).foregroundStyle(.white).padding(14)
                        .background(.black.opacity(0.72), in: RoundedRectangle(cornerRadius: 18))
                        .transition(.opacity)
                        .task(id: notice) {
                            do { try await Task.sleep(for: .seconds(3)) } catch { return }
                            self.notice = nil
                        }
                }
            }.padding(.horizontal, 16).padding(.vertical, 12)
        }
        .preferredColorScheme(.dark)
        .tint(.white)
        .onChange(of: index, initial: true) {
            zoomed = false
            if gallery.items.indices.contains(index) { onSelect(gallery.items[index]) }
            let adjacent = [index - 1, index + 1].compactMap { gallery.items.indices.contains($0) ? gallery.items[$0] : nil }
            if model.online { model.thumbnails.prefetch(adjacent, using: model.server) }
        }
        .onChange(of: usesNativeZoom) { if usesNativeZoom { drag = 0 } }
        .accessibilityAction(.escape) { dismiss() }
    }

    private var pullDown: some Gesture {
        DragGesture(minimumDistance: 16)
            .onChanged { event in
                guard !zoomed, event.translation.height > 0, abs(event.translation.width) * 1.8 < event.translation.height else { return }
                drag = event.translation.height
            }
            .onEnded { event in
                if !zoomed && (drag > 120 || (drag > 36 && event.velocity.height > 600)) { dismiss() }
                else { withAnimation(reduced ? MausMotion.reducedFade : MausMotion.panel) { drag = 0 } }
            }
    }
}

private struct GalleryPage: View {
    let item: ChatImage
    let selected: Bool
    @Binding var zoomed: Bool
    @Binding var notice: String?
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var data: Data?
    @State private var full: CGImage?
    @State private var failed = false
    #if os(iOS)
    @State private var menuPoint = UnitPoint.center
    @State private var showingMenu = false
    @State private var pendingShare = false
    @State private var share: PhotoExport?
    #endif
    @State private var attempt = 0
    @State private var saving = false

    private var thumbnail: CGImage? { model.thumbnails.cached(item.file, thread: item.thread, message: item.message) }

    var body: some View {
        ZStack {
            if let pixels = full ?? thumbnail {
                #if os(iOS)
                ZoomingPhoto(image: pixels, active: selected, zoomed: $zoomed, close: { dismiss() }, menu: openMenu)
                    .accessibilityLabel(item.file.filename)
                    .accessibilityIdentifier("gallery-image")
                    .accessibilityValue(zoomed ? "已放大" : "适应屏幕")
                    .accessibilityAction(named: "图片操作") { openMenu(.center) }
                    .popover(isPresented: $showingMenu, attachmentAnchor: .point(menuPoint)) {
                        VStack(spacing: 0) {
                            menuButton("复制", symbol: "doc.on.doc", perform: copy)
                            Divider()
                            menuButton("保存", symbol: "square.and.arrow.down", perform: save)
                            Divider()
                            menuButton("分享", symbol: "square.and.arrow.up") { pendingShare = true }
                        }
                        .disabled(data == nil || saving)
                        .font(.body).foregroundStyle(.primary)
                        .padding(.horizontal, 16).padding(.vertical, 6).frame(width: 184)
                        .presentationBackground(Palette.panel.opacity(0.84))
                        .presentationCompactAdaptation(.popover)
                        .onDisappear {
                            if pendingShare && selected { prepareShare() }
                            pendingShare = false
                        }
                    }
                #else
                Image(decorative: pixels, scale: 1).resizable().scaledToFit()
                #endif
            }
            if failed {
                Button("重新加载原图", systemImage: "arrow.clockwise") { attempt += 1 }
                    .foregroundStyle(.white).padding(14).background(.black.opacity(0.56), in: Capsule())
            } else if full == nil && thumbnail == nil || saving {
                ProgressView().tint(.white)
            } else if data == nil && selected {
                VStack {
                    Spacer()
                    ProgressView().tint(.white).padding(.bottom, 64)
                }.allowsHitTesting(false)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .task(id: selected ? attempt : -1) { await load() }
        #if os(iOS)
        .onChange(of: selected) { if !selected { showingMenu = false } }
        .sheet(item: $share) { photo in
            PhotoShare(photo: photo)
        }
        #endif
    }

    private func load() async {
        failed = false
        guard selected else { full = nil; data = nil; return }
        do {
            let bytes = try await model.thumbnails.originals.data(for: item, using: model.server, online: model.online)
            try Task.checkCancellation()
            let pixels = await Task.detached(priority: .userInitiated) { Upload.thumbnail(bytes, bound: 3584) }.value
            try Task.checkCancellation()
            guard let pixels else { throw ClientError.invalidFile }
            data = bytes
            full = pixels
        } catch {
            guard !Task.isCancelled else { return }
            if case ClientError.server(401, _) = error { model.report(error) }
            failed = true
        }
    }

    #if os(iOS)
    private func openMenu(_ point: UnitPoint) {
        guard selected else { return }
        menuPoint = point
        showingMenu = true
    }

    private func menuButton(_ title: String, symbol: String, perform: @escaping () -> Void) -> some View {
        Button {
            perform()
            showingMenu = false
        } label: {
            HStack(spacing: 14) {
                Text(title)
                Spacer()
                Image(systemName: symbol).imageScale(.medium)
            }
            .frame(minHeight: 46).contentShape(Rectangle())
        }.buttonStyle(TouchStyle())
    }

    private func copy() {
        guard let data, let source = CGImageSourceCreateWithData(data as CFData, nil), let type = CGImageSourceGetType(source) else { return }
        UIPasteboard.general.setData(data, forPasteboardType: type as String)
        notice = "已复制图片"
    }

    private func prepareShare() {
        guard let data, !saving else { return }
        saving = true
        let name = item.file.filename
        Task {
            defer { saving = false }
            do {
                let file = try await Task.detached(priority: .userInitiated) { try PhotoExport(data, name: name) }.value
                if selected { share = file }
            } catch {
                notice = "无法导出原图，请检查存储空间。"
            }
        }
    }

    private func save() {
        guard let bytes = data, !saving else { return }
        saving = true
        Task {
            defer { saving = false }
            let permission = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
            guard permission == .authorized || permission == .limited else {
                notice = "请在系统设置中允许 MausBot 添加照片。"
                return
            }
            do {
                try await PHPhotoLibrary.shared().performChanges { @Sendable [bytes] in
                    PHAssetCreationRequest.forAsset().addResource(with: .photo, data: bytes, options: nil)
                }
                notice = "已保存到照片"
            } catch { notice = "保存失败，请检查照片权限与存储空间。" }
        }
    }
    #endif
}

#if os(iOS)
private final class PhotoExport: Identifiable, Sendable {
    let url: URL

    init(_ data: Data, name: String) throws {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil), let type = CGImageSourceGetType(source),
              let ext = UTType(type as String)?.preferredFilenameExtension else { throw ClientError.invalidFile }
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        url = folder.appending(component: (name as NSString).deletingPathExtension.safeFilename ?? "MausBot").appendingPathExtension(ext)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        do {
            try data.write(to: url, options: .completeFileProtection)
        } catch {
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
    }

    deinit { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
}

private struct PhotoShare: UIViewControllerRepresentable {
    let photo: PhotoExport
    func makeUIViewController(context: Context) -> UIActivityViewController {
        let activity = UIActivityViewController(activityItems: [photo.url], applicationActivities: nil)
        activity.completionWithItemsHandler = { [photo] _, _, _, _ in withExtendedLifetime(photo) {} }
        return activity
    }
    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}
#endif
