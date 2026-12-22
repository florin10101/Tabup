import UIKit

/// System segmented control for in-page switchers such as Activity / Signals.
/// On iOS 26 the selected thumb is Liquid Glass and follows the finger.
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
