import SwiftUI
import PhotosUI

struct PairView: View {
    var working: Bool
    var issue: String?
    var incoming: Invitation? = nil
    var pair: (Invitation) -> Void
    @State private var address = ""
    @State private var code = ""
    @State private var scanned: Invitation?
    @State private var validation: String?
    @State private var scanning = false
    @State private var photo: PhotosPickerItem?
    @State private var manual = false
    @Environment(\.accessibilityReduceMotion) private var reduced
    @FocusState private var focus: Field?
    private enum Field { case host, code }

    var body: some View {
        GeometryReader { geometry in
            ScrollView {
                VStack(spacing: 0) {
                    Spacer(minLength: 32)
                    Avatar(glyph: .maus, size: manual ? 84 : 110, state: working ? .thinking : .idle)
                    Text("MausBot").font(.maus(29, .semibold)).padding(.top, 16)
                    Text("连接你的工作区").font(.maus(15)).foregroundStyle(Palette.inkSecondary)
                        .padding(.top, 6)
                    Spacer(minLength: 36)
                    VStack(spacing: 12) {
                        if let scanned { confirmation(scanned).transition(reduced ? .identity : .lift) }
                        else if manual { form.transition(reduced ? .identity : .lift) }
                        else {
                            ViewThatFits(in: .horizontal) {
                                Text("在电脑端打开「设置 → 手机和设备」\n选择「配对手机」")
                                    .fixedSize(horizontal: true, vertical: false)
                                Text("在电脑端打开设置\n进入「手机和设备」\n选择「配对手机」")
                            }
                            .font(.maus(14)).foregroundStyle(Palette.inkSecondary).lineSpacing(4)
                            .multilineTextAlignment(.center).padding(.bottom, 12)
                        }
                        if let error = validation ?? issue {
                            Text(error).font(.maus(13)).foregroundStyle(Palette.danger).fixedSize(horizontal: false, vertical: true)
                        }
                        if scanned?.routes == nil, (try? Invitation.origin(address))?.scheme == "http" {
                            Text("局域网 HTTP 不加密，只在受信任的网络中连接。")
                                .font(.maus(13)).foregroundStyle(Palette.warning)
                        }
                        if manual || scanned != nil {
                            Button(action: submit) {
                                HStack {
                                    if working { ProgressView().controlSize(.small).tint(Palette.app) }
                                    Text(working ? "正在连接…" : "连接")
                                }.frame(maxWidth: .infinity)
                            }
                            .buttonStyle(InkButton()).disabled(working || address.trimmed.isEmpty || code.trimmed.isEmpty)
                            .accessibilityIdentifier("pair-connect")
                        } else {
                            Button {
                                #if os(iOS) && !targetEnvironment(macCatalyst)
                                guard QRReader.supported else {
                                    validation = "此设备不支持实时扫码，请从相册识别或手动配对。"
                                    return
                                }
                                scanning = true
                                #else
                                switchMode()
                                #endif
                            } label: {
                                Label("扫描配对二维码", systemImage: "qrcode.viewfinder")
                                    .frame(maxWidth: .infinity, minHeight: 50)
                            }.buttonStyle(InkButton()).accessibilityIdentifier("pair-scan")
                        }
                        if scanned == nil {
                            ViewThatFits(in: .horizontal) {
                                HStack(spacing: 18) { alternatives }.fixedSize(horizontal: true, vertical: false)
                                VStack(spacing: 0) { alternatives }
                            }
                        }
                    }.textFieldStyle(.plain).disabled(working || photo != nil)
                        .animation(reduced ? nil : MausMotion.menu, value: validation ?? issue)
                        .animation(reduced ? nil : MausMotion.panel, value: scanned != nil)
                    Spacer(minLength: 24)
                }
                .frame(maxWidth: 408, minHeight: geometry.size.height)
                .padding(.horizontal, 24).frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .onChange(of: incoming, initial: true) { _, invite in
            if let invite { photo = nil; show(invite) }
        }
        .task(id: photo) {
            guard let selected = photo else { return }
            defer { if photo == selected { photo = nil } }
            do {
                guard let data = try await selected.loadTransferable(type: Data.self) else { throw ClientError.invalidFile }
                let invite = try await PairPhoto.read(data)
                try Task.checkCancellation()
                if photo == selected { show(invite) }
            } catch {
                if !Task.isCancelled { validation = error.localizedDescription }
            }
        }
        #if os(iOS)
        .textInputAutocapitalization(.never)
        #endif
        #if os(iOS) && !targetEnvironment(macCatalyst)
        .sheet(isPresented: $scanning) {
            QRReader { result in
                scanning = false
                switch result {
                case .success(let input): unpack(input)
                case .failure: validation = "扫描已中断。请重新打开相机，也可以从相册识别或手动配对。"
                }
            }
        }
        #endif
    }

    @ViewBuilder private var alternatives: some View {
        if !manual {
            let reading = photo != nil
            PhotosPicker(selection: $photo, matching: .images) {
                if reading { ProgressView().controlSize(.small).frame(minHeight: 46) }
                else { Text("从相册识别").font(.maus(15, .medium)).frame(minHeight: 46).contentShape(Rectangle()) }
            }.accessibilityIdentifier("pair-photo")
        }
        Button(action: switchMode) {
            Text(manual ? "返回扫码配对" : "使用配对码或链接")
                .font(.maus(15, .medium)).frame(minHeight: 46).contentShape(Rectangle())
        }.accessibilityIdentifier("pair-manual")
    }

    private func confirmation(_ scanned: Invitation) -> some View {
        HStack(spacing: 10) {
            Image(systemName: scanned.routes == nil ? "qrcode" : "lock.shield")
                .font(.system(size: 23)).foregroundStyle(Palette.inkSecondary)
            VStack(alignment: .leading, spacing: 4) {
                Text(scanned.routes == nil ? "已读取配对链接" : "端到端加密配对")
                    .font(.maus(15, .semibold))
                Text(scanned.origin.host == "relay-only.invalid" ? "MausBot 中继" : scanned.origin.absoluteString)
                    .lineLimit(2).font(.maus(13)).foregroundStyle(Palette.inkSecondary)
            }
            Spacer(minLength: 0)
            IconButton("xmark", "更换配对链接", size: 13) {
                self.scanned = nil
                code = ""
                address = ""
            }
        }.padding(.vertical, 9).fieldSurface()
    }

    private var form: some View {
        VStack(spacing: 12) {
            TextField("服务地址或配对链接", text: Binding(get: { address }, set: { updateAddress($0) }))
                .focused($focus, equals: .host).disableAutocorrection(true)
                .fieldSurface().submitLabel(.next)
                .accessibilityIdentifier("pair-address")
                .onSubmit { focus = .code }
                #if os(iOS)
                .keyboardType(.URL)
                .textContentType(.URL)
                #endif
            SecureField("配对码", text: $code).focused($focus, equals: .code)
                .submitLabel(.go).onSubmit(submit).fieldSurface()
                .accessibilityIdentifier("pair-code")
                .onChange(of: code) { _, _ in if !code.isEmpty { validation = nil } }
                #if os(iOS)
                .textContentType(.oneTimeCode)
                #endif
        }
    }

    private func switchMode() {
        focus = nil
        validation = nil
        withAnimation(reduced ? nil : MausMotion.panel) { manual.toggle() }
    }

    private func show(_ value: Invitation) {
        focus = nil
        scanned = value
        address = value.origin.absoluteString
        code = value.credential
        validation = nil
    }

    private func updateAddress(_ input: String) {
        validation = nil
        if input.contains("#") || input.contains("?") || input.lowercased().hasPrefix("openmausbot://") {
            unpack(input)
        } else {
            if address != input && !code.isEmpty { code = "" }
            address = input
        }
    }

    private func unpack(_ input: String) {
        do {
            show(try Invitation(address: input, code: ""))
        } catch {
            scanned = nil
            code = ""
            address = ""
            validation = error.localizedDescription
        }
    }

    private func submit() {
        guard !working else { return }
        do {
            let value = try scanned ?? Invitation(address: address, code: code)
            focus = nil
            validation = nil
            pair(value)
        } catch { validation = error.localizedDescription }
    }
}
