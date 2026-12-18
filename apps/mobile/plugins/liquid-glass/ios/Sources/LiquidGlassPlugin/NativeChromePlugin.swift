import Foundation
import Capacitor
import UIKit

struct ChromeSlot: Equatable {
    var id: String
    var group: String
    var order: Int
    var label: String
    var symbol: String?
    var badge: Bool
    var selected: Bool
    var hidden: Bool
    var prominent: Bool
    var disabled: Bool
    var kind: String
    var placeholder: String?
    var value: String?
}

/// Native liquid-glass chrome. Ships in default web state: `supportedGroups`
/// is empty so HTML controls stay visible. Opt in later with group names
/// (or `"*"` for every slot) when Liquid Glass should take over those groups.
@objc(NativeChromePlugin)
public class NativeChromePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeChromePlugin"
    public let jsName = "NativeChrome"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getCapabilities", returnType: CAPPluginReturnPromise),
    ]

    /// Stored as UIView so this plugin type can compile below iOS 26; cast
    /// only inside `#available(iOS 26.0, *)` where NativeChromeOverlay exists.
    private var overlay: UIView?
    private var latestSlots: [ChromeSlot] = []
    private var lastTop: Double = -1
    private var lastBottom: Double = -1

    /// Empty = default web UI. List group names to swap those only; `"*"`
    /// tells the web app to hide and publish every slot.
    private var supportedGroups: [String] {
        []
    }

    public override func load() {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.attachOverlayIfNeeded()
            self.publishCapabilities()
            self.publishInsets(top: 0, bottom: 0)
        }
    }

    @objc func getCapabilities(_ call: CAPPluginCall) {
        call.resolve(["supportedGroups": supportedGroups])
    }

    @objc func update(_ call: CAPPluginCall) {
        let slots = Self.parseSlots(call.getArray("slots") ?? [])
        DispatchQueue.main.async { [weak self] in
            guard let self else {
                call.resolve()
                return
            }
            self.latestSlots = slots
            if #available(iOS 26.0, *), !self.supportedGroups.isEmpty {
                self.attachOverlayIfNeeded()
                (self.overlay as? NativeChromeOverlay)?.apply(slots)
            }
            call.resolve()
        }
    }

    private func attachOverlayIfNeeded() {
        guard #available(iOS 26.0, *) else { return }
        guard !supportedGroups.isEmpty else { return }
        guard overlay == nil else { return }
        guard let host = bridge?.viewController?.view else { return }

        let view = NativeChromeOverlay()
        view.translatesAutoresizingMaskIntoConstraints = false
        view.onAction = { [weak self] id in
            self?.notifyListeners("action", data: ["id": id])
        }
        view.onInput = { [weak self] id, value in
            self?.notifyListeners("input", data: ["id": id, "value": value])
        }
        view.onInsets = { [weak self] top, bottom in
            self?.publishInsets(top: top, bottom: bottom)
        }
        host.addSubview(view)
        NSLayoutConstraint.activate([
            view.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: host.trailingAnchor),
            view.topAnchor.constraint(equalTo: host.topAnchor),
            view.bottomAnchor.constraint(equalTo: host.bottomAnchor),
        ])
        overlay = view
        view.apply(latestSlots)
    }

    private func publishCapabilities() {
        notifyListeners("capabilities", data: ["supportedGroups": supportedGroups])
    }

    private func publishInsets(top: Double, bottom: Double) {
        if top == lastTop && bottom == lastBottom { return }
        lastTop = top
        lastBottom = bottom
        notifyListeners("insets", data: ["top": top, "bottom": bottom])
    }

    private static func parseSlots(_ values: [JSValue]) -> [ChromeSlot] {
        values.compactMap { value in
            guard let obj = value as? JSObject,
                  let id = obj["id"] as? String,
                  let group = obj["group"] as? String,
                  let label = obj["label"] as? String
            else { return nil }
            return ChromeSlot(
                id: id,
                group: group,
                order: intValue(obj["order"]),
                label: label,
                symbol: obj["symbol"] as? String,
                badge: boolValue(obj["badge"]),
                selected: boolValue(obj["selected"]),
                hidden: boolValue(obj["hidden"]),
                prominent: boolValue(obj["prominent"]),
                disabled: boolValue(obj["disabled"]),
                kind: (obj["kind"] as? String) ?? "button",
                placeholder: obj["placeholder"] as? String,
                value: obj["value"] as? String
            )
        }
    }

    private static func boolValue(_ value: JSValue?) -> Bool {
        if let flag = value as? Bool { return flag }
        if let number = value as? NSNumber { return number.boolValue }
        return false
    }

    private static func intValue(_ value: JSValue?) -> Int {
        if let number = value as? NSNumber { return number.intValue }
        if let int = value as? Int { return int }
        return 0
    }
}
