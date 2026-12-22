import Capacitor
import UIKit

/// JS name "NativeChrome" must match `registerPlugin("NativeChrome")` in lib/native/bridge.ts.
@objc(NativeChromePlugin)
public class NativeChromePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeChromePlugin"
    public let jsName = "NativeChrome"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise)
    ]

    private var overlay: ChromeOverlayView?
    private var pendingSlots: [SlotDescriptor] = []

    override public func load() {
        DispatchQueue.main.async { [weak self] in self?.installOverlay() }
    }

    @objc func update(_ call: CAPPluginCall) {
        let raw = call.getArray("slots", JSObject.self) ?? []
        let slots = raw.compactMap { SlotDescriptor($0) }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.pendingSlots = slots
            self.overlay?.apply(slots)
            call.resolve()
        }
    }

    private func installOverlay() {
        guard overlay == nil, let host = bridge?.viewController?.view else { return }

        let overlay = ChromeOverlayView()
        overlay.translatesAutoresizingMaskIntoConstraints = false
        host.addSubview(overlay)
        NSLayoutConstraint.activate([
            overlay.topAnchor.constraint(equalTo: host.topAnchor),
            overlay.bottomAnchor.constraint(equalTo: host.bottomAnchor),
            overlay.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            overlay.trailingAnchor.constraint(equalTo: host.trailingAnchor),
        ])

        overlay.onAction = { [weak self] id in
            self?.notifyListeners("action", data: ["id": id])
        }
        overlay.onInput = { [weak self] id, value in
            self?.notifyListeners("input", data: ["id": id, "value": value])
        }
        // Retained so a late JS listener still receives the latest insets.
        overlay.onInsets = { [weak self] top, bottom in
            self?.notifyListeners("insets", data: ["top": Double(top), "bottom": Double(bottom)], retainUntilConsumed: true)
        }

        self.overlay = overlay
        if !pendingSlots.isEmpty { overlay.apply(pendingSlots) }
    }
}
