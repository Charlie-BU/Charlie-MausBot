import SwiftUI

struct AccountView: View {
    let disconnect: () -> Void
    @Environment(Workspace.self) private var model
    @State private var confirm = false
    @State private var invite = false
    @State private var copied = false

    private var relay: Bool { model.server.connection.origin.host == "relay-only.invalid" }
    private var restriction: String? {
        if model.companion { return "请在配对的电脑上连接另一台设备。" }
        if !model.admin { return "仅管理员可以生成连接码。" }
        if !model.pairingCodes { return "此服务由组织管理，请通过成员页面邀请。" }
        if !model.online { return "恢复连接后可生成邀请。" }
        return nil
    }

    var body: some View {
        @Bindable var state = model
        VStack(spacing: 6) {
            SheetTitle("设备与连接")
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    identity
                    if let restriction {
                        Label(restriction, systemImage: "lock").font(.subheadline).foregroundStyle(Palette.inkSecondary).toolCard()
                    } else {
                        Button { invite = true } label: {
                            ToolRow(symbol: "qrcode", title: "连接另一台设备", subtitle: "二维码与一次性连接码").toolCard()
                        }.buttonStyle(.plain).accessibilityIdentifier("invite-device")
                    }
                    VStack(alignment: .leading, spacing: 12) {
                        Label("外观", systemImage: "circle.lefthalf.filled").font(.subheadline.weight(.medium))
                        Picker("外观", selection: $state.local.appearance) {
                            Text("跟随系统").tag(Appearance.system)
                            Text("浅色").tag(Appearance.light)
                            Text("深色").tag(Appearance.dark)
                        }.segmentedControl().accessibilityIdentifier("appearance")
                    }.toolCard()
                    #if os(iOS)
                    NotificationPreferences()
                    #endif
                    Button("断开配对", role: .destructive) { confirm = true }
                        .foregroundStyle(Palette.danger).textButton(minHeight: 48).frame(maxWidth: .infinity)
                        .accessibilityIdentifier("disconnect")
                        .confirmAction("断开配对？", isPresented: $confirm,
                                       message: "这会清除这台设备上的草稿、未发送消息和本地缓存。",
                                       confirm: "断开配对", destructive: true, perform: disconnect)
                }.padding(16)
            }
        }.sheetSurface()
        .sheet(isPresented: $invite) { DeviceInvite().environment(model) }
        .onChange(of: model.admin && model.pairingCodes) { if !$1 { invite = false } }
    }

    private var identity: some View {
        let connection = model.server.connection
        let address = connection.origin.absoluteString
        let role = model.admin ? "管理员" : (model.companion ? "电脑配对" : "普通设备")
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 16) {
                Avatar(glyph: .maus, size: 59, state: model.online ? .happy : .thinking)
                VStack(alignment: .leading, spacing: 6) {
                    Text(connection.serverName.nonempty ?? "MausBot").font(.title3.bold()).lineLimit(2)
                    HStack(spacing: 9) {
                        Label(model.online ? "已连接" : "正在重连", systemImage: model.online ? "checkmark.circle.fill" : "arrow.triangle.2.circlepath")
                            .foregroundStyle(model.online ? Palette.success : Palette.warning)
                        Text(role).foregroundStyle(Palette.inkSecondary)
                    }.font(.footnote)
                }
            }
            Divider()
            if !relay {
                Button {
                    copyText(address)
                    copied = true
                } label: {
                    HStack {
                        Text(verbatim: address).lineLimit(2).truncationMode(.middle)
                        Spacer()
                        Image(systemName: copied ? "checkmark" : "doc.on.doc").contentTransition(.symbolEffect(.replace))
                    }.frame(minHeight: 44).contentShape(Rectangle())
                }.font(.subheadline).foregroundStyle(Palette.inkSecondary)
                    .accessibilityLabel(copied ? "地址已复制" : "复制服务地址，" + address)
                    .task(id: copied) {
                        guard copied else { return }
                        try? await Task.sleep(for: .seconds(2))
                        copied = false
                    }
            }
            if connection.routes != nil {
                Label(relay ? "加密中继" : "端到端加密", systemImage: "lock.shield").font(.footnote).foregroundStyle(Palette.success)
            } else if connection.origin.scheme == "http" {
                Text("未加密的本地连接，请仅在受信任的网络使用。").font(.footnote).foregroundStyle(Palette.warning)
            }
            if !model.online {
                Button("重新连接") { model.reconnect() }.textButton(maxWidth: .infinity).plate(22, interactive: true)
            }
        }.toolCard()
    }
}

private struct DeviceInvite: View {
    @Environment(Workspace.self) private var model
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var administrator = false
    @State private var offer: DeviceOffer?
    @State private var sessions: Set<String>?
    @State private var image: CGImage?
    @State private var status: String?
    @State private var busy = false
    @State private var hidden = false
    @State private var closed = false
    @State private var pendingRevocation: String?
    @State private var confirmAdmin = false

    var body: some View {
        VStack {
            SheetTitle("连接另一台设备", busy: busy)
            ScrollView {
                VStack(spacing: 18) {
                    if let offer {
                        if phase == .active && !hidden && Double.nowMS < offer.expiresAt {
                            details(offer).privacySensitive()
                        } else {
                            Label("邀请已隐藏", systemImage: "lock.fill").frame(minHeight: 250)
                        }
                    } else if model.cloudHome {
                        Label("此服务仅允许管理员设备", systemImage: "lock.shield")
                    } else {
                        Picker("授权范围", selection: $administrator) {
                            Text("普通设备").tag(false)
                            Text("管理员").tag(true)
                        }.segmentedControl().accessibilityIdentifier("invitation-roles").disabled(busy)
                        Text(administrator ? "管理员可更改配置和管理其他设备，仅授权给自己的设备。" : "可使用会话和收件箱，无法管理服务配置。")
                            .font(.callout).foregroundStyle(Palette.inkSecondary)
                    }
                    if let status {
                        Text(status).font(.subheadline).foregroundStyle(Palette.inkSecondary).accessibilityIdentifier("invitation-status")
                    }
                    Button {
                        if (administrator || model.cloudHome) && offer == nil { confirmAdmin = true }
                        else { issue() }
                    } label: {
                        HStack {
                            if busy { ProgressView().controlSize(.small) }
                            Text(offer == nil ? "生成一次性邀请" : "刷新连接码")
                        }.frame(maxWidth: .infinity)
                    }.buttonStyle(InkButton()).disabled(busy || !model.online || phase != .active)
                        .accessibilityIdentifier("issue-invitation")
                        .confirmAction("允许另一台设备管理这项服务？", isPresented: $confirmAdmin,
                                       confirm: "生成管理员邀请") { issue() }
                    if offer != nil || pendingRevocation != nil {
                        Button("撤销邀请", role: .destructive) { issue(revokeOnly: true) }
                            .textButton().disabled(busy).accessibilityIdentifier("revoke-invitation")
                    }
                }.multilineTextAlignment(.center).padding(22)
                    .animation(reduced ? nil : MausMotion.panel, value: offer?.id)
            }
        }
        .sheetSurface()
        .interactiveDismissDisabled(busy)
        .task(id: offer?.id) { if let offer { await monitor(offer) } }
        .task(id: offer?.id) {
            guard let current = offer else { return }
            while current.expiresAt > Double.nowMS {
                let remaining = current.expiresAt.date.timeIntervalSinceNow
                do { try await Task.sleep(for: .seconds(min(600, max(0, remaining)))) } catch { return }
            }
            if !Task.isCancelled, offer?.id == current.id { clear(); status = "邀请已过期" }
        }
        .onChange(of: phase) { _, value in
            if value != .active { hidden = true }
            else if let offer { Task { await check(offer) } }
            else { hidden = false }
        }
        .onDisappear {
            closed = true
            guard let id = offer?.id ?? pendingRevocation else { return }
            clear()
            let server = model.server
            Task {
                do { try await server.cancelOffer(id) }
                catch { model.notice = "未能确认邀请已撤销。请勿分享，到期后将自动失效。" }
            }
        }
    }

    @ViewBuilder private func details(_ offer: DeviceOffer) -> some View {
        if offer.link != nil {
            Group {
                if let image {
                    Image(decorative: image, scale: 1).interpolation(.none).resizable().scaledToFit()
                } else { ProgressView() }
            }.frame(width: 212, height: 212).padding(4)
                .background(Color.white, in: RoundedRectangle(cornerRadius: 18))
                .accessibilityElement(children: .ignore).accessibilityLabel("配对二维码").accessibilityIdentifier("offer-qr")
            Text("在另一台设备上打开 MausBot 扫码").font(.subheadline)
        }
        if let address = offer.address(fallback: model.server.connection.origin) {
            VStack(spacing: 9) {
                Text(offer.link == nil ? "请手动输入服务地址和一次性连接码" : "或输入服务地址和一次性连接码")
                    .font(.footnote).foregroundStyle(Palette.inkSecondary)
                Text(verbatim: address).font(.footnote).textSelection(.enabled)
                Text(verbatim: offer.code).font(.title2.monospaced().weight(.semibold)).minimumScaleFactor(0.7)
                    .lineLimit(1).accessibilityIdentifier("offer-code")
            }.frame(maxWidth: .infinity).toolCard()
        } else {
            Text(offer.link == nil ? "此连接没有可用的配对地址，请在服务器上设置公开地址。" : "加密中继仅支持扫码，无法手动输入连接码。")
                .font(.footnote).foregroundStyle(Palette.inkSecondary)
        }
        TimelineView(.periodic(from: .now, by: 1)) { clock in
            let seconds = max(0, Int(ceil(offer.expiresAt.date.timeIntervalSince(clock.date))))
            Label(String(format: "%d:%02d 后失效 · 关闭即撤销", seconds / 60, seconds % 60), systemImage: "timer")
                .font(.footnote.monospacedDigit()).foregroundStyle(Palette.inkSecondary)
        }
    }

    private func clear() {
        offer = nil
        image = nil
        sessions = nil
        hidden = false
    }

    private func issue(revokeOnly: Bool = false) {
        guard !busy, !closed, model.admin, model.pairingCodes else { return }
        let elevated = administrator || model.cloudHome
        busy = true
        status = nil
        pendingRevocation = offer?.id ?? pendingRevocation
        clear()
        Task {
            defer { busy = false }
            do {
                if let id = pendingRevocation {
                    try await model.server.cancelOffer(id)
                    pendingRevocation = nil
                }
                if revokeOnly { status = "邀请已撤销"; return }
                guard !closed, model.admin, model.online, phase == .active else { return }
                let known = try? await model.server.deviceSessions()
                guard !closed, model.admin, model.online, phase == .active else { return }
                guard elevated || !model.cloudHome else { return }
                let next = try await model.server.offer(administrator: elevated)
                guard !closed, model.admin, phase == .active else {
                    try await model.server.cancelOffer(next.id)
                    return
                }
                sessions = known
                offer = next
            } catch {
                if case ClientError.server(401, _) = error { model.report(error) }
                status = pendingRevocation != nil ? "未能确认原邀请已撤销，请重试。" : error.localizedDescription
            }
        }
    }

    private func monitor(_ current: DeviceOffer) async {
        let qr = await current.qr()
        guard offer?.id == current.id else { return }
        image = qr
        if qr == nil && current.link != nil { status = "二维码生成失败，请尝试手动连接。" }
        while !Task.isCancelled, offer?.id == current.id {
            let remaining = current.expiresAt.date.timeIntervalSinceNow
            if remaining <= 0 { clear(); status = "邀请已过期"; return }
            do { try await Task.sleep(for: .seconds(min(3, remaining))) } catch { return }
            if phase == .active { await check(current) }
        }
    }

    private func check(_ current: DeviceOffer) async {
        guard offer?.id == current.id else { return }
        if current.expiresAt <= Double.nowMS { clear(); status = "邀请已过期"; return }
        do {
            let active = try await model.server.offerOpen(current.id)
            guard offer?.id == current.id, phase == .active, !Task.isCancelled else { return }
            guard current.expiresAt > Double.nowMS else { clear(); status = "邀请已过期"; return }
            if active {
                hidden = false
                status = nil
            } else {
                let known = sessions
                clear()
                status = "邀请已使用或已撤销"
                if let known, let devices = try? await model.server.deviceSessions(), !devices.isSubset(of: known),
                   offer == nil, !busy { status = "新设备已连接，邀请已失效" }
            }
        } catch {
            guard offer?.id == current.id else { return }
            hidden = true
            status = "正在确认邀请是否有效…"
            if case ClientError.server(401, _) = error { model.report(error) }
        }
    }
}
