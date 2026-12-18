import Foundation
#if os(iOS) && !targetEnvironment(macCatalyst) && canImport(MessageUI)
import MessageUI
import UIKit

@MainActor
private final class MonitoredMessageComposeController: MFMessageComposeViewController {
    var onDismissWithoutResult: (() -> Void)?

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || (parent == nil && presentingViewController == nil) {
            onDismissWithoutResult?()
        }
    }
}

@MainActor
final class PhoneMessagePresenter: NSObject, MFMessageComposeViewControllerDelegate {
    static let shared = PhoneMessagePresenter()

    private var continuation: CheckedContinuation<PhoneJobReply, Never>?
    private var pendingRecipients: [String] = []

    static func attach(to bridge: PhoneBridge) {
        let presenter = shared
        bridge.canSendMessages = { MFMessageComposeViewController.canSendText() }
        bridge.messageSender = { recipients, text in
            await presenter.present(recipients: recipients, text: text)
        }
        bridge.refreshPermissions()
    }

    func present(recipients: [String], text: String) async -> PhoneJobReply {
        guard UIApplication.shared.applicationState == .active else {
            return .failure("Open MausBot on the iPhone to review and tap Send on this message.", code: "foreground_required")
        }
        guard MFMessageComposeViewController.canSendText() else {
            return .failure("This device cannot send SMS or iMessage.", code: "unsupported")
        }
        guard continuation == nil else {
            return .failure("Another message draft is already open on the iPhone.", code: "foreground_required")
        }
        guard let presenter = Self.topViewController() else {
            return .failure("Open MausBot on the iPhone to review and tap Send on this message.", code: "foreground_required")
        }

        let controller = MonitoredMessageComposeController()
        controller.messageComposeDelegate = self
        controller.onDismissWithoutResult = { [weak self] in
            self?.cancelIfPending()
        }
        if !recipients.isEmpty {
            controller.recipients = recipients
        }
        controller.body = text
        pendingRecipients = recipients

        return await withCheckedContinuation { continuation in
            self.continuation = continuation
            presenter.present(controller, animated: true) { [weak self, weak controller] in
                if controller?.presentingViewController == nil {
                    self?.cancelIfPending()
                }
            }
        }
    }

    private func cancelIfPending() {
        guard let waiter = continuation else { return }
        continuation = nil
        pendingRecipients = []
        waiter.resume(returning: .failure("Message compose closed without sending.", code: "denied"))
    }

    nonisolated func messageComposeViewController(
        _ controller: MFMessageComposeViewController,
        didFinishWith result: MessageComposeResult
    ) {
        Task { @MainActor in
            let recipients = self.pendingRecipients
            self.pendingRecipients = []
            let waiter = self.continuation
            self.continuation = nil
            controller.dismiss(animated: true) {
                let reply: PhoneJobReply
                switch result {
                case .sent:
                    reply = .success(.object([
                        "status": .string("sent"),
                        "recipients": .array(recipients.map(PhoneJSON.string)),
                    ]))
                case .cancelled:
                    reply = .failure("The user cancelled sending the message on their iPhone.", code: "denied")
                case .failed:
                    reply = .failure("iOS failed to send the message.")
                @unknown default:
                    reply = .failure("Message compose closed without sending.")
                }
                waiter?.resume(returning: reply)
            }
        }
    }

    private static func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .filter { $0.activationState == .foregroundActive }
        let root = scenes
            .flatMap(\.windows)
            .first(where: \.isKeyWindow)?.rootViewController
            ?? scenes.flatMap(\.windows).first?.rootViewController
        var current = root
        while let presented = current?.presentedViewController {
            if presented.isBeingDismissed { return nil }
            current = presented
        }
        guard let candidate = current,
              !candidate.isBeingDismissed,
              !candidate.isBeingPresented,
              candidate.presentedViewController == nil,
              candidate.viewIfLoaded?.window != nil else {
            return nil
        }
        return candidate
    }
}
#else
@MainActor
enum PhoneMessagePresenter {
    static func attach(to bridge: PhoneBridge) {}
}
#endif
