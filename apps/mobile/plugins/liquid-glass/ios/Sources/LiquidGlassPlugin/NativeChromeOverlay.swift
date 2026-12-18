import UIKit

/// Where a slot group is drawn. Placement follows the group name, not the
/// web control's coordinates. Unknown names use `.fallback` so a control
/// the web has already hidden still appears.
@available(iOS 26.0, *)
private enum ChromeRegion: CaseIterable {
    case headerLeading
    case headerTrailing
    case tabs
    case floatingLeading
    case floatingTrailing
    case footerLeading
    case footerTrailing
    case footer
    case search
    case composer
    case cameraLeading
    case cameraCenter
    case cameraTrailing
    case fallback
}

@available(iOS 26.0, *)
private final class GlassBar: UIView {
    let effectView = UIVisualEffectView()
    let stack = UIStackView()

    override init(frame: CGRect) {
        super.init(frame: frame)
        let effect = UIGlassEffect(style: .regular)
        effect.isInteractive = true
        effectView.effect = effect
        effectView.cornerConfiguration = .capsule()
        effectView.translatesAutoresizingMaskIntoConstraints = false
        addSubview(effectView)

        stack.axis = .horizontal
        stack.alignment = .center
        stack.spacing = 0
        stack.translatesAutoresizingMaskIntoConstraints = false
        effectView.contentView.addSubview(stack)

        NSLayoutConstraint.activate([
            effectView.topAnchor.constraint(equalTo: topAnchor),
            effectView.bottomAnchor.constraint(equalTo: bottomAnchor),
            effectView.leadingAnchor.constraint(equalTo: leadingAnchor),
            effectView.trailingAnchor.constraint(equalTo: trailingAnchor),
            stack.topAnchor.constraint(equalTo: effectView.contentView.topAnchor),
            stack.bottomAnchor.constraint(equalTo: effectView.contentView.bottomAnchor),
            stack.leadingAnchor.constraint(equalTo: effectView.contentView.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: effectView.contentView.trailingAnchor),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    var isEmpty: Bool { stack.arrangedSubviews.isEmpty }

    func setProminent(_ prominent: Bool) {
        let effect = UIGlassEffect(style: .regular)
        effect.isInteractive = true
        effect.tintColor = prominent ? .systemBlue : nil
        effectView.effect = effect
    }

    func preferredSize() -> CGSize {
        guard !isEmpty else { return .zero }
        var width: CGFloat = 0
        var height: CGFloat = 44
        for view in stack.arrangedSubviews {
            let size = view.systemLayoutSizeFitting(UIView.layoutFittingCompressedSize)
            width += max(size.width, 44)
            height = max(height, size.height)
        }
        return CGSize(width: width, height: height)
    }
}

/// Liquid Glass chrome for every slot the web publishes. Touches that miss
/// the glass pass through to the web view.
@available(iOS 26.0, *)
final class NativeChromeOverlay: UIView {
    var onAction: ((String) -> Void)?
    var onInput: ((String, String) -> Void)?
    var onInsets: ((Double, Double) -> Void)?

    private var bars: [ChromeRegion: GlassBar] = [:]
    private var buttons: [String: UIButton] = [:]
    private var fields: [String: UITextField] = [:]
    private var badges: [String: UIView] = [:]
    private var loggedGroups = Set<String>()
    private var applied: [ChromeSlot] = []
    private var keyboardOverlap: CGFloat = 0

    private let lightHaptic = UIImpactFeedbackGenerator(style: .light)
    private let mediumHaptic = UIImpactFeedbackGenerator(style: .medium)

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = true
        backgroundColor = .clear
        for region in ChromeRegion.allCases {
            let bar = GlassBar()
            bar.isHidden = true
            addSubview(bar)
            bars[region] = bar
        }
        lightHaptic.prepare()
        mediumHaptic.prepare()
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(keyboardWillChange(_:)),
            name: UIResponder.keyboardWillChangeFrameNotification,
            object: nil
        )
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    func apply(_ slots: [ChromeSlot]) {
        if slots == applied { return }
        applied = slots

        let live = Set(slots.map(\.id))
        for id in buttons.keys where !live.contains(id) {
            buttons[id]?.removeFromSuperview()
            buttons[id] = nil
            badges[id]?.removeFromSuperview()
            badges[id] = nil
        }
        for id in fields.keys where !live.contains(id) {
            fields[id]?.removeFromSuperview()
            fields[id] = nil
        }

        var visible = slots.filter { !$0.hidden }.sorted { lhs, rhs in
            if lhs.order == rhs.order { return lhs.id < rhs.id }
            return lhs.order < rhs.order
        }
        let modalOpen = visible.contains { $0.group.hasPrefix("modal.") }
        let cameraOpen = visible.contains { $0.group.hasPrefix("camera.controls") }
        let searchOpen = visible.contains { $0.group == "search.bar" }
        let composerOpen = visible.contains { $0.group == "assistant.composer" }
        if modalOpen {
            visible = visible.filter { $0.group.hasPrefix("modal.") }
        } else if cameraOpen {
            visible = visible.filter { $0.group.hasPrefix("camera.") }
        } else if searchOpen || composerOpen {
            visible = visible.filter { !$0.group.hasPrefix("floating.") }
        }

        var grouped: [ChromeRegion: [ChromeSlot]] = [:]
        for slot in visible {
            let region = region(for: slot.group)
            if region == .fallback && loggedGroups.insert(slot.group).inserted {
                NSLog("[NativeChrome] rendering fallback for unknown group %@", slot.group)
            }
            grouped[region, default: []].append(slot)
        }

        for region in ChromeRegion.allCases {
            guard let bar = bars[region] else { continue }
            let items = grouped[region] ?? []
            let circle = region == .floatingTrailing && items.count == 1
            let shutter = region == .cameraCenter
            var views: [UIView] = []
            views.reserveCapacity(items.count)
            for slot in items {
                if slot.kind == "input" {
                    let field = textField(for: slot)
                    configure(field, slot: slot)
                    views.append(field)
                } else {
                    let button = button(for: slot, circle: circle, shutter: shutter)
                    configure(button, slot: slot, circle: circle, shutter: shutter)
                    views.append(button)
                }
            }
            sync(bar.stack, to: views)
            bar.isHidden = items.isEmpty
            let prominent = region == .floatingTrailing && items.count == 1 && items[0].prominent
            bar.setProminent(prominent)
        }

        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let safe = safeAreaInsets
        var top = safe.top + 8

        let headerLeading = place(bars[.headerLeading], x: 16, y: top, alignTrailing: false)
        let headerTrailing = place(bars[.headerTrailing], x: bounds.width - 16, y: top, alignTrailing: true)
        if headerLeading || headerTrailing {
            top = max(frameMaxY(.headerLeading), frameMaxY(.headerTrailing)) + 8
        }

        if place(bars[.tabs], x: 16, y: top, alignTrailing: false) {
            top = frameMaxY(.tabs) + 8
        }
        if place(bars[.fallback], x: bounds.midX, y: top, alignTrailing: false, center: true) {
            top = frameMaxY(.fallback) + 8
        }

        var bottom = bounds.height - safe.bottom - 8 - keyboardOverlap
        bottom = placeBottom(.composer, bottom: bottom, fullWidth: true)
        bottom = placeBottom(.search, bottom: bottom, fullWidth: true)

        if !(bars[.cameraCenter]?.isHidden ?? true) || !(bars[.cameraLeading]?.isHidden ?? true) || !(bars[.cameraTrailing]?.isHidden ?? true) {
            let rowHeight = max(frameHeight(.cameraLeading), frameHeight(.cameraCenter), frameHeight(.cameraTrailing), 72)
            let y = bottom - rowHeight
            place(bars[.cameraLeading], x: 16, y: y, alignTrailing: false)
            place(bars[.cameraTrailing], x: bounds.width - 16, y: y, alignTrailing: true)
            if let center = bars[.cameraCenter], !center.isHidden {
                let size = center.preferredSize()
                center.frame = CGRect(x: (bounds.width - size.width) / 2, y: y + (rowHeight - size.height) / 2, width: size.width, height: size.height)
            }
            bottom = y - 8
        } else {
            let footerY = bottom
            let showedFooter = placePair(.footerLeading, .footerTrailing, y: footerY - frameHeight(.footerLeading, .footerTrailing))
            let showedFull = place(bars[.footer], x: 16, y: footerY - frameHeight(.footer), alignTrailing: false)
            if showedFooter || showedFull {
                bottom = min(showedFooter ? frameMinY(.footerLeading, .footerTrailing) : bottom, showedFull ? frameMinY(.footer) : bottom) - 8
            }
            let floatHeight = frameHeight(.floatingLeading, .floatingTrailing)
            let floatY = bottom - floatHeight
            let showedFloat = placePair(.floatingLeading, .floatingTrailing, y: floatY)
            if showedFloat {
                bottom = floatY - 8
            }
        }

        reportInsets(topChrome: top)
        _ = bottom
    }

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        setNeedsLayout()
    }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let hit = super.hitTest(point, with: event)
        return hit === self ? nil : hit
    }

    @objc private func keyboardWillChange(_ note: Notification) {
        guard let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
        let converted = convert(frame, from: nil)
        let overlap = max(0, bounds.maxY - converted.minY)
        keyboardOverlap = overlap > 80 ? overlap : 0
        setNeedsLayout()
    }

    @objc private func tapped(_ sender: UIButton) {
        guard sender.isEnabled, let id = sender.accessibilityIdentifier else { return }
        if id == "camera.shutter" {
            mediumHaptic.impactOccurred()
            mediumHaptic.prepare()
        } else {
            lightHaptic.impactOccurred()
            lightHaptic.prepare()
        }
        onAction?(id)
    }

    @objc private func editingChanged(_ sender: UITextField) {
        guard let id = sender.accessibilityIdentifier else { return }
        onInput?(id, sender.text ?? "")
    }

    private func region(for group: String) -> ChromeRegion {
        switch group {
        case "floating.leading": return .floatingLeading
        case "floating.trailing": return .floatingTrailing
        case "home.tabs": return .tabs
        case "search.bar": return .search
        case "assistant.composer": return .composer
        case "camera.controls.leading": return .cameraLeading
        case "camera.controls.center": return .cameraCenter
        case "camera.controls.trailing": return .cameraTrailing
        case "header.leading": return .headerLeading
        case "header.trailing", "chats.header": return .headerTrailing
        default:
            if group.hasSuffix(".header.leading") { return .headerLeading }
            if group.hasSuffix(".header.trailing") { return .headerTrailing }
            if group.hasSuffix(".footer.leading") { return .footerLeading }
            if group.hasSuffix(".footer.trailing") { return .footerTrailing }
            if group.hasSuffix(".footer") { return .footer }
            if group.hasSuffix(".tabs") { return .tabs }
            return .fallback
        }
    }

    @discardableResult
    private func place(_ bar: GlassBar?, x: CGFloat, y: CGFloat, alignTrailing: Bool, center: Bool = false) -> Bool {
        guard let bar, !bar.isHidden else { return false }
        let size = bar.preferredSize()
        guard size.width > 0, size.height > 0 else {
            bar.isHidden = true
            return false
        }
        let originX: CGFloat
        if center {
            originX = x - size.width / 2
        } else if alignTrailing {
            originX = x - size.width
        } else {
            originX = x
        }
        bar.frame = CGRect(x: originX, y: y, width: size.width, height: size.height)
        return true
    }

    @discardableResult
    private func placePair(_ leading: ChromeRegion, _ trailing: ChromeRegion, y: CGFloat) -> Bool {
        let left = place(bars[leading], x: 16, y: y, alignTrailing: false)
        let right = place(bars[trailing], x: bounds.width - 16, y: y, alignTrailing: true)
        return left || right
    }

    private func placeBottom(_ region: ChromeRegion, bottom: CGFloat, fullWidth: Bool) -> CGFloat {
        guard let bar = bars[region], !bar.isHidden else { return bottom }
        let size = bar.preferredSize()
        guard size.height > 0 else { return bottom }
        let width = fullWidth ? max(0, bounds.width - 32) : size.width
        let x: CGFloat = fullWidth ? 16 : max(16, bounds.width - 16 - size.width)
        let y = bottom - size.height
        bar.frame = CGRect(x: x, y: y, width: width, height: size.height)
        return y - 8
    }

    /// Reorders a bar without detaching a text field that is already in it,
    /// so typing does not dismiss the keyboard.
    private func sync(_ stack: UIStackView, to views: [UIView]) {
        if stack.arrangedSubviews == views { return }
        for view in stack.arrangedSubviews where !views.contains(where: { $0 === view }) {
            stack.removeArrangedSubview(view)
            view.removeFromSuperview()
        }
        for (index, view) in views.enumerated() {
            if stack.arrangedSubviews.indices.contains(index), stack.arrangedSubviews[index] === view {
                continue
            }
            if view.superview === stack {
                stack.removeArrangedSubview(view)
            }
            stack.insertArrangedSubview(view, at: min(index, stack.arrangedSubviews.count))
        }
    }

    private func frameMaxY(_ region: ChromeRegion) -> CGFloat {
        guard let bar = bars[region], !bar.isHidden else { return 0 }
        return bar.frame.maxY
    }

    private func frameMinY(_ first: ChromeRegion, _ second: ChromeRegion? = nil) -> CGFloat {
        var minY = bounds.height
        for region in [first, second].compactMap({ $0 }) {
            if let bar = bars[region], !bar.isHidden, bar.frame.height > 0 {
                minY = min(minY, bar.frame.minY)
            }
        }
        return minY
    }

    private func frameHeight(_ first: ChromeRegion, _ second: ChromeRegion? = nil) -> CGFloat {
        var height: CGFloat = 0
        for region in [first, second].compactMap({ $0 }) {
            if let bar = bars[region], !bar.isHidden {
                height = max(height, bar.preferredSize().height)
            }
        }
        return height
    }

    private func reportInsets(topChrome: CGFloat) {
        let top = topChrome > safeAreaInsets.top + 12 ? Double(topChrome) : 0
        var bottomEdge = bounds.height
        for region in [ChromeRegion.composer, .search, .footer, .footerLeading, .footerTrailing, .floatingLeading, .floatingTrailing, .cameraLeading, .cameraCenter, .cameraTrailing] {
            if let bar = bars[region], !bar.isHidden, bar.frame.height > 0, bar.frame.minY > 0 {
                bottomEdge = min(bottomEdge, bar.frame.minY)
            }
        }
        let bottom = bottomEdge < bounds.height ? Double(bounds.height - bottomEdge) : 0
        onInsets?(top, bottom)
    }

    private func button(for slot: ChromeSlot, circle: Bool, shutter: Bool) -> UIButton {
        if let existing = buttons[slot.id] { return existing }
        let button = UIButton(type: .system)
        button.translatesAutoresizingMaskIntoConstraints = false
        button.setContentHuggingPriority(.required, for: .horizontal)
        button.addTarget(self, action: #selector(tapped(_:)), for: .touchUpInside)
        let side: CGFloat = shutter ? 72 : (circle ? 52 : 50)
        NSLayoutConstraint.activate([
            button.widthAnchor.constraint(greaterThanOrEqualToConstant: side),
            button.heightAnchor.constraint(equalToConstant: side),
        ])
        buttons[slot.id] = button

        let badge = UIView()
        badge.translatesAutoresizingMaskIntoConstraints = false
        badge.backgroundColor = .systemRed
        badge.layer.cornerRadius = 4
        badge.isHidden = true
        button.addSubview(badge)
        NSLayoutConstraint.activate([
            badge.widthAnchor.constraint(equalToConstant: 8),
            badge.heightAnchor.constraint(equalToConstant: 8),
            badge.topAnchor.constraint(equalTo: button.topAnchor, constant: 6),
            badge.trailingAnchor.constraint(equalTo: button.trailingAnchor, constant: -6),
        ])
        badges[slot.id] = badge
        return button
    }

    private func configure(_ button: UIButton, slot: ChromeSlot, circle: Bool, shutter: Bool) {
        var config = UIButton.Configuration.borderless()
        let pointSize: CGFloat = shutter ? 28 : ((circle || slot.prominent) ? 20 : 18)
        let symbolConfig = UIImage.SymbolConfiguration(pointSize: pointSize, weight: .medium)
        if let symbol = slot.symbol, let image = UIImage(systemName: symbol, withConfiguration: symbolConfig) {
            config.image = image
            config.title = nil
        } else {
            config.image = nil
            config.title = slot.label
        }
        if slot.selected {
            config.background.backgroundColor = UIColor.label.withAlphaComponent(0.12)
            config.background.cornerRadius = 16
        }
        let tinted = (circle && slot.prominent) || shutter
        config.baseForegroundColor = tinted ? .white : (slot.prominent ? .systemBlue : .label)
        button.configuration = config
        button.accessibilityLabel = slot.label
        button.accessibilityIdentifier = slot.id
        button.isEnabled = !slot.disabled
        button.alpha = slot.disabled ? 0.45 : 1
        button.isSelected = slot.selected
        badges[slot.id]?.isHidden = !slot.badge
    }

    private func textField(for slot: ChromeSlot) -> UITextField {
        if let existing = fields[slot.id] { return existing }
        let field = UITextField()
        field.translatesAutoresizingMaskIntoConstraints = false
        field.borderStyle = .none
        field.font = .preferredFont(forTextStyle: .body)
        field.adjustsFontForContentSizeCategory = true
        field.clearButtonMode = .whileEditing
        field.autocorrectionType = .no
        field.setContentHuggingPriority(UILayoutPriority(1), for: .horizontal)
        field.addTarget(self, action: #selector(editingChanged(_:)), for: .editingChanged)
        NSLayoutConstraint.activate([
            field.widthAnchor.constraint(greaterThanOrEqualToConstant: 180),
            field.heightAnchor.constraint(equalToConstant: 44),
        ])
        fields[slot.id] = field
        return field
    }

    private func configure(_ field: UITextField, slot: ChromeSlot) {
        field.accessibilityLabel = slot.label
        field.accessibilityIdentifier = slot.id
        field.placeholder = slot.placeholder ?? slot.label
        field.isEnabled = !slot.disabled
        field.alpha = slot.disabled ? 0.45 : 1
        let next = slot.value ?? ""
        if !field.isFirstResponder, field.text != next {
            field.text = next
        }
    }
}
