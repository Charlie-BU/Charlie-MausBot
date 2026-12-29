import SwiftUI
#if os(iOS) && !targetEnvironment(macCatalyst)
import Photos
import PhotosUI
#endif

struct ConnectionsView: View {
    enum Category: String, CaseIterable, Identifiable {
        case all
        case iphone
        case external
        case customMcp

        var id: String { rawValue }

        var title: String {
            switch self {
            case .all: return "全部"
            case .iphone: return "iPhone"
            case .external: return "非 iPhone"
            case .customMcp: return "自定义 MCP"
            }
        }
    }

    @Environment(Workspace.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.layoutDirection) private var direction
    @State private var category: Category = .all
    @State private var tabForward = true
    @State private var managingAlarms = false
    @State private var managingShortcuts = false

    private var bridge: PhoneBridge { model.phoneBridge }

    private var categorySelection: Binding<Category> {
        Binding(
            get: { category },
            set: { next in
                guard next != category else { return }
                let before = Category.allCases.firstIndex(of: category) ?? 0
                let after = Category.allCases.firstIndex(of: next) ?? 0
                tabForward = (after >= before) != (direction == .rightToLeft)
                withAnimation(MausMotion.state(MausMotion.panel, reduced: reduced)) {
                    category = next
                }
            }
        )
    }

    var body: some View {
        VStack(spacing: 8) {
            SheetTitle("应用与连接")
            Picker("连接类型", selection: categorySelection) {
                ForEach(Category.allCases) { item in
                    Text(item.title).tag(item)
                }
            }
            .segmentedControl()
            .padding(.horizontal, 16)
            .accessibilityIdentifier("connections-filter")

            ZStack {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 12) {
                        if category == .all || category == .iphone {
                            iphoneSection
                        }
                        if category == .all || category == .external {
                            externalSection
                        }
                        if category == .all || category == .customMcp {
                            customMcpSection
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, 4)
                    .padding(.bottom, 20)
                }
                .refreshable {
                    bridge.refreshPermissions()
                    await bridge.loadOverview(in: model)
                }
                .id(category)
                .transition(.directionalSlide(forward: tabForward, reduced: reduced))
            }
        }
        .sheetSurface()
        .sheet(isPresented: $managingAlarms) {
            PhoneAlarmsSheet().environment(model)
        }
        .sheet(isPresented: $managingShortcuts) {
            PhoneShortcutsSheet().environment(model)
        }
        .task {
            bridge.refreshPermissions()
            await bridge.loadOverview(in: model)
        }
        .onChange(of: phase) { _, next in
            if next == .active {
                bridge.refreshPermissions()
            }
        }
    }

    @ViewBuilder
    private var iphoneSection: some View {
        sectionHeader("iPhone · 可在本机管理")
        if bridge.phoneNotOffered {
            Label("当前工作区由多人共享，不支持接入个人 iPhone 原生能力。", systemImage: "lock")
                .font(.subheadline)
                .foregroundStyle(Palette.inkSecondary)
                .toolCard()
        } else {
            if let issue = bridge.syncIssue?.nonempty {
                Label(issue, systemImage: "exclamationmark.circle")
                    .font(.footnote)
                    .foregroundStyle(Palette.warning)
                    .toolCard()
            }
            ForEach(PhoneCapabilityKind.allCases) { kind in
                iphoneCapabilityCard(kind)
            }
        }
    }

    private func iphoneCapabilityCard(_ kind: PhoneCapabilityKind) -> some View {
        let state = bridge.permission(for: kind)
        let enabled = bridge.isEnabled(kind, in: model)
        let busy = bridge.busyCapability == kind
        return VStack(alignment: .leading, spacing: 10) {
            if case .authorized = state, !busy {
                Toggle(isOn: Binding(
                    get: { bridge.isEnabled(kind, in: model) },
                    set: { next in bridge.toggleAuthorized(next, for: kind, in: model) }
                )) {
                    capabilityLabel(kind, enabled: enabled)
                }
                .toggleStyle(.switch)
                .accessibilityIdentifier("phone-toggle-" + kind.rawValue)
            } else {
                HStack(spacing: 12) {
                    capabilityLabel(kind, enabled: enabled)
                    capabilityControl(for: kind, state: state, busy: busy)
                }
            }

            if case .authorized(_, let degradedNote?) = state {
                Divider()
                HStack(spacing: 8) {
                    Text(degradedNote)
                        .font(.footnote)
                        .foregroundStyle(Palette.warning)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    #if os(iOS) && !targetEnvironment(macCatalyst)
                    if kind == .photos, case .authorized("limited", _) = state {
                        Button {
                            if let presenter = PhoneUIKitHost.topViewController() {
                                PHPhotoLibrary.shared().presentLimitedLibraryPicker(from: presenter)
                            }
                        } label: {
                            Text("选择照片")
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(Palette.accentText)
                                .padding(.horizontal, 10)
                                .frame(minWidth: 44, minHeight: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("调整可访问的照片范围")
                        .accessibilityIdentifier("photos-limited-picker")
                    }
                    #endif
                    #if os(iOS)
                    settingsButton(label: "系统设置", accessibility: "前往系统设置调整" + kind.title)
                    #endif
                }
            } else if case .denied = state {
                Divider()
                HStack(spacing: 8) {
                    Text("已在系统设置中关闭权限。")
                        .font(.footnote)
                        .foregroundStyle(Palette.inkSecondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    #if os(iOS)
                    settingsButton(label: "去设置", accessibility: "前往系统设置开启" + kind.title)
                    #endif
                }
            } else if case .unsupported(let reason) = state {
                Text(reason)
                    .font(.footnote)
                    .foregroundStyle(Palette.inkSecondary)
            }

            if kind == .alarms && (state.isAuthorized || !bridge.alarms.alarms.isEmpty) {
                Divider()
                Button {
                    managingAlarms = true
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "list.bullet")
                            .foregroundStyle(Palette.accentText)
                            .accessibilityHidden(true)
                        Text("管理已设定的闹钟")
                            .font(.subheadline.weight(.medium))
                        Spacer(minLength: 4)
                        Text("\(bridge.alarms.alarms.count) 个")
                            .font(.footnote.monospacedDigit())
                            .foregroundStyle(Palette.inkSecondary)
                        Image(systemName: "chevron.forward")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Palette.inkTertiary)
                            .accessibilityHidden(true)
                    }
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("manage-alarms")
                .accessibilityLabel("管理已设定的闹钟，共 \(bridge.alarms.alarms.count) 个")
            }

            if kind == .shortcuts && (state.isAuthorized || !bridge.shortcuts.shortcuts.isEmpty) {
                let enabledCount = bridge.shortcuts.shortcuts.filter(\.enabled).count
                Divider()
                Button {
                    managingShortcuts = true
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "bolt.horizontal")
                            .foregroundStyle(Palette.accentText)
                            .accessibilityHidden(true)
                        Text("管理授权快捷指令")
                            .font(.subheadline.weight(.medium))
                        Spacer(minLength: 4)
                        Text("\(enabledCount) 个")
                            .font(.footnote.monospacedDigit())
                            .foregroundStyle(Palette.inkSecondary)
                        Image(systemName: "chevron.forward")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Palette.inkTertiary)
                            .accessibilityHidden(true)
                    }
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("manage-shortcuts")
                .accessibilityLabel("管理授权快捷指令，已启用 \(enabledCount) 个")
            }
        }
        .toolCard()
    }

    private func capabilityLabel(_ kind: PhoneCapabilityKind, enabled: Bool) -> some View {
        HStack(spacing: 12) {
            IPhoneAppIcon(kind: kind, enabled: enabled, size: 38)
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 4) {
                Text(kind.title).font(.body.weight(.medium))
                Text(kind.summary)
                    .font(.footnote)
                    .foregroundStyle(Palette.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder
    private func capabilityControl(
        for kind: PhoneCapabilityKind,
        state: PhonePermissionState,
        busy: Bool
    ) -> some View {
        if busy {
            ProgressView()
                .frame(minWidth: 44, minHeight: 44)
        } else {
            switch state {
            case .notDetermined:
                Button {
                    Task { await bridge.setEnabled(true, for: kind, in: model) }
                } label: {
                    Text("连接")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Palette.accentText)
                        .padding(.horizontal, 12)
                        .frame(minWidth: 56, minHeight: 44)
                        .background(Palette.accentText.opacity(0.12), in: Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("连接" + kind.title)
                .accessibilityIdentifier("phone-connect-" + kind.rawValue)
            case .authorized:
                EmptyView()
            case .denied:
                Text("未授权")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(Palette.warning)
            case .unsupported:
                Text("不可用")
                    .font(.caption)
                    .foregroundStyle(Palette.inkTertiary)
            }
        }
    }

    #if os(iOS)
    private func settingsButton(label: String, accessibility: String) -> some View {
        Button {
            if let url = URL(string: UIApplication.openSettingsURLString) {
                openURL(url)
            }
        } label: {
            Text(label)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Palette.accentText)
                .padding(.horizontal, 10)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(accessibility)
    }
    #endif

    @ViewBuilder
    private var externalSection: some View {
        sectionHeader("非 iPhone · 在电脑上管理")
        if let error = bridge.overviewError, bridge.overview == nil {
            overviewFailureCard(error)
        } else if let overview = bridge.overview {
            if overview.externalApps.isEmpty {
                emptyReadOnlyCard(
                    symbol: "app.connected.to.app.below.fill",
                    title: "暂未连接非 iPhone 外部应用",
                    hint: "GitHub、Gmail、邮箱与托管应用连接请在电脑上配置和管理。"
                )
            } else {
                ForEach(overview.externalApps) { app in
                    externalAppRow(app)
                }
            }
        } else if bridge.loadingOverview {
            ProgressView().frame(maxWidth: .infinity).padding(.vertical, 20)
        }
    }

    private func externalAppRow(_ app: ConnectionsOverview.ExternalApp) -> some View {
        let subtitle = app.detail?.nonempty ?? ""
        let statusText = app.isConnected ? "已连接" : "需在电脑处理"
        let statusColor = app.isConnected ? Palette.success : Palette.warning
        return HStack(spacing: 12) {
            ExternalAppIcon(app: app, size: 38)
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: app.name).font(.body.weight(.medium))
                if !subtitle.isEmpty {
                    Text(verbatim: subtitle)
                        .font(.footnote)
                        .foregroundStyle(Palette.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Text("在电脑上管理")
                    .font(.caption)
                    .foregroundStyle(Palette.inkTertiary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            Text(statusText)
                .font(.caption.weight(.medium))
                .foregroundStyle(statusColor)
                .fixedSize(horizontal: true, vertical: false)
        }
        .toolCard()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(app.name)，\(statusText)，在电脑上管理")
        .accessibilityValue(subtitle)
        .accessibilityIdentifier("external-app-" + app.id)
    }

    @ViewBuilder
    private var customMcpSection: some View {
        sectionHeader("自定义 MCP · 在电脑上管理")
        if let error = bridge.overviewError, bridge.overview == nil {
            overviewFailureCard(error)
        } else if let overview = bridge.overview {
            if overview.customMcp.isEmpty {
                emptyReadOnlyCard(
                    symbol: "server.rack",
                    title: "暂未添加自定义 MCP",
                    hint: "自定义 MCP 服务请在电脑端 MausBot 设置中添加与管理。"
                )
            } else {
                ForEach(overview.customMcp) { server in
                    customMcpRow(server)
                }
            }
        } else if bridge.loadingOverview {
            ProgressView().frame(maxWidth: .infinity).padding(.vertical, 20)
        }
    }

    private func customMcpRow(_ server: ConnectionsOverview.CustomMcp) -> some View {
        let statusColor: Color = switch server.status {
        case "connected": Palette.success
        case "needs_sign_in": Palette.warning
        default: Palette.inkSecondary
        }
        let icon = server.transport == "http" ? "network" : "terminal"
        return HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.body.weight(.medium))
                .foregroundStyle(Palette.inkSecondary)
                .frame(width: 36, height: 36)
                .background(Palette.inset, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: server.name).font(.body.weight(.medium))
                Text(verbatim: "\(server.transportLabel) · \(server.scopeLabel)")
                    .font(.footnote)
                    .foregroundStyle(Palette.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                Text("在电脑上管理")
                    .font(.caption)
                    .foregroundStyle(Palette.inkTertiary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            Text(server.statusLabel)
                .font(.caption.weight(.medium))
                .foregroundStyle(statusColor)
                .fixedSize(horizontal: true, vertical: false)
        }
        .toolCard()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(server.name)，\(server.statusLabel)，在电脑上管理")
        .accessibilityValue("\(server.transportLabel)，\(server.scopeLabel)")
        .accessibilityIdentifier("custom-mcp-" + server.name)
    }

    private func sectionHeader(_ title: String) -> some View {
        Text(title)
            .font(.footnote.weight(.medium))
            .foregroundStyle(Palette.inkSecondary)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 10)
            .padding(.leading, 6)
            .accessibilityAddTraits(.isHeader)
    }

    private func emptyReadOnlyCard(symbol: String, title: String, hint: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Label(title, systemImage: symbol)
                .font(.subheadline.weight(.medium))
            Text(hint)
                .font(.footnote)
                .foregroundStyle(Palette.inkSecondary)
        }
        .toolCard()
        .accessibilityElement(children: .combine)
    }

    private func overviewFailureCard(_ message: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(message, systemImage: "exclamationmark.circle")
                .font(.subheadline)
                .foregroundStyle(Palette.warning)
            Button {
                Task { await bridge.loadOverview(in: model) }
            } label: {
                Text("重新加载")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Palette.accentText)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(bridge.loadingOverview)
        }
        .toolCard()
    }
}

private struct PhoneAlarmsSheet: View {
    @Environment(Workspace.self) private var model
    @State private var issue: String?

    private var alarmsExecutor: PhoneAlarmsExecutor { model.phoneBridge.alarms }

    var body: some View {
        VStack(spacing: 8) {
            SheetTitle("MausBot 闹钟")
            if let issue = issue?.nonempty {
                Text(issue)
                    .font(.footnote)
                    .foregroundStyle(Palette.danger)
                    .padding(.horizontal, 16)
            }
            if alarmsExecutor.alarms.isEmpty {
                BlankSlate(
                    symbol: "alarm",
                    title: "还没有设定闹钟",
                    hint: "你可以在对话中让授权的 Bot 为你设定、调整或关闭闹钟。"
                )
            } else {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 10) {
                        ForEach(alarmsExecutor.alarms) { alarm in
                            alarmRow(alarm)
                        }
                    }
                    .padding(16)
                }
            }
        }
        .sheetSurface()
        .onAppear { alarmsExecutor.refresh() }
    }

    private func alarmRow(_ alarm: PhoneAlarmRecord) -> some View {
        HStack(spacing: 10) {
            Toggle(isOn: Binding(
                get: { alarm.enabled },
                set: { enabled in
                    Task {
                        do {
                            issue = nil
                            try await alarmsExecutor.setEnabled(enabled, id: alarm.id)
                        } catch {
                            issue = error.localizedDescription
                        }
                    }
                }
            )) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: alarm.timeLabel)
                        .font(.title2.monospacedDigit().weight(.semibold))
                        .foregroundStyle(alarm.enabled ? Palette.ink : Palette.inkSecondary)
                    Text(verbatim: "\(alarm.title) · \(alarm.repeatSummary)")
                        .font(.footnote)
                        .foregroundStyle(Palette.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .toggleStyle(.switch)
            .accessibilityIdentifier("alarm-toggle-" + alarm.id.uuidString.lowercased())

            IconButton("trash", "删除闹钟 \(alarm.timeLabel)", size: 15) {
                do {
                    issue = nil
                    try alarmsExecutor.remove(id: alarm.id)
                } catch {
                    issue = error.localizedDescription
                }
            }
            .foregroundStyle(Palette.danger)
            .accessibilityIdentifier("alarm-delete-" + alarm.id.uuidString.lowercased())
        }
        .toolCard()
    }
}

/// iOS 26+ Liquid Glass style native app icons for iPhone capabilities.
private struct IPhoneAppIcon: View {
    let kind: PhoneCapabilityKind
    let enabled: Bool
    var size: CGFloat = 38

    private var cornerRadius: CGFloat { size * 0.24 }

    var body: some View {
        ZStack {
            switch kind {
            case .calendar:
                calendarIcon
            case .alarms:
                clockIcon
            case .location:
                locationIcon
            case .messages:
                messagesIcon
            case .photos:
                photosIcon
            case .shortcuts:
                shortcutsIcon
            }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        .overlay(glassRim)
        .shadow(color: Color.black.opacity(0.18), radius: 2, y: 1)
        .opacity(enabled ? 1 : 0.72)
    }

    private var glassRim: some View {
        ZStack {
            LinearGradient(
                colors: [Color.white.opacity(0.28), Color.white.opacity(0.03), Color.clear],
                startPoint: .top,
                endPoint: .center
            )
            .allowsHitTesting(false)
            RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                .strokeBorder(
                    LinearGradient(
                        colors: [Color.white.opacity(0.45), Color.white.opacity(0.08)],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    ),
                    lineWidth: 0.75
                )
        }
    }

    private var calendarIcon: some View {
        let now = Date.now
        let weekday = now.formatted(.dateTime.weekday(.abbreviated))
        let day = now.formatted(.dateTime.day())
        return ZStack {
            LinearGradient(
                colors: [Color(red: 1, green: 1, blue: 1), Color(red: 0.94, green: 0.95, blue: 0.97)],
                startPoint: .top,
                endPoint: .bottom
            )
            VStack(spacing: -1) {
                Text(verbatim: weekday)
                    .font(.system(size: size * 0.21, weight: .bold, design: .rounded))
                    .foregroundStyle(Color(red: 1.0, green: 0.23, blue: 0.19))
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Text(verbatim: day)
                    .font(.system(size: size * 0.50, weight: .light, design: .rounded))
                    .foregroundStyle(Color(red: 0.11, green: 0.11, blue: 0.12))
                    .monospacedDigit()
            }
            .padding(.horizontal, 2)
        }
    }

    private var clockIcon: some View {
        ZStack {
            LinearGradient(
                colors: [Color(red: 0.17, green: 0.17, blue: 0.19), Color(red: 0.05, green: 0.05, blue: 0.06)],
                startPoint: .top,
                endPoint: .bottom
            )
            Circle()
                .fill(Color.white)
                .padding(size * 0.12)
            ForEach(0..<12, id: \.self) { index in
                Capsule()
                    .fill(Color(red: 0.12, green: 0.12, blue: 0.14).opacity(index % 3 == 0 ? 0.9 : 0.45))
                    .frame(width: index % 3 == 0 ? 1.2 : 0.8, height: size * 0.07)
                    .offset(y: -size * 0.30)
                    .rotationEffect(.degrees(Double(index) * 30))
            }
            // Hour hand (10 o'clock)
            Capsule()
                .fill(Color(red: 0.10, green: 0.10, blue: 0.12))
                .frame(width: 1.7, height: size * 0.19)
                .offset(y: -size * 0.085)
                .rotationEffect(.degrees(-60))
            // Minute hand (2 o'clock)
            Capsule()
                .fill(Color(red: 0.10, green: 0.10, blue: 0.12))
                .frame(width: 1.4, height: size * 0.25)
                .offset(y: -size * 0.115)
                .rotationEffect(.degrees(60))
            // Iconic orange second hand & center pin
            Capsule()
                .fill(Color(red: 1.0, green: 0.58, blue: 0.0))
                .frame(width: 0.9, height: size * 0.29)
                .offset(y: -size * 0.11)
                .rotationEffect(.degrees(180))
            Circle()
                .fill(Color(red: 1.0, green: 0.58, blue: 0.0))
                .frame(width: 3, height: 3)
        }
    }

    private var locationIcon: some View {
        ZStack {
            LinearGradient(
                colors: [Color(red: 0.22, green: 0.65, blue: 1.0), Color(red: 0.0, green: 0.45, blue: 1.0)],
                startPoint: .top,
                endPoint: .bottom
            )
            Image(systemName: "location.fill")
                .font(.system(size: size * 0.48, weight: .semibold))
                .foregroundStyle(Color.white)
                .offset(x: -0.5, y: 0.5)
        }
    }

    private static let photoPetalColors: [Color] = [
        Color(red: 1.00, green: 0.58, blue: 0.00),
        Color(red: 1.00, green: 0.80, blue: 0.00),
        Color(red: 0.30, green: 0.85, blue: 0.39),
        Color(red: 0.19, green: 0.82, blue: 0.78),
        Color(red: 0.20, green: 0.68, blue: 0.96),
        Color(red: 0.35, green: 0.34, blue: 0.84),
        Color(red: 0.69, green: 0.32, blue: 0.87),
        Color(red: 1.00, green: 0.22, blue: 0.37),
    ]

    private var messagesIcon: some View {
        ZStack {
            LinearGradient(
                colors: [Color(red: 0.42, green: 0.96, blue: 0.48), Color(red: 0.15, green: 0.78, blue: 0.30)],
                startPoint: .top,
                endPoint: .bottom
            )
            Image(systemName: "message.fill")
                .font(.system(size: size * 0.50, weight: .semibold))
                .foregroundStyle(Color.white)
        }
    }

    private var photosIcon: some View {
        ZStack {
            LinearGradient(
                colors: [Color.white, Color(red: 0.95, green: 0.95, blue: 0.97)],
                startPoint: .top,
                endPoint: .bottom
            )
            ForEach(0..<8, id: \.self) { index in
                Capsule()
                    .fill(Self.photoPetalColors[index].opacity(0.84))
                    .frame(width: size * 0.22, height: size * 0.34)
                    .offset(y: -size * 0.16)
                    .rotationEffect(.degrees(Double(index) * 45))
            }
        }
    }

    private var shortcutsIcon: some View {
        let tile = size * 0.37
        return ZStack {
            LinearGradient(
                colors: [Color(red: 0.14, green: 0.15, blue: 0.34), Color(red: 0.08, green: 0.09, blue: 0.22)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            RoundedRectangle(cornerRadius: tile * 0.28, style: .continuous)
                .fill(
                    LinearGradient(
                        colors: [Color(red: 0.16, green: 0.82, blue: 0.84), Color(red: 0.16, green: 0.52, blue: 0.96)],
                        startPoint: .leading,
                        endPoint: .trailing
                    )
                )
                .frame(width: tile, height: tile)
                .rotationEffect(.degrees(45))
                .scaleEffect(x: 1.15, y: 0.72)
                .offset(y: size * 0.10)
            RoundedRectangle(cornerRadius: tile * 0.28, style: .continuous)
                .fill(
                    LinearGradient(
                        colors: [Color(red: 1.00, green: 0.42, blue: 0.45), Color(red: 0.93, green: 0.25, blue: 0.58)],
                        startPoint: .leading,
                        endPoint: .trailing
                    )
                )
                .frame(width: tile, height: tile)
                .rotationEffect(.degrees(45))
                .scaleEffect(x: 1.15, y: 0.72)
                .offset(y: -size * 0.09)
        }
    }
}

/// Official brand icons for non-iPhone connected apps, with SF Symbol fallback.
private struct ExternalAppIcon: View {
    let app: ConnectionsOverview.ExternalApp
    var size: CGFloat = 38

    @Environment(\.colorScheme) private var scheme

    private static let assetBySlug: [String: (asset: String, template: Bool)] = [
        "github": ("AppGitHub", true),
        "gmail": ("AppGmail", false),
        "railway": ("AppRailway", true),
        "slack": ("AppSlack", false),
        "notion": ("AppNotion", true),
        "linear": ("AppLinear", false),
        "figma": ("AppFigma", false),
        "x": ("AppX", true),
        "twitter": ("AppX", true),
        "discord": ("AppDiscord", false),
        "stripe": ("AppStripe", false),
        "gitlab": ("AppGitLab", false),
        "jira": ("AppJira", false),
        "googlecalendar": ("AppGoogleCalendar", false),
        "google_calendar": ("AppGoogleCalendar", false),
        "google-calendar": ("AppGoogleCalendar", false),
        "googledrive": ("AppGoogleDrive", false),
        "google_drive": ("AppGoogleDrive", false),
        "google-drive": ("AppGoogleDrive", false),
        "googledocs": ("AppGoogleDocs", false),
        "google_docs": ("AppGoogleDocs", false),
        "google-docs": ("AppGoogleDocs", false),
        "googlesheets": ("AppGoogleSheets", false),
        "google_sheets": ("AppGoogleSheets", false),
        "google-sheets": ("AppGoogleSheets", false),
        "dropbox": ("AppDropbox", false),
        "lark": ("AppLark", false),
        "feishu": ("AppLark", false),
    ]

    private var resolved: (asset: String, template: Bool)? {
        let slug = app.id.split(separator: ":", maxSplits: 1).last.map(String.init)?.lowercased() ?? app.id.lowercased()
        if let hit = Self.assetBySlug[slug] { return hit }
        let normalizedName = app.name.lowercased().replacingOccurrences(of: " ", with: "")
        return Self.assetBySlug[normalizedName]
    }

    private var cornerRadius: CGFloat { size * 0.24 }

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                .fill(scheme == .dark ? Color.white.opacity(0.08) : Color.white)
            if let entry = resolved {
                markImage(entry.asset)
                    .renderingMode(entry.template ? .template : .original)
                    .resizable()
                    .scaledToFit()
                    .foregroundStyle(Palette.ink)
                    .padding(size * 0.20)
            } else {
                Image(systemName: app.symbol)
                    .font(.body.weight(.medium))
                    .foregroundStyle(Palette.inkSecondary)
            }
        }
        .frame(width: size, height: size)
        .overlay(
            RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                .strokeBorder(Palette.hairline, lineWidth: 0.75)
        )
    }

    private func markImage(_ name: String) -> Image {
        #if os(macOS)
        let path = "MausBot/Resources/Images.xcassets/" + name + ".imageset/mark.svg"
        return Image(nsImage: NSImage(contentsOfFile: path) ?? NSImage())
        #elseif targetEnvironment(macCatalyst) && VERIFICATION
        if let path = Bundle.main.path(forResource: name, ofType: "png"),
           let image = UIImage(contentsOfFile: path) {
            return Image(uiImage: image)
        }
        return Image(systemName: app.symbol)
        #else
        return Image(name)
        #endif
    }
}
