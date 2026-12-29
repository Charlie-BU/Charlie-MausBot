#if os(iOS)
import SwiftUI
import UserNotifications

@MainActor
final class NotificationDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        PhoneAlerts.shared.didRegister(token)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        PhoneAlerts.shared.failed()
    }

    func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        BrowserOrientation.lockedMask ?? [.portrait, .landscapeLeft, .landscapeRight]
    }

    nonisolated private static func parse(_ request: UNNotificationRequest) -> MessageAlert? {
        MessageAlert.remote(request.content.userInfo, identifier: request.identifier)
    }

    // UIKit may update its state-restoration snapshot inside the completion block.
    // Keep that call on the main actor, including when the payload is ignored.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping @Sendable (UNNotificationPresentationOptions) -> Void) {
        let alert = Self.parse(notification.request)
        Task { @MainActor in
            if let alert { PhoneAlerts.shared.current?.receive(alert, sequence: nil) }
            completionHandler([])
        }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping @Sendable () -> Void) {
        let alert = response.actionIdentifier == UNNotificationDefaultActionIdentifier ? Self.parse(response.notification.request) : nil
        Task { @MainActor in
            if let alert { PhoneAlerts.shared.opened = alert }
            completionHandler()
        }
    }
}

@MainActor @Observable
final class PhoneAlerts {
    static let shared = PhoneAlerts()
    @ObservationIgnored weak var current: Workspace?
    @ObservationIgnored private var request: Task<Void, Never>?
    var opened: MessageAlert?
    private(set) var denied = false
    private(set) var enabled = false
    private(set) var status = "开启后，锁屏也能收到新消息。"
    private(set) var busy = false
    let environment: String? = {
        guard let raw = Bundle.main.infoDictionary?["MausPushEnvironment"] as? String,
              ["sandbox", "production"].contains(raw) else { return nil }
        return raw
    }()

    func clearDelivered(in thread: String, through date: Date, for model: Workspace) async {
        guard current === model, model.local.remoteAlerts else { return }
        let pairing = model.server.connection.notificationKey
        let center = UNUserNotificationCenter.current()
        let notices = await center.deliveredNotifications()
        guard current === model, !Task.isCancelled else { return }
        let identifiers = notices.compactMap { item -> String? in
            let request = item.request
            guard item.date <= date,
                  let alert = MessageAlert.remote(request.content.userInfo, identifier: request.identifier),
                  alert.pairing == pairing, alert.threadId == thread else { return nil }
            return request.identifier
        }
        if !identifiers.isEmpty { center.removeDeliveredNotifications(withIdentifiers: identifiers) }
    }

    func detach() {
        if current?.local.remoteAlerts == true { UIApplication.shared.unregisterForRemoteNotifications() }
        request?.cancel()
        request = nil
        current = nil
        opened = nil
        enabled = false
        denied = false
        busy = false
        status = "开启后，锁屏也能收到新消息。"
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
    }

    func connect(_ model: Workspace) async {
        current = model
        guard model.file != nil, !busy else { return }
        if model.local.pushRemovalPending { disable(model); return }
        guard environment != nil else { return }
        let permission = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        guard current === model, !Task.isCancelled, !busy else { return }
        denied = permission == .denied
        if model.local.remoteAlerts {
            if denied || !model.local.alertsEnabled { disable(model) }
            else { register() }
        }
    }

    func authorize(_ model: Workspace) async {
        guard environment != nil, !busy, model.hasLiveServer, model.file != nil else { return }
        current = model
        busy = true
        do {
            let allowed = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
            guard current === model else { return }
            guard !model.closed && model.local.alertsEnabled else { busy = false; return }
            denied = !allowed
            guard allowed else { busy = false; return }
            model.local.pushRemovalPending = false
            model.local.remoteAlerts = true
            model.scheduleSave()
            register()
        } catch {
            guard current === model else { return }
            busy = false
            status = "无法申请通知权限，请稍后重试。"
        }
    }

    private func register() {
        busy = true
        status = "正在确认推送服务…"
        request?.cancel()
        request = Task {
            do { try await Task.sleep(for: .seconds(15)) } catch { return }
            if busy { failed() }
        }
        UIApplication.shared.registerForRemoteNotifications()
    }

    func failed() {
        guard current?.local.remoteAlerts == true else { return }
        request?.cancel()
        busy = false
        enabled = false
        status = "Apple 未返回推送凭据，请检查网络与签名。"
    }

    func didRegister(_ token: Data) {
        guard let model = current, model.local.remoteAlerts, model.local.alertsEnabled,
              let environment, let bundle = Bundle.main.bundleIdentifier else { return }
        let previous = request
        previous?.cancel()
        request = Task {
            await previous?.value
            guard current === model, !Task.isCancelled else { return }
            defer { if !Task.isCancelled { busy = false } }
            do {
                let state: PushRegistration = try await model.server.get("push/device")
                guard !Task.isCancelled else { return }
                enabled = false
                guard state.push == "on" else {
                    status = state.push == "no-account" ? "服务尚未关联推送中继。" : "服务未开启手机推送。"
                    return
                }
                let reply = try await model.server.registerPush(token, environment: environment, bundleID: bundle)
                guard !Task.isCancelled, current === model else { return }
                enabled = reply.relay == "registered" && reply.device?.environment == environment &&
                    reply.device?.platform == "apns" && reply.device?.pairing == model.server.connection.notificationKey
                status = enabled ? "已注册锁屏推送，提醒不含消息正文。" :
                    (reply.relay == "incompatible" ? "中继不支持当前应用标识或签名环境。" : "推送中继尚未确认，请重试。")
            } catch {
                guard !Task.isCancelled, current === model else { return }
                enabled = false
                status = "推送注册失败，请检查服务版本和网络。"
                if case ClientError.server(401, _) = error { model.report(error) }
            }
        }
    }

    func disable(_ model: Workspace) {
        let previous = request
        previous?.cancel()
        current = model
        model.local.remoteAlerts = false
        model.local.pushRemovalPending = true
        model.scheduleSave()
        enabled = false
        UIApplication.shared.unregisterForRemoteNotifications()
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        busy = true
        request = Task {
            await previous?.value
            guard current === model, !Task.isCancelled else { return }
            defer { if !Task.isCancelled { busy = false } }
            do {
                try await model.server.change("push/device", method: "DELETE")
                guard current === model, !Task.isCancelled else { return }
                model.local.pushRemovalPending = false
                model.scheduleSave()
                status = "已关闭锁屏推送。"
            } catch {
                guard current === model, !Task.isCancelled else { return }
                status = "已关闭本机通知，联网后会重试服务端注销。"
                if case ClientError.server(401, _) = error { model.report(error) }
            }
        }
    }
}

struct NotificationPreferences: View {
    @Environment(Workspace.self) private var model
    @Environment(\.openURL) private var openURL
    private let service = PhoneAlerts.shared
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Toggle(isOn: Binding(get: { model.local.alertsEnabled }, set: { value in
                model.local.alertsEnabled = value
                if !value {
                    model.incomingAlert = nil
                    if model.local.remoteAlerts { service.disable(model) }
                }
                model.scheduleSave()
            })) {
                Label("新消息提醒", systemImage: "bell").font(.subheadline.weight(.medium))
            }.accessibilityIdentifier("alerts-on")
            if model.local.pushRemovalPending {
                HStack {
                    Text("正在等待服务端注销通知。").font(.footnote).foregroundStyle(Palette.inkSecondary)
                    Spacer()
                    if service.busy { ProgressView() }
                    else { Button("重试") { service.disable(model) }.textButton().disabled(!model.hasLiveServer) }
                }.frame(minHeight: 44)
            } else if model.local.alertsEnabled {
                if service.environment == nil {
                    Text("仅前台提醒。当前版本未启用 Apple 推送。").font(.footnote).foregroundStyle(Palette.inkSecondary)
                } else {
                    Divider()
                    HStack {
                        Text(service.enabled ? "锁屏通知" : "仅前台提醒").font(.subheadline)
                        Spacer()
                        if service.busy { ProgressView() }
                        else if service.denied {
                            Button("系统设置") {
                                if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                            }.textButton()
                        } else {
                            if model.local.remoteAlerts {
                                Button("关闭") { service.disable(model) }.textButton()
                            }
                            if !service.enabled {
                                Button(model.local.remoteAlerts ? "重试" : "开启") { Task { await service.authorize(model) } }
                                    .textButton().disabled(!model.hasLiveServer)
                            }
                        }
                    }.frame(minHeight: 44)
                    Text(service.denied ? "请在系统设置中允许通知。" : service.status).font(.footnote).foregroundStyle(Palette.inkSecondary)
                }
            }
        }.toolCard()
    }
}
#endif
