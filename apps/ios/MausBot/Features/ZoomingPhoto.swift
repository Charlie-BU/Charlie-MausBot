#if os(iOS)
import SwiftUI

struct ZoomingPhoto: UIViewRepresentable {
    let image: CGImage
    let active: Bool
    @Binding var zoomed: Bool
    let close: () -> Void
    let menu: (UnitPoint) -> Void

    final class Viewport: UIScrollView, UIScrollViewDelegate {
        let photo = UIImageView()
        var value: ZoomingPhoto
        private var laidOut = CGSize.zero

        init(_ value: ZoomingPhoto) {
            self.value = value
            super.init(frame: .zero)
            delegate = self
            backgroundColor = .clear
            contentInsetAdjustmentBehavior = .never
            minimumZoomScale = 1
            maximumZoomScale = 5
            showsHorizontalScrollIndicator = false
            showsVerticalScrollIndicator = false
            bouncesZoom = true
            decelerationRate = .fast
            photo.contentMode = .scaleAspectFit
            photo.image = UIImage(cgImage: value.image)
            addSubview(photo)
            let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
            let double = UITapGestureRecognizer(target: self, action: #selector(doubleTapped(_:)))
            double.numberOfTapsRequired = 2
            tap.require(toFail: double)
            addGestureRecognizer(double)
            addGestureRecognizer(tap)
            let press = UILongPressGestureRecognizer(target: self, action: #selector(longPressed(_:)))
            press.minimumPressDuration = 0.42
            addGestureRecognizer(press)
            isAccessibilityElement = true
            accessibilityTraits = .image
        }

        required init?(coder: NSCoder) { nil }

        override func layoutSubviews() {
            super.layoutSubviews()
            guard bounds.width > 0, bounds.height > 0, bounds.size != laidOut else { return }
            laidOut = bounds.size
            let source = value.image
            let ratio = min(bounds.width / CGFloat(source.width), bounds.height / CGFloat(source.height))
            zoomScale = 1
            photo.frame = CGRect(x: 0, y: 0, width: CGFloat(source.width) * ratio, height: CGFloat(source.height) * ratio)
            contentSize = photo.frame.size
            recenter()
        }

        func update(_ next: ZoomingPhoto) {
            let old = value
            value = next
            if next.image !== old.image {
                photo.image = UIImage(cgImage: next.image)
                if zoomScale <= 1.01 { laidOut = .zero; setNeedsLayout() }
            }
            if !next.active && zoomScale != 1 { setZoomScale(1, animated: false) }
        }

        private func recenter() {
            let x = max(0, (bounds.width - contentSize.width) / 2)
            let y = max(0, (bounds.height - contentSize.height) / 2)
            contentInset = UIEdgeInsets(top: y, left: x, bottom: y, right: x)
        }

        func viewForZooming(in scrollView: UIScrollView) -> UIView? { photo }

        func scrollViewDidZoom(_ scrollView: UIScrollView) {
            recenter()
            let active = zoomScale > 1.01
            if value.active, active != value.zoomed {
                DispatchQueue.main.async { [weak self] in
                    guard let self, value.active else { return }
                    value.zoomed = zoomScale > 1.01
                }
            }
        }

        @objc private func tapped() { value.close() }

        @objc private func doubleTapped(_ recognizer: UITapGestureRecognizer) {
            let animate = !UIAccessibility.isReduceMotionEnabled
            if zoomScale > 1.01 {
                setZoomScale(1, animated: animate)
            } else {
                let point = recognizer.location(in: photo)
                let scale: CGFloat = min(4.5, max(2.5, bounds.height / max(1, photo.bounds.height)))
                let width = bounds.width / scale, height = bounds.height / scale
                zoom(to: CGRect(x: point.x - width / 2, y: point.y - height / 2, width: width, height: height), animated: animate)
            }
        }

        @objc private func longPressed(_ recognizer: UILongPressGestureRecognizer) {
            guard recognizer.state == .began, value.active, bounds.width > 0, bounds.height > 0 else { return }
            let location = recognizer.location(in: self)
            guard photo.frame.contains(location) else { return }
            let x = (location.x - bounds.minX) / bounds.width
            let y = (location.y - bounds.minY) / bounds.height
            value.menu(UnitPoint(x: min(1, max(0, x)), y: min(1, max(0, y))))
        }
    }

    func makeUIView(context: Context) -> Viewport { Viewport(self) }
    func updateUIView(_ view: Viewport, context: Context) { view.update(self) }
}
#endif
