import Foundation

/// Mirror of `NativeSlotDescriptor` in `lib/native/bridge.ts`.
struct SlotDescriptor: Equatable {
    let id: String
    let group: String
    let order: Int
    let label: String
    let symbol: String?
    let badge: Bool
    /// `nil` means the slot is not a selectable (segmented) option.
    let selected: Bool?
    let hidden: Bool
    let prominent: Bool
    let disabled: Bool
    let isInput: Bool
    let placeholder: String?
    let value: String?

    init?(_ raw: [String: Any]) {
        guard let id = raw["id"] as? String, let group = raw["group"] as? String else { return nil }
        self.id = id
        self.group = group
        order = (raw["order"] as? NSNumber)?.intValue ?? 0
        label = raw["label"] as? String ?? ""
        symbol = raw["symbol"] as? String
        badge = raw["badge"] as? Bool ?? false
        selected = raw["selected"] as? Bool
        hidden = raw["hidden"] as? Bool ?? false
        prominent = raw["prominent"] as? Bool ?? false
        disabled = raw["disabled"] as? Bool ?? false
        isInput = (raw["kind"] as? String) == "input"
        placeholder = raw["placeholder"] as? String
        value = raw["value"] as? String
    }
}
