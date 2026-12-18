import CoreLocation
import Foundation
import MapKit

@MainActor
final class PhoneLocationExecutor: NSObject, CLLocationManagerDelegate {
    private var activeManager: CLLocationManager?
    private var authContinuations: [CheckedContinuation<Bool, Never>] = []
    private var locationContinuations: [CheckedContinuation<Result<CLLocation, PhoneLocationFailure>, Never>] = []
    private var onAuthorizationChanged: (() -> Void)?

    private var manager: CLLocationManager {
        if let activeManager { return activeManager }
        let created = CLLocationManager()
        created.delegate = self
        created.desiredAccuracy = kCLLocationAccuracyBest
        activeManager = created
        return created
    }

    enum PhoneLocationFailure: Error {
        case denied
        case unavailable
        case timeout
    }

    func observeChanges(_ handler: @escaping @MainActor () -> Void) {
        onAuthorizationChanged = handler
    }

    func permissionState() -> PhonePermissionState {
        let status = manager.authorizationStatus
        switch status {
        case .notDetermined:
            return .notDetermined
        case .denied, .restricted:
            return .denied
        #if os(iOS)
        case .authorizedWhenInUse, .authorizedAlways:
            return authorizedState()
        #else
        case .authorizedAlways, .authorized:
            return authorizedState()
        #endif
        @unknown default:
            return .denied
        }
    }

    private func authorizedState() -> PhonePermissionState {
        if manager.accuracyAuthorization == .reducedAccuracy {
            return .authorized(
                grant: "when_in_use",
                degradedNote: "当前仅开启模糊位置，可在系统设置中开启「精确位置」。"
            )
        }
        return .authorized(grant: "when_in_use_precise")
    }

    func requestAccess() async -> Bool {
        switch permissionState() {
        case .authorized:
            return true
        case .denied, .unsupported:
            return false
        case .notDetermined:
            return await withCheckedContinuation { continuation in
                authContinuations.append(continuation)
                #if os(iOS)
                manager.requestWhenInUseAuthorization()
                #else
                manager.requestAlwaysAuthorization()
                #endif
            }
        }
    }

    func readCurrentLocation() async -> PhoneJobReply {
        guard case .authorized = permissionState() else {
            return .failure("Location permission is not enabled on this iPhone.", code: "denied")
        }
        if let recent = manager.location,
           recent.horizontalAccuracy >= 0,
           recent.horizontalAccuracy <= 65,
           abs(recent.timestamp.timeIntervalSinceNow) <= 15 {
            return await buildReply(for: recent)
        }

        let timer = Task { @MainActor [weak self] in
            try? await Task.sleep(for: .seconds(15))
            self?.drainLocationWaiters(.failure(.timeout))
        }
        defer { timer.cancel() }
        let fix = await withCheckedContinuation { (continuation: CheckedContinuation<Result<CLLocation, PhoneLocationFailure>, Never>) in
            let shouldStart = self.locationContinuations.isEmpty
            self.locationContinuations.append(continuation)
            if shouldStart { self.manager.requestLocation() }
        }

        switch fix {
        case .success(let location):
            return await buildReply(for: location)
        case .failure(.denied):
            return .failure("Location permission was denied on this iPhone.", code: "denied")
        case .failure(.timeout):
            return .failure("Timed out waiting for a GPS fix on this iPhone.", code: "timeout")
        case .failure(.unavailable):
            return .failure("Current location is temporarily unavailable on this iPhone.")
        }
    }

    private func buildReply(for location: CLLocation) async -> PhoneJobReply {
        guard location.horizontalAccuracy >= 0,
              abs(location.timestamp.timeIntervalSinceNow) <= 60 else {
            return .failure("Current location is temporarily unavailable on this iPhone.")
        }
        let address = await withTaskGroup(of: String?.self) { group in
            group.addTask { await Self.reverseGeocode(location) }
            group.addTask {
                try? await Task.sleep(for: .seconds(3))
                return nil
            }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
        let clampedStamp = min(Date.now, location.timestamp)
        var fields: [String: PhoneJSON] = [
            "latitude": .double(location.coordinate.latitude),
            "longitude": .double(location.coordinate.longitude),
            "accuracy": .double(location.horizontalAccuracy),
            "timestamp": .double((clampedStamp.timeIntervalSince1970 * 1000).rounded()),
        ]
        if let address = address?.nonempty {
            fields["address"] = .string(address)
        }
        return .success(.object(fields))
    }

    nonisolated private static func reverseGeocode(_ location: CLLocation) async -> String? {
        if #available(iOS 26.0, macOS 26.0, macCatalyst 26.0, *) {
            guard let request = MKReverseGeocodingRequest(location: location) else { return nil }
            let items = try? await request.mapItems
            return items?.first?.address?.shortAddress
                ?? items?.first?.address?.fullAddress
                ?? items?.first?.name
        } else {
            let placemarks = try? await CLGeocoder().reverseGeocodeLocation(location)
            guard let place = placemarks?.first else { return nil }
            return [place.name, place.subLocality, place.locality, place.administrativeArea, place.country]
                .compactMap { $0?.trimmed }
                .filter { !$0.isEmpty }
                .reduce(into: [String]()) { acc, part in
                    if !acc.contains(part) { acc.append(part) }
                }
                .joined(separator: ", ")
        }
    }

    private func drainAuthWaiters(_ allowed: Bool) {
        let waiters = authContinuations
        authContinuations.removeAll()
        for waiter in waiters { waiter.resume(returning: allowed) }
    }

    private func drainLocationWaiters(_ outcome: Result<CLLocation, PhoneLocationFailure>) {
        let waiters = locationContinuations
        locationContinuations.removeAll()
        for waiter in waiters { waiter.resume(returning: outcome) }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        Task { @MainActor in
            let state = self.permissionState()
            if state != .notDetermined {
                if case .authorized = state {
                    self.drainAuthWaiters(true)
                } else {
                    self.drainAuthWaiters(false)
                }
            }
            self.onAuthorizationChanged?()
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let freshest = locations.last(where: {
            $0.horizontalAccuracy >= 0 && abs($0.timestamp.timeIntervalSinceNow) <= 60
        }) else { return }
        Task { @MainActor in
            self.drainLocationWaiters(.success(freshest))
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let code = (error as? CLError)?.code
        // CoreLocation emits locationUnknown transiently while triangulating; keep waiting until a real fix or timeout.
        if code == .locationUnknown { return }
        let failure: PhoneLocationFailure = code == .denied ? .denied : .unavailable
        Task { @MainActor in
            self.drainLocationWaiters(.failure(failure))
        }
    }
}
