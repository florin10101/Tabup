import UIKit

/// Transparent layer above the web view that owns every native control.
/// Touches fall through to the web view except where a control is drawn.
final class ChromeOverlayView: UIView {
    var onAction: ((String) -> Void)?
    var onInput: ((String, String) -> Void)?
    /// Heights in points (== CSS px) of the top / bottom chrome, measured from the safe area edge.
    var onInsets: ((CGFloat, CGFloat) -> Void)?

    private let margin: CGFloat = 16
    private let edgeGap: CGFloat = 8

    private var controls: [String: SlotControl] = [:]
    private var pills: [String: PillView] = [:]
    private var segments: [String: SegmentGroupView] = [:]
    private var stacks: [Region: UIStackView] = [:]
    private var belowHeaderTop: NSLayoutConstraint?
    private var signature = ""
    private var reportedInsets: (top: CGFloat, bottom: CGFloat) = (-1, -1)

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
        positionBelowHeader()
        reportInsets()
    }

    /// Keep Activity / Signals under the header row, matching the web home layout.
    private func positionBelowHeader() {
        guard let belowHeaderTop else { return }
        let headerRegions: [Region] = [.topLeading, .topCenter, .topTrailing]
        let headerBottom = headerRegions.compactMap { region -> CGFloat? in
            guard let stack = stacks[region], !stack.isHidden else { return nil }
            return stack.frame.maxY
        }.max()
        let next = (headerBottom ?? (safeAreaInsets.top + 52)) - safeAreaInsets.top + edgeGap
        if abs(belowHeaderTop.constant - next) > 0.5 {
            belowHeaderTop.constant = next
        }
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

        let nextSignature = plans.map { plan in
            "\(plan.region)|\(plan.name)|\(plan.style)|" + plan.members.map(\.id).joined(separator: ",")
        }.joined(separator: ";")
        if nextSignature != signature {
            signature = nextSignature
            rebuild(plans)
        }
        for plan in plans where plan.style == .segment {
            segments[plan.name]?.apply(plan.members)
        }
    }

    private func makeControl(_ slot: SlotDescriptor) -> SlotControl {
        let control = SlotControl(slot)
        control.onAction = { [weak self] in self?.onAction?($0) }
        control.onInput = { [weak self] in self?.onInput?($0, $1) }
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
        segments = segments.filter { liveGroups.contains($0.key) }

        for plan in plans {
            guard let stack = stacks[plan.region] else { continue }
            let views = plan.members.compactMap { controls[$0.id]?.view }
            switch plan.style {
            case .standalone:
                views.forEach { stack.addArrangedSubview($0) }
            case .pill:
                let pill = pills[plan.name] ?? PillView()
                pills[plan.name] = pill
                let stretches = plan.members.contains { $0.isInput } || plan.region == .belowHeader
                pill.setMembers(views, stretches: stretches)
                stack.addArrangedSubview(pill)
            case .segment:
                let segment = segments[plan.name] ?? SegmentGroupView()
                segments[plan.name] = segment
                segment.onSelect = { [weak self] id in self?.onAction?(id) }
                segment.apply(plan.members)
                stack.addArrangedSubview(segment)
            }
        }

        for (region, stack) in stacks {
            stack.isHidden = stack.arrangedSubviews.isEmpty
            let allButtons = plans.filter { $0.region == region }.allSatisfy { $0.style == .standalone }
            stack.distribution = (region == .bottomFill && allButtons) ? .fillEqually : .fill
        }
        setNeedsLayout()
    }

    // MARK: Layout

    private func makeStack(_ region: Region) -> UIStackView {
        let stack = UIStackView()
        stack.axis = .horizontal
        stack.spacing = 8
        stack.alignment = region == .belowHeader ? .fill : .center
        stack.isHidden = true
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)

        let safe = safeAreaLayoutGuide
        var constraints: [NSLayoutConstraint] = []
        if region == .belowHeader {
            let top = stack.topAnchor.constraint(equalTo: safe.topAnchor, constant: 60)
            belowHeaderTop = top
            constraints.append(top)
        } else if region.isTop {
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
        case .belowHeader, .bottomFill:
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
            if region.isTop {
                top = max(top, stack.frame.maxY - safeAreaInsets.top)
            } else {
                bottom = max(bottom, stack.bounds.height + edgeGap)
            }
        }
        guard top != reportedInsets.top || bottom != reportedInsets.bottom else { return }
        reportedInsets = (top, bottom)
        onInsets?(top, bottom)
    }
}

/// System segmented control for in-page switchers such as Activity / Signals.
/// On iOS 26 the selected thumb is Liquid Glass and follows the finger.
/// Kept in this file so the type is compiled with the overlay that uses it.
final class SegmentGroupView: UIView {
    var onSelect: ((String) -> Void)?

    private let control = UISegmentedControl()
    private var ids: [String] = []

    override init(frame: CGRect) {
        super.init(frame: frame)
        translatesAutoresizingMaskIntoConstraints = false
        setContentHuggingPriority(.defaultLow, for: .horizontal)
        setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        control.translatesAutoresizingMaskIntoConstraints = false
        control.apportionsSegmentWidthsByContent = false
        control.addTarget(self, action: #selector(selectionChanged), for: .valueChanged)
        addSubview(control)
        NSLayoutConstraint.activate([
            control.topAnchor.constraint(equalTo: topAnchor),
            control.bottomAnchor.constraint(equalTo: bottomAnchor),
            control.leadingAnchor.constraint(equalTo: leadingAnchor),
            control.trailingAnchor.constraint(equalTo: trailingAnchor),
            control.heightAnchor.constraint(greaterThanOrEqualToConstant: 36),
        ])
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    func apply(_ members: [SlotDescriptor]) {
        let nextIds = members.map(\.id)
        if nextIds != ids {
            ids = nextIds
            control.removeAllSegments()
            for (index, member) in members.enumerated() {
                control.insertSegment(withTitle: member.label, at: index, animated: false)
            }
        } else {
            for (index, member) in members.enumerated() where control.titleForSegment(at: index) != member.label {
                control.setTitle(member.label, forSegmentAt: index)
            }
        }

        for (index, member) in members.enumerated() {
            control.setEnabled(!member.disabled, forSegmentAt: index)
        }

        let selected = members.firstIndex(where: { $0.selected == true }) ?? UISegmentedControl.noSegment
        if control.selectedSegmentIndex != selected {
            control.selectedSegmentIndex = selected
        }
        accessibilityLabel = members.map(\.label).joined(separator: ", ")
    }

    @objc private func selectionChanged() {
        let index = control.selectedSegmentIndex
        guard ids.indices.contains(index) else { return }
        onSelect?(ids[index])
    }
}
