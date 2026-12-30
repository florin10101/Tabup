import UIKit

/// Transparent layer above the web view that owns every native control.
/// Touches fall through to the web view except where a control is drawn.
final class ChromeOverlayView: UIView {
    var onAction: ((String) -> Void)?
    var onInput: ((String, String) -> Void)?
    /// Heights in points (== CSS px) of the top / bottom chrome, measured from the safe area edge.
    var onInsets: ((CGFloat, CGFloat) -> Void)?
    /// A native menu for a slot's button, if it has one (the composer's attach menu).
    var menuForSlot: ((String) -> UIMenu?)?

    private let margin: CGFloat = 16
    private let edgeGap: CGFloat = 8

    private var controls: [String: SlotControl] = [:]
    private var pills: [String: PillView] = [:]
    private var stacks: [Region: UIStackView] = [:]
    private var signature = ""
    private var reportedInsets: (top: CGFloat, bottom: CGFloat) = (-1, -1)

    /// Once the web side reports geometry, controls are drawn exactly over their
    /// web placeholders instead of in the fixed regions below.
    private var usesGeometry = false
    private var geometry: [String: SlotGeometry] = [:]
    private var framePills: [String: FramePillView] = [:]
    /// Segment groups (several members, one `selected`) are drawn as a system segmented
    /// control: a plain gray track whose selected thumb turns to Liquid Glass while touched.
    private var segmentControls: [String: UISegmentedControl] = [:]
    private var segmentIDs: [String: [String]] = [:]
    /// Buttons that open a field: the field takes focus (keyboard up) as soon as it's drawn.
    /// Everything that launches the assistant opens its composer with the keyboard up.
    private static let fieldOpenedBy = [
        "fab.search": "search.input",
        "fab.assistant": "assistant.input",
        "receipt.askAI": "assistant.input",
        "signal.askAI": "assistant.input",
        "chats.new": "assistant.input",
    ]
    private var pendingFocus: (id: String, until: Date)?
    /// Tint drawn over controls covered by a translucent web layer, keyed by slot id or "group:<name>".
    private var scrims: [String: UIView] = [:]
    /// Opaque page-colored backing behind each covered control, same keys as `scrims`.
    private var backings: [String: UIView] = [:]

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        Region.allCases.forEach { stacks[$0] = makeStack($0) }
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let hit = super.hitTest(point, with: event)
        return hit === self ? nil : hit
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        if !usesGeometry { reportInsets() }
    }

    // MARK: Update

    /// Idempotent: diffs by slot id and only rebuilds structure when placement changed.
    func apply(_ slots: [SlotDescriptor]) {
        let live = Set(slots.map(\.id))
        for (id, control) in controls where !live.contains(id) {
            control.view.removeFromSuperview()
            controls[id] = nil
        }

        let plans = ChromeLayout.plans(for: slots)
        let styleById = Dictionary(plans.flatMap { plan in plan.members.map { ($0.id, plan.style) } }, uniquingKeysWith: { first, _ in first })

        for slot in slots {
            let isNew = controls[slot.id] == nil
            let control = controls[slot.id] ?? makeControl(slot)
            control.apply(slot, style: styleById[slot.id] ?? .standalone)
            if isNew, !slot.hidden { fadeIn(control.view) }
        }

        if usesGeometry {
            layoutFromGeometry()
            return
        }

        let nextSignature = plans.map { plan in
            "\(plan.region)|\(plan.name)|\(plan.style)|" + plan.members.map(\.id).joined(separator: ",")
        }.joined(separator: ";")
        if nextSignature != signature {
            signature = nextSignature
            rebuild(plans)
        }
    }

    private func makeControl(_ slot: SlotDescriptor) -> SlotControl {
        let control = SlotControl(slot)
        control.onAction = { [weak self] id in
            if let field = Self.fieldOpenedBy[id] { self?.pendingFocus = (field, Date().addingTimeInterval(2)) }
            self?.onAction?(id)
        }
        control.onInput = { [weak self] in self?.onInput?($0, $1) }
        control.menu = menuForSlot?(slot.id)
        controls[slot.id] = control
        return control
    }

    private func fadeIn(_ view: UIView) {
        view.alpha = 0
        UIView.animate(withDuration: 0.2) { view.alpha = 1 }
    }

    private func rebuild(_ plans: [GroupPlan]) {
        for stack in stacks.values {
            stack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        }
        let liveGroups = Set(plans.map(\.name))
        pills = pills.filter { liveGroups.contains($0.key) }

        for plan in plans {
            guard let stack = stacks[plan.region] else { continue }
            let views = plan.members.compactMap { controls[$0.id]?.view }
            switch plan.style {
            case .standalone:
                views.forEach { stack.addArrangedSubview($0) }
            case .pill, .segment:
                let pill = pills[plan.name] ?? PillView()
                pills[plan.name] = pill
                pill.setMembers(views, stretches: plan.members.contains { $0.isInput })
                stack.addArrangedSubview(pill)
            }
        }

        for (region, stack) in stacks {
            stack.isHidden = stack.arrangedSubviews.isEmpty
            let allButtons = plans.filter { $0.region == region }.allSatisfy { $0.style == .standalone }
            stack.distribution = (region == .bottomFill && allButtons) ? .fillEqually : .fill
        }
        setNeedsLayout()
    }

    // MARK: Geometry layout

    /// `items` are already converted to this view's coordinate space.
    /// Slots whose web control currently shows a loading spinner.
    func setBusy(_ ids: Set<String>) {
        for control in controls.values { control.isBusy = ids.contains(control.id) }
    }

    func applyGeometry(_ items: [SlotGeometry]) {
        if !usesGeometry {
            usesGeometry = true
            // Leave region mode for good: empty the stacks and stop reserving insets.
            for stack in stacks.values {
                stack.arrangedSubviews.forEach { $0.removeFromSuperview() }
                stack.isHidden = true
            }
            pills.removeAll()
            signature = ""
            onInsets?(0, 0)
        }
        geometry = mergingInputGroups(Dictionary(items.map { ($0.id, $0) }, uniquingKeysWith: { _, last in last }))
        layoutFromGeometry()
    }

    /// A text field gets glass like its web box:
    /// - Buttons the web nests inside the field (search AI) sit inside it as filled circles and trim
    ///   the field; the web hides them with the field's placeholder, so they show whenever it does.
    /// - Buttons stacked under the field within its width (chat composer: attach, send) join it in
    ///   one card, padded like the web card (6px); prominent ones are filled, others plain icons.
    /// - Other members (search close) stay separate glass buttons.
    private func mergingInputGroups(_ geometry: [String: SlotGeometry]) -> [String: SlotGeometry] {
        var result = geometry
        for field in controls.values where field.descriptor.isInput {
            guard let fieldGeo = geometry[field.id], fieldGeo.visible, !field.descriptor.hidden else { continue }
            let span = fieldGeo.frame
            var nested: [SlotControl] = []
            var stacked: [SlotControl] = []
            for control in controls.values where control !== field && control.descriptor.group == field.descriptor.group {
                guard let frame = geometry[control.id]?.frame, frame.width > 0 else { control.fieldRole = nil; continue }
                if span.contains(frame) {
                    nested.append(control)
                    control.fieldRole = .filled
                } else if frame.minX >= span.minX - 1, frame.maxX <= span.maxX + 1, geometry[control.id]?.visible == true {
                    stacked.append(control)
                    control.fieldRole = control.descriptor.prominent ? .filled : .plain
                } else {
                    control.fieldRole = nil
                }
            }
            // A card takes the web card's sides and bottom (the tracker clears the web card under it)
            // but always starts 6pt above the field, so the text sits the same with or without web
            // content above it in the card (attachment thumbnails, kept out from under the blur).
            var container = stacked.isEmpty ? span
                : fieldGeo.container ?? stacked.compactMap { geometry[$0.id]?.frame }.reduce(span) { $0.union($1) }.insetBy(dx: -6, dy: -6)
            var fieldFrame = span
            if !stacked.isEmpty {
                container = CGRect(x: container.minX, y: span.minY - 6, width: container.width, height: container.maxY - span.minY + 6)
                // The web field shrinks to 56px with attachments; keep room for the 2-line placeholder.
                fieldFrame.size.height = max(span.height, 62)
            }
            if let trailing = nested.compactMap({ geometry[$0.id]?.frame.minX }).min() {
                fieldFrame.size.width = trailing - fieldFrame.minX - 4
            }
            result[field.id] = SlotGeometry(id: field.id, visible: true, frame: fieldFrame, container: container, dim: fieldGeo.dim, motion: fieldGeo.motion)
            for control in nested + stacked {
                guard let geo = geometry[control.id] else { continue }
                result[control.id] = SlotGeometry(id: geo.id, visible: true, frame: geo.frame, container: container, dim: fieldGeo.dim, motion: geo.motion ?? fieldGeo.motion)
            }
        }
        return result
    }

    private func layoutFromGeometry() {
        // Visible members per group (only groups drawn inside a shared capsule).
        var groupMembers: [String: [SlotControl]] = [:]
        for control in controls.values {
            guard let geo = geometry[control.id], geo.visible, geo.container != nil, !control.descriptor.hidden else { continue }
            groupMembers[control.descriptor.group, default: []].append(control)
        }

        var livePills = Set<String>()
        var liveSegments: [String: (container: CGRect, covered: Bool)] = [:]
        var liveScrims: [String: (frame: CGRect, color: UIColor)] = [:]
        for control in controls.values {
            let d = control.descriptor
            guard let geo = geometry[d.id], geo.visible, !d.hidden, geo.frame.width > 0, geo.frame.height > 0 else {
                control.view.isHidden = true
                continue
            }
            // Behind a translucent web layer (a sheet's backdrop) the control stays visible
            // but dimmed, and touches go to the web layer (e.g. tap outside to dismiss).
            let covered = geo.dim != nil
            control.view.isUserInteractionEnabled = !covered

            if let container = geo.container, let members = groupMembers[d.group],
               members.count > 1, members.contains(where: { $0.descriptor.selected != nil }) {
                control.view.isHidden = true
                liveSegments[d.group] = (container, covered || (liveSegments[d.group]?.covered ?? false))
                if let dim = geo.dim { liveScrims["group:" + d.group] = (container, dim) }
            } else if let container = geo.container, groupMembers[d.group] != nil {
                control.setStyle(.pill)
                let pill = framePill(for: d.group)
                livePills.insert(d.group)
                let webContainer = container
                let container = d.group == "floating.leading" ? insetInScreenCorner(container, leading: true) : container
                if pill.frame != container { pill.frame = container }
                // Taller than a control row: a card, not a capsule. 28 = the 44pt send button's
                // radius + its 6pt inset, so the corners are concentric with it.
                pill.cardRadius = container.height > 64 ? 28 : nil
                pill.isHidden = false
                pill.isUserInteractionEnabled = !covered
                control.place(in: pill.contentView, frame: geo.frame.offsetBy(dx: -webContainer.minX, dy: -webContainer.minY))
                if let dim = geo.dim { liveScrims["group:" + d.group] = (container, dim) }
            } else {
                control.setStyle(.standalone)
                var frame = d.group == "floating.trailing" ? insetInScreenCorner(geo.frame, leading: false) : geo.frame
                // Assistant and chats headers: 8pt between + and X (the web row has 4px).
                if d.id == "assistant.new" || d.id == "chats.new" { frame.origin.x -= 4 }
                control.place(in: self, frame: frame)
                if let dim = geo.dim { liveScrims[d.id] = (geo.frame, dim) }
            }
        }

        for (name, pill) in framePills where !livePills.contains(name) {
            pill.isHidden = true
        }
        for (group, item) in liveSegments {
            layoutSegment(group, members: groupMembers[group] ?? [], frame: item.container, covered: item.covered)
        }
        for (group, segment) in segmentControls where liveSegments[group] == nil {
            segment.isHidden = true
        }
        updateScrims(liveScrims)
        applyMotions()
        focusPendingField()
    }

    // MARK: Motion

    private static let motionKey = "nativeChrome.motion"
    /// Slide currently replayed on each top-level view (control, glass card, segmented control).
    private var motionIDs: [ObjectIdentifier: Int] = [:]

    /// The view directly under the overlay that carries `view` (a card moves its members with it).
    private func topLevelView(of view: UIView) -> UIView? {
        var current: UIView? = view
        while let candidate = current, candidate.superview !== self { current = candidate.superview }
        return current
    }

    /// Controls on a sliding web layer are laid out at rest; each top-level view replays the web
    /// slide (same offset, duration, curve, and progress) as a Core Animation translation, so it
    /// moves in step with the page instead of a frame or two behind it.
    private func applyMotions() {
        var moving: [ObjectIdentifier: (view: UIView, motion: SlotMotion)] = [:]
        for control in controls.values {
            guard let geo = geometry[control.id], let motion = geo.motion, geo.visible else { continue }
            let carrier = control.view.isHidden ? segmentControls[control.descriptor.group] : topLevelView(of: control.view)
            guard let carrier, !carrier.isHidden else { continue }
            moving[ObjectIdentifier(carrier)] = (carrier, motion)
        }
        for view in subviews where motionIDs[ObjectIdentifier(view)] != nil && moving[ObjectIdentifier(view)] == nil {
            view.layer.removeAnimation(forKey: Self.motionKey)
            motionIDs[ObjectIdentifier(view)] = nil
        }
        for (key, item) in moving where motionIDs[key] != item.motion.id {
            motionIDs[key] = item.motion.id
            let motion = item.motion
            guard motion.elapsed < motion.duration else { continue }
            let animation = CABasicAnimation(keyPath: "transform.translation")
            animation.fromValue = NSValue(cgSize: CGSize(width: motion.offset.x, height: motion.offset.y))
            animation.toValue = NSValue(cgSize: .zero)
            animation.duration = motion.duration
            animation.timingFunction = motion.timingFunction
            animation.fillMode = .backwards
            animation.beginTime = item.view.layer.convertTime(CACurrentMediaTime(), from: nil) - motion.elapsed + motion.delay
            item.view.layer.add(animation, forKey: Self.motionKey)
        }
    }

    // MARK: Back gesture

    private let backHaptics = UIImpactFeedbackGenerator(style: .light)

    /// The header back button (`chevron.left` in a `*header.leading` group) that is on screen and
    /// tappable right now. A back button under a drawer's backdrop isn't tappable, so the topmost wins.
    var activeBackButtonID: String? {
        controls.values.first { control in
            let d = control.descriptor
            return d.symbol == "chevron.left" && d.group.hasSuffix("header.leading") && !d.hidden && !d.disabled
                && geometry[d.id]?.visible == true && !control.view.isHidden && control.view.window != nil
                && control.view.isUserInteractionEnabled
        }?.id
    }

    /// Identifies the screen a back button belongs to (`id|label`), whether or not something covers it
    /// right now, so screens can be told apart (e.g. settings.back "Back" vs "Back to settings").
    /// `nil` when the page has no header back button at all.
    var backScreenKey: String? {
        let backs = controls.values.filter { control in
            let d = control.descriptor
            return d.symbol == "chevron.left" && d.group.hasSuffix("header.leading") && !d.hidden && geometry[d.id] != nil
        }
        let active = activeBackButtonID
        guard let pick = backs.first(where: { $0.id == active }) ?? backs.min(by: { $0.id < $1.id }) else { return nil }
        return pick.id + "|" + pick.descriptor.label
    }

    /// Swipe from the left edge: same as tapping the header's back button.
    @discardableResult
    func performBack(haptic: Bool = true) -> Bool {
        guard let id = activeBackButtonID, let control = controls[id] else { return false }
        if haptic { backHaptics.impactOccurred() }
        control.onAction?(id)
        return true
    }

    private func focusPendingField() {
        guard let pending = pendingFocus else { return }
        guard Date() < pending.until else { pendingFocus = nil; return }
        guard let field = controls[pending.id]?.view, !field.isHidden, field.window != nil else { return }
        pendingFocus = nil
        field.becomeFirstResponder()
    }

    private func layoutSegment(_ group: String, members: [SlotControl], frame: CGRect, covered: Bool) {
        let ordered = members.map(\.descriptor).sorted { $0.order < $1.order }
        let segment = segmentControls[group] ?? makeSegment(group)
        let titles = (0..<segment.numberOfSegments).map { segment.titleForSegment(at: $0) ?? "" }
        if titles != ordered.map(\.label) {
            segment.removeAllSegments()
            for (index, d) in ordered.enumerated() {
                segment.insertSegment(withTitle: d.label, at: index, animated: false)
            }
        }
        segmentIDs[group] = ordered.map(\.id)
        for (index, d) in ordered.enumerated() where segment.isEnabledForSegment(at: index) == d.disabled {
            segment.setEnabled(!d.disabled, forSegmentAt: index)
        }
        let selected = ordered.firstIndex { $0.selected == true } ?? UISegmentedControl.noSegment
        if segment.selectedSegmentIndex != selected { segment.selectedSegmentIndex = selected }
        if segment.frame != frame { segment.frame = frame }
        segment.isHidden = false
        segment.isUserInteractionEnabled = !covered
    }

    private func makeSegment(_ group: String) -> UISegmentedControl {
        let segment = UISegmentedControl()
        let font = UIFontMetrics(forTextStyle: .subheadline).scaledFont(for: .systemFont(ofSize: 14, weight: .semibold))
        segment.setTitleTextAttributes([.font: font, .foregroundColor: UIColor.secondaryLabel], for: .normal)
        segment.setTitleTextAttributes([.font: font, .foregroundColor: UIColor.label], for: .selected)
        segment.addAction(UIAction { [weak self, weak segment] _ in
            guard let self, let segment, let ids = self.segmentIDs[group],
                  ids.indices.contains(segment.selectedSegmentIndex) else { return }
            self.onAction?(ids[segment.selectedSegmentIndex])
        }, for: .valueChanged)
        addSubview(segment)
        segmentControls[group] = segment
        return segment
    }

    /// Covered controls keep their normal look under the web layer's tint. Liquid Glass adapts
    /// to what's behind it, so over a dimmed backdrop it would turn dark; an opaque backing in
    /// the page's background color sits right behind each covered control so the glass keeps
    /// seeing the page, and the tint on top dims it like the web page's own controls.
    private func updateScrims(_ live: [String: (frame: CGRect, color: UIColor)]) {
        for (key, scrim) in scrims where live[key] == nil {
            scrim.removeFromSuperview()
            backings[key]?.removeFromSuperview()
            scrims[key] = nil
            backings[key] = nil
        }
        for (key, item) in live {
            let radius = min(item.frame.width, item.frame.height) / 2
            if backings[key] == nil {
                let backing = makeScrimLayer(radius: radius)
                backing.backgroundColor = .systemBackground
                backings[key] = backing
            }
            if scrims[key] == nil { scrims[key] = makeScrimLayer(radius: radius) }
            for view in [backings[key], scrims[key]].compactMap({ $0 }) {
                if view.frame != item.frame { view.frame = item.frame }
                if view.layer.cornerRadius != radius { view.layer.cornerRadius = radius }
            }
            if scrims[key]?.backgroundColor != item.color { scrims[key]?.backgroundColor = item.color }
        }
        orderScrims()
    }

    /// Backings below every control, tints above them. Only touches the view order when it's
    /// wrong (a new view was added), not on every geometry update.
    private func orderScrims() {
        let backingViews = Array(backings.values)
        let scrimViews = Array(scrims.values)
        guard !backingViews.isEmpty else { return }
        let bottom = subviews.prefix(backingViews.count)
        if !backingViews.allSatisfy({ view in bottom.contains { $0 === view } }) {
            backingViews.forEach { insertSubview($0, at: 0) }
        }
        let top = subviews.suffix(scrimViews.count)
        if !scrimViews.allSatisfy({ view in top.contains { $0 === view } }) {
            scrimViews.forEach { addSubview($0) }
        }
    }

    private func makeScrimLayer(radius: CGFloat) -> UIView {
        let view = UIView()
        view.isUserInteractionEnabled = false
        view.layer.cornerCurve = .continuous
        view.layer.cornerRadius = radius
        return view
    }

    /// Moves a floating bottom control (home screen FABs) to the same inset from the bottom and
    /// the side, so it sits evenly in the screen's rounded corner.
    private func insetInScreenCorner(_ rect: CGRect, leading: Bool) -> CGRect {
        guard let window else { return rect }
        let inset: CGFloat = 24
        let screen = convert(window.bounds, from: window)
        // Only where the web placed it in the bottom corner (not e.g. lifted by a footer).
        guard rect.maxY > screen.maxY - 120 else { return rect }
        return CGRect(x: leading ? screen.minX + inset : screen.maxX - inset - rect.width,
                      y: screen.maxY - inset - rect.height,
                      width: rect.width, height: rect.height)
    }

    private func framePill(for group: String) -> FramePillView {
        if let pill = framePills[group] { return pill }
        let pill = FramePillView()
        pill.translatesAutoresizingMaskIntoConstraints = true
        addSubview(pill)
        framePills[group] = pill
        return pill
    }

    // MARK: Layout

    private func makeStack(_ region: Region) -> UIStackView {
        let stack = UIStackView()
        stack.axis = .horizontal
        stack.spacing = 8
        stack.alignment = .center
        stack.isHidden = true
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)

        let safe = safeAreaLayoutGuide
        var constraints: [NSLayoutConstraint] = []
        if region.isTop {
            constraints.append(stack.topAnchor.constraint(equalTo: safe.topAnchor, constant: edgeGap))
        } else {
            constraints.append(stack.bottomAnchor.constraint(equalTo: keyboardLayoutGuide.topAnchor, constant: -edgeGap))
        }
        switch region {
        case .topLeading, .bottomLeading:
            constraints.append(stack.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: margin))
        case .topTrailing, .bottomTrailing:
            constraints.append(stack.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -margin))
        case .topCenter, .bottomCenter:
            constraints.append(stack.centerXAnchor.constraint(equalTo: safe.centerXAnchor))
        case .bottomFill:
            constraints.append(stack.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: margin))
            constraints.append(stack.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -margin))
        }
        NSLayoutConstraint.activate(constraints)
        return stack
    }

    private func reportInsets() {
        var top: CGFloat = 0
        var bottom: CGFloat = 0
        for (region, stack) in stacks where !stack.isHidden {
            let extent = stack.bounds.height + edgeGap
            if region.isTop { top = max(top, extent) } else { bottom = max(bottom, extent) }
        }
        guard top != reportedInsets.top || bottom != reportedInsets.bottom else { return }
        reportedInsets = (top, bottom)
        onInsets?(top, bottom)
    }
}
