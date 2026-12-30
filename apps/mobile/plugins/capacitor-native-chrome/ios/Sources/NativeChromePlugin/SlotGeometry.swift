import UIKit

/// Mirror of `NativeSlotGeometry` in `lib/native/bridge.ts`.
/// Rects are CSS px relative to the web viewport (getBoundingClientRect).
struct SlotGeometry {
    let id: String
    /// False when the web control is hidden, off-screen, clipped, or covered by another layer.
    let visible: Bool
    let frame: CGRect
    /// Rect of the enclosing `NativeSlotGroup`; members share one glass capsule of this size.
    let container: CGRect?
    /// Translucent web layer drawn over the control (e.g. a sheet's dimmed backdrop).
    /// The control stays visible behind it but doesn't take touches.
    let dim: UIColor?
    /// The web layer holding the control is sliding (CSS transition / animation): `frame` is where
    /// it comes to rest, and native replays the slide itself instead of following it frame by frame.
    let motion: SlotMotion?
    /// The web control shows a spinning loader in place of its icon.
    var busy = false

    init(id: String, visible: Bool, frame: CGRect, container: CGRect?, dim: UIColor?, motion: SlotMotion? = nil) {
        self.id = id
        self.visible = visible
        self.frame = frame
        self.container = container
        self.dim = dim
        self.motion = motion
    }

    init?(_ raw: [String: Any]) {
        guard let id = raw["id"] as? String, let frame = SlotGeometry.rect(raw["frame"]) else { return nil }
        self.id = id
        self.visible = raw["visible"] as? Bool ?? true
        self.frame = frame
        self.container = SlotGeometry.rect(raw["container"])
        self.dim = SlotGeometry.color(raw["dim"])
        self.motion = SlotMotion(raw["motion"])
        self.busy = raw["busy"] as? Bool ?? false
    }

    private static func color(_ value: Any?) -> UIColor? {
        guard let raw = value as? [String: Any],
              let r = (raw["r"] as? NSNumber)?.doubleValue,
              let g = (raw["g"] as? NSNumber)?.doubleValue,
              let b = (raw["b"] as? NSNumber)?.doubleValue,
              let a = (raw["a"] as? NSNumber)?.doubleValue
        else { return nil }
        return UIColor(red: r / 255, green: g / 255, blue: b / 255, alpha: a)
    }

    private static func rect(_ value: Any?) -> CGRect? {
        guard let raw = value as? [String: Any],
              let x = (raw["x"] as? NSNumber)?.doubleValue,
              let y = (raw["y"] as? NSNumber)?.doubleValue,
              let width = (raw["width"] as? NSNumber)?.doubleValue,
              let height = (raw["height"] as? NSNumber)?.doubleValue
        else { return nil }
        return CGRect(x: x, y: y, width: width, height: height)
    }
}

/// A slide of the web layer holding a control: from `offset` (relative to the rest frame) to rest,
/// over `duration` on a cubic-bezier `curve`, `elapsed` seconds in (or starting after `delay`).
struct SlotMotion {
    let id: Int
    var offset: CGPoint
    let elapsed: TimeInterval
    let delay: TimeInterval
    let duration: TimeInterval
    let curve: [Float]

    init?(_ value: Any?) {
        guard let raw = value as? [String: Any],
              let id = (raw["id"] as? NSNumber)?.intValue,
              let dx = (raw["dx"] as? NSNumber)?.doubleValue,
              let dy = (raw["dy"] as? NSNumber)?.doubleValue,
              let duration = (raw["duration"] as? NSNumber)?.doubleValue, duration > 0,
              let curve = (raw["curve"] as? [NSNumber])?.map(\.floatValue), curve.count == 4
        else { return nil }
        self.id = id
        offset = CGPoint(x: dx, y: dy)
        elapsed = (raw["elapsed"] as? NSNumber)?.doubleValue ?? 0
        delay = (raw["delay"] as? NSNumber)?.doubleValue ?? 0
        self.duration = duration
        self.curve = curve
    }

    var timingFunction: CAMediaTimingFunction {
        CAMediaTimingFunction(controlPoints: curve[0], curve[1], curve[2], curve[3])
    }
}
