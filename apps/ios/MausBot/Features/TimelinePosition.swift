import SwiftUI

struct ScrollBand: Equatable {
    let nearTop: Bool
    let bottom: Bool
    let away: Bool

    // The keyboard and safe areas may resize several times within one rotation frame.
    // The last row already tells us when to follow it during layout.
    static func needsOffsets(following: Bool, phase: ScrollPhase) -> Bool {
        !following || phase == .interacting || phase == .decelerating
    }

    init(_ geometry: ScrollGeometry, canPage: Bool) {
        let top = geometry.contentOffset.y + geometry.contentInsets.top
        let gap = geometry.contentSize.height + geometry.contentInsets.bottom - geometry.containerSize.height - geometry.contentOffset.y
        nearTop = canPage && top <= 110
        let scrollable = geometry.contentSize.height + geometry.contentInsets.top + geometry.contentInsets.bottom > geometry.containerSize.height + 8
        bottom = !scrollable || gap <= 8
        away = scrollable && gap > 88
    }
}

struct TimelineScrollBounds: Equatable {
    let lower: CGFloat
    let upper: CGFloat

    init(contentHeight: CGFloat, viewportHeight: CGFloat, topInset: CGFloat, bottomInset: CGFloat) {
        lower = -topInset
        upper = max(lower, contentHeight + bottomInset - viewportHeight)
    }

    func clamped(_ offsetY: CGFloat) -> CGFloat {
        min(upper, max(lower, offsetY))
    }

    func isOutOfBounds(_ offsetY: CGFloat, tolerance: CGFloat = 1) -> Bool {
        offsetY < lower - tolerance || offsetY > upper + tolerance
    }

    func isAtBottom(_ offsetY: CGFloat, tolerance: CGFloat = 2) -> Bool {
        abs(offsetY - upper) <= tolerance
    }
}

enum TailVisibility {
    static func isVisible(tailMaxY end: CGFloat, topEdge: CGFloat, bottomEdge: CGFloat) -> Bool {
        bottomEdge > topEdge && end > topEdge && end <= bottomEdge + 8
    }
}

@MainActor
final class TimelinePosition {
    var requestedBefore: String?
    var movedByHand = false
    var reloading = false
    var loadingTask: Task<Void, Never>?
    private var anchors: [String: CGRect] = [:]
    private var appearanceCounts: [String: Int] = [:]
    private(set) var appearedIDs: Set<String> = []
    private var visibleItemCounts: [String: Int] = [:]
    var hasVisibleItem: Bool { !visibleItemCounts.isEmpty }
    private var held: (raw: String, y: CGFloat, alignment: UnitPoint)?
    private var tailTick: Task<Void, Never>?
    private var tailTicket: UUID?
    var jumping: UUID?

    func cancelFollowing() {
        tailTick?.cancel()
        tailTick = nil
        tailTicket = nil
        jumping = nil
    }

    func itemAppeared(_ id: String) {
        visibleItemCounts[id, default: 0] += 1
    }

    func itemDisappeared(_ id: String) {
        guard let count = visibleItemCounts[id] else { return }
        if count > 1 { visibleItemCounts[id] = count - 1 }
        else { visibleItemCounts[id] = nil }
    }

    #if os(iOS)
    private func scheduleSettle(force: Bool, _ work: @escaping @MainActor (UUID) async -> Void) {
        guard held == nil, jumping == nil else { return }
        if force {
            tailTick?.cancel()
            tailTick = nil
            tailTicket = nil
        } else if tailTick != nil {
            return
        }
        let ticket = UUID()
        tailTicket = ticket
        tailTick = Task { @MainActor [weak self] in
            guard let self else { return }
            defer {
                if self.tailTicket == ticket {
                    self.tailTick = nil
                    self.tailTicket = nil
                }
            }
            await work(ticket)
        }
    }

    private func liveScrollView() -> UIScrollView? {
        guard let view = scroll, view.window != nil else { return nil }
        return view
    }

    private func bounds(of view: UIScrollView) -> TimelineScrollBounds? {
        guard view.bounds.height > 0, view.contentSize.height > 0 else { return nil }
        return TimelineScrollBounds(
            contentHeight: view.contentSize.height,
            viewportHeight: view.bounds.height,
            topInset: view.adjustedContentInset.top,
            bottomInset: view.adjustedContentInset.bottom
        )
    }

    private func nudgeViewport(_ view: UIScrollView, to targetY: CGFloat, via nudgeY: CGFloat, ticket: UUID, allowed: @MainActor () -> Bool) async {
        // Cross a CoreAnimation frame boundary so SwiftUI does not coalesce the 1pt offset delta away before LazyVStack materializes cells.
        UIView.performWithoutAnimation {
            view.setContentOffset(CGPoint(x: view.contentOffset.x, y: nudgeY), animated: false)
            view.layoutIfNeeded()
        }
        await nextFrame()
        guard !Task.isCancelled, tailTicket == ticket, held == nil, jumping == nil, allowed(),
              view.window != nil, !view.isTracking, !view.isDragging, !view.isDecelerating else { return }
        UIView.performWithoutAnimation {
            view.setContentOffset(CGPoint(x: view.contentOffset.x, y: targetY), animated: false)
            view.layoutIfNeeded()
        }
    }
    #endif

    func pinTail(
        _ id: String,
        proxy: ScrollViewProxy,
        force: Bool = false,
        ifFollowing allowed: @escaping @MainActor () -> Bool,
        tailVisible: @escaping @MainActor () -> Bool = { false },
        hasVisibleItems: @escaping @MainActor () -> Bool = { true }
    ) {
        #if os(iOS)
        scheduleSettle(force: force) { ticket in
            var settled = 0
            for _ in 0..<8 {
                await self.nextFrame()
                guard !Task.isCancelled, self.tailTicket == ticket else { return }
                guard self.held == nil, self.jumping == nil, allowed(), self.scroll?.isTracking != true,
                      self.scroll?.isDragging != true, self.scroll?.isDecelerating != true else { return }
                let view = self.liveScrollView()
                let bounds = view.flatMap(self.bounds(of:))
                let offsetY = view?.contentOffset.y ?? 0
                let atBottom = bounds?.isAtBottom(offsetY) ?? tailVisible()
                let outOfBounds = bounds?.isOutOfBounds(offsetY) ?? false
                let blank = !hasVisibleItems()
                let needsFix = !tailVisible() || !atBottom || outOfBounds || blank

                if needsFix {
                    settled = 0
                    if let view, let bounds {
                        let targetY = bounds.upper
                        if abs(view.contentOffset.y - targetY) > 1 {
                            UIView.performWithoutAnimation {
                                view.setContentOffset(CGPoint(x: view.contentOffset.x, y: targetY), animated: false)
                                view.layoutIfNeeded()
                            }
                        } else if blank {
                            let nudgeY = targetY > bounds.lower ? targetY - 1 : targetY + 1
                            await self.nudgeViewport(view, to: targetY, via: nudgeY, ticket: ticket, allowed: allowed)
                            guard !Task.isCancelled, self.tailTicket == ticket, allowed() else { return }
                        }
                    }
                    // SwiftUI safe-area bars and the keyboard may occlude part of UIKit's visible bounds.
                    var update = Transaction(animation: nil)
                    update.disablesAnimations = true
                    withTransaction(update) { proxy.scrollTo(id, anchor: .bottom) }
                } else {
                    settled += 1
                    if settled >= 2 { return }
                }
            }
        }
        #endif
    }

    func recoverViewport(
        force: Bool = false,
        ifIdle allowed: @escaping @MainActor () -> Bool,
        hasVisibleItems: @escaping @MainActor () -> Bool
    ) {
        #if os(iOS)
        scheduleSettle(force: force) { ticket in
            for _ in 0..<4 {
                await self.nextFrame()
                guard !Task.isCancelled, self.tailTicket == ticket else { return }
                guard self.held == nil, self.jumping == nil, allowed(), self.scroll?.isTracking != true,
                      self.scroll?.isDragging != true, self.scroll?.isDecelerating != true else { return }
                guard let view = self.liveScrollView(), let bounds = self.bounds(of: view) else { continue }
                let currentY = view.contentOffset.y
                if bounds.isOutOfBounds(currentY) {
                    let clampedY = bounds.clamped(currentY)
                    UIView.performWithoutAnimation {
                        view.setContentOffset(CGPoint(x: view.contentOffset.x, y: clampedY), animated: false)
                        view.layoutIfNeeded()
                    }
                } else if !hasVisibleItems() {
                    let nudgeY = currentY < bounds.upper ? currentY + 1 : currentY - 1
                    await self.nudgeViewport(view, to: currentY, via: nudgeY, ticket: ticket, allowed: allowed)
                } else {
                    return
                }
            }
        }
        #endif
    }

    func anchorIDs(_ rows: [TimelineRow], hasMore: Bool) -> Set<String> {
        // Only the leading rows can intersect the top edge within the 110 pt
        // paging threshold. Keep measuring the original anchor after insertion.
        var ids = hasMore ? Set(rows.prefix(12).map(\.anchor)) : []
        if let held { ids.insert(held.raw) }
        return ids
    }

    func record(_ id: String, frame: CGRect?) { anchors[id] = frame }

    func appear(_ id: String) {
        appearanceCounts[id, default: 0] += 1
        appearedIDs.insert(id)
    }

    func forget(_ id: String) {
        if let count = appearanceCounts[id], count > 1 {
            appearanceCounts[id] = count - 1
            return
        }
        appearanceCounts[id] = nil
        anchors[id] = nil
        appearedIDs.remove(id)
    }

    func waitForRest(_ idle: () -> Bool) async {
        #if os(iOS)
        // SwiftUI's scroll phase can still be interacting when the pan
        // recognizer has ended and before UIKit begins the edge bounce.
        repeat {
            await nextFrame()
            guard !Task.isCancelled else { return }
            if let view = scroll, view.window != nil,
               view.isTracking || view.isDragging || view.isDecelerating || view.isScrollAnimating { continue }
            if idle() { return }
        } while !Task.isCancelled
        #endif
    }

    func hold(top: CGFloat, bottom: CGFloat, first: String) {
        let visible = anchors.filter { $0.value.maxY > top && $0.value.minY < bottom }
        let row = visible.min { $0.value.minY < $1.value.minY }
            ?? anchors[first].map { (key: first, value: $0) }
        var alignment = UnitPoint.top
        #if os(iOS)
        if let view = scroll, let frame = row?.value, let head = anchors[first] {
            // Align the same point in the row and viewport on the very first frame.
            // Waiting until after scrollTo(.top) to correct a partial row causes a visible snap.
            let insets = view.adjustedContentInset
            let viewport = view.bounds.height - insets.top - insets.bottom
            let distance = viewport - frame.height
            let edge = head.minY + view.contentOffset.y + insets.top
            if abs(distance) > 1 {
                let fraction = (frame.minY - edge) / distance
                if abs(fraction) <= 1 { alignment.y = fraction }
            }
        }
        #endif
        held = (row?.key ?? first, row?.value.minY ?? top, alignment)
        movedByHand = false
    }

    func release() { held = nil }

    // Position the row in the transaction that sees the new page. A proxy
    // used before SwiftUI reconciles the ForEach still resolves the old index.
    func positionAfterPrepend(_ rows: [TimelineRow], proxy: ScrollViewProxy) {
        guard let point = held, let row = rows.first(where: { $0.contains(point.raw) }) else { return }
        var update = Transaction(animation: nil)
        update.disablesAnimations = true
        withTransaction(update) { proxy.scrollTo(row.id, anchor: point.alignment) }
    }

    func restore(_ rows: [TimelineRow], proxy: ScrollViewProxy) async {
        guard let point = held, let row = rows.first(where: { $0.contains(point.raw) }) else { held = nil; return }
        defer { if held?.raw == point.raw { held = nil } }
        #if os(iOS)
        await nextFrame()
        guard !Task.isCancelled, held?.raw == point.raw else { return }
        positionAfterPrepend(rows, proxy: proxy)
        var settled = false
        for step in 0..<10 {
            await nextFrame()
            guard !Task.isCancelled, held?.raw == point.raw, let view = scroll, !view.isTracking else { break }
            guard let rect = anchors[row.anchor] else {
                if step == 2 { positionAfterPrepend(rows, proxy: proxy) }
                continue
            }
            let delta = rect.minY - point.y
            if abs(delta) <= 1 {
                if settled { break }
                settled = true
                continue
            }
            settled = false
            let lower = -view.adjustedContentInset.top
            let upper = max(lower, view.contentSize.height + view.adjustedContentInset.bottom - view.bounds.height)
            let y = min(upper, max(lower, view.contentOffset.y + delta))
            if abs(y - view.contentOffset.y) > 0.5 {
                UIView.performWithoutAnimation { view.setContentOffset(CGPoint(x: view.contentOffset.x, y: y), animated: false) }
            }
        }
        #else
        positionAfterPrepend(rows, proxy: proxy)
        #endif
    }

    #if os(iOS)
    weak var scroll: UIScrollView?

    private final class Frame: NSObject {
        var continuation: CheckedContinuation<Void, Never>?
        @objc func tick(_ link: CADisplayLink) {
            link.invalidate()
            continuation?.resume()
            continuation = nil
        }
    }

    func nextFrame() async {
        await withCheckedContinuation { continuation in
            let receiver = Frame()
            receiver.continuation = continuation
            let link = CADisplayLink(target: receiver, selector: #selector(Frame.tick))
            link.add(to: .main, forMode: .common)
        }
    }
    #endif
}

#if os(iOS)
struct TimelineProbe: UIViewRepresentable {
    let position: TimelinePosition

    final class Marker: UIView {
        weak var position: TimelinePosition?

        func attach() {
            guard window != nil else { return }
            var container = superview
            while let view = container {
                if let scroll = view as? UIScrollView { position?.scroll = scroll; return }
                container = view.superview
            }
        }

        override func didMoveToSuperview() {
            super.didMoveToSuperview()
            attach()
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            attach()
        }
    }

    func makeUIView(context: Context) -> Marker {
        let view = Marker()
        view.position = position
        view.isUserInteractionEnabled = false
        return view
    }

    func updateUIView(_ view: Marker, context: Context) {
        view.position = position
        view.attach()
    }
}
#endif
