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

@MainActor
final class TimelinePosition {
    var requestedBefore: String?
    var movedByHand = false
    var reloading = false
    var loadingTask: Task<Void, Never>?
    private var anchors: [String: CGRect] = [:]
    private var appearanceCounts: [String: Int] = [:]
    private(set) var appearedIDs: Set<String> = []
    private var held: (raw: String, y: CGFloat, alignment: UnitPoint)?
    private var tailTick: Task<Void, Never>?
    var jumping: UUID?

    func cancelFollowing() {
        tailTick?.cancel()
        tailTick = nil
        jumping = nil
    }

    func pinTail(_ id: String, proxy: ScrollViewProxy, ifFollowing allowed: @escaping @MainActor () -> Bool) {
        #if os(iOS)
        guard held == nil, tailTick == nil, jumping == nil else { return }
        tailTick = Task { @MainActor [weak self] in
            guard let self else { return }
            await nextFrame()
            guard !Task.isCancelled else { return }
            tailTick = nil
            guard held == nil, jumping == nil, allowed(), scroll?.isTracking != true,
                  scroll?.isDragging != true, scroll?.isDecelerating != true else { return }
            // SwiftUI safe-area bars and the keyboard may occlude part of UIKit's visible bounds.
            var update = Transaction(animation: nil)
            update.disablesAnimations = true
            withTransaction(update) { proxy.scrollTo(id, anchor: .bottom) }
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
        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard window != nil else { return }
            var container = superview
            while let view = container {
                if let scroll = view as? UIScrollView { position?.scroll = scroll; return }
                container = view.superview
            }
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
    }
}
#endif
