import Foundation

/// Where a group is drawn. The web app never sends geometry; placement is
/// decided here from the group name.
enum Region: CaseIterable {
    case topLeading, topCenter, topTrailing
    /// Full-width row under the header, matching in-page switchers such as Activity / Signals.
    case belowHeader
    case bottomLeading, bottomCenter, bottomTrailing, bottomFill

    var isTop: Bool {
        switch self {
        case .topLeading, .topCenter, .topTrailing, .belowHeader: return true
        default: return false
        }
    }
}

/// How the members of one group are drawn.
enum Style {
    /// Each slot is its own glass button.
    case standalone
    /// All slots share one glass capsule (camera / + / search, search bar, composer).
    case pill
    /// Like `pill`, but the `selected` member is highlighted (segmented control).
    case segment
}

struct GroupPlan {
    let name: String
    let region: Region
    let style: Style
    let members: [SlotDescriptor]
}

enum ChromeLayout {
    /// Exact group names win over the suffix rules below. Edit this table to move a group.
    static let overrides: [String: (region: Region, style: Style)] = [
        "home.tabs": (.belowHeader, .segment),
        "chats.header": (.topTrailing, .standalone),
        "floating.leading": (.bottomLeading, .pill),
        "floating.trailing": (.bottomTrailing, .standalone),
        "search.bar": (.bottomFill, .pill),
        "assistant.composer": (.bottomFill, .pill),
        "camera.controls.leading": (.bottomLeading, .standalone),
        "camera.controls.center": (.bottomCenter, .standalone),
        "camera.controls.trailing": (.bottomTrailing, .standalone),
    ]

    /// Groups visible slots (in the order groups first appear) and places each group.
    static func plans(for slots: [SlotDescriptor]) -> [GroupPlan] {
        var order: [String] = []
        var members: [String: [SlotDescriptor]] = [:]
        for slot in slots where !slot.hidden {
            if members[slot.group] == nil { order.append(slot.group) }
            members[slot.group, default: []].append(slot)
        }
        return order.map { name in
            let sorted = members[name]!.sorted { $0.order < $1.order }
            let placement = overrides[name] ?? inferred(name: name, members: sorted)
            return GroupPlan(name: name, region: placement.region, style: placement.style, members: sorted)
        }
    }

    /// Covers every `*.header.leading`, `*.footer.trailing`, `*.footer`, ... group.
    private static func inferred(name: String, members: [SlotDescriptor]) -> (region: Region, style: Style) {
        let isHeader = name.contains(".header") || name.hasPrefix("header.")
        let isFooter = name.contains(".footer") || name.hasSuffix(".footer")
        // Header and footer buttons stay icon controls even when `selected` is set
        // (for example the chat-history toggle). Segment style is reserved for
        // in-page switchers such as `home.tabs`.
        let style: Style = (isHeader || isFooter)
            ? .standalone
            : (members.contains { $0.selected != nil } ? .segment : .standalone)

        if isHeader {
            if name.hasSuffix("leading") { return (.topLeading, style) }
            if name.hasSuffix("trailing") { return (.topTrailing, style) }
            return (.topCenter, style)
        }
        if isFooter {
            if name.hasSuffix("leading") { return (.bottomLeading, style) }
            if name.hasSuffix("trailing") { return (.bottomTrailing, style) }
            return (.bottomFill, style)
        }
        return (.bottomCenter, style)
    }
}
