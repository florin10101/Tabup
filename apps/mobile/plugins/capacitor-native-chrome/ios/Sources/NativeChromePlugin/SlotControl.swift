import UIKit

/// The native control behind one slot id. Created once, then `apply`-ed on every update.
final class SlotControl: NSObject, UITextFieldDelegate {
    let id: String
    private(set) var descriptor: SlotDescriptor
    var onAction: ((String) -> Void)?
    var onInput: ((String, String) -> Void)?

    private let button = UIButton(type: .system)
    private let textField = UITextField()
    private let badgeDot = UIView()
    private let haptics = UIImpactFeedbackGenerator(style: .light)
    private var minWidth: NSLayoutConstraint!
    private var minHeight: NSLayoutConstraint!

    var view: UIView { descriptor.isInput ? textField : button }

    init(_ descriptor: SlotDescriptor) {
        self.id = descriptor.id
        self.descriptor = descriptor
        super.init()
        configureButton()
        configureTextField()
    }

    func apply(_ next: SlotDescriptor, style: Style) {
        descriptor = next
        if next.isInput {
            applyInput(next)
        } else {
            applyButton(next, style: style)
        }
    }

    // MARK: Button

    private func configureButton() {
        button.translatesAutoresizingMaskIntoConstraints = false
        button.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            self.haptics.impactOccurred()
            self.onAction?(self.id)
        }, for: .touchUpInside)

        badgeDot.backgroundColor = .systemRed
        badgeDot.layer.cornerRadius = 4.5
        badgeDot.isUserInteractionEnabled = false
        badgeDot.translatesAutoresizingMaskIntoConstraints = false
        button.addSubview(badgeDot)

        minWidth = button.widthAnchor.constraint(greaterThanOrEqualToConstant: 44)
        minHeight = button.heightAnchor.constraint(greaterThanOrEqualToConstant: 44)
        NSLayoutConstraint.activate([
            minWidth, minHeight,
            badgeDot.widthAnchor.constraint(equalToConstant: 9),
            badgeDot.heightAnchor.constraint(equalToConstant: 9),
            badgeDot.topAnchor.constraint(equalTo: button.topAnchor, constant: 7),
            badgeDot.trailingAnchor.constraint(equalTo: button.trailingAnchor, constant: -7),
        ])
    }

    private func applyButton(_ d: SlotDescriptor, style: Style) {
        let isShutter = d.group.hasSuffix("controls.center")

        var config: UIButton.Configuration
        switch style {
        case .standalone:
            config = Glass.buttonConfiguration(prominent: d.prominent)
        case .pill:
            config = d.prominent ? .filled() : .plain()
        case .segment:
            // home.tabs is drawn by SegmentGroupView. Keep a plain fallback
            // if a segment slot is ever placed outside that control.
            config = .plain()
            if d.selected == true {
                config.background.backgroundColor = UIColor.label.withAlphaComponent(0.12)
            }
        }
        config.cornerStyle = .capsule

        // Segmented switchers match the web control: labels only. Header buttons
        // with an SF Symbol stay icon-only.
        let showsTitle = d.symbol == nil || style == .segment
        let showsSymbol = style != .segment
        let symbolConfig = UIImage.SymbolConfiguration(pointSize: isShutter ? 40 : 17, weight: isShutter ? .regular : .semibold)
        config.image = showsSymbol ? d.symbol.flatMap { UIImage(systemName: $0, withConfiguration: symbolConfig) } : nil
        config.title = showsTitle ? d.label : nil
        config.imagePadding = 6
        config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer {
            var attributes = $0
            attributes.font = UIFont.preferredFont(forTextStyle: .headline)
            return attributes
        }
        config.contentInsets = NSDirectionalEdgeInsets(top: 10, leading: showsTitle ? 16 : 12, bottom: 10, trailing: showsTitle ? 16 : 12)

        button.configuration = config
        button.isEnabled = !d.disabled
        button.accessibilityLabel = d.label
        button.accessibilityTraits = d.selected == true ? [.button, .selected] : .button
        badgeDot.isHidden = !d.badge

        let side: CGFloat = isShutter ? 72 : 44
        minWidth.constant = side
        minHeight.constant = side
    }

    // MARK: Input

    private func configureTextField() {
        textField.translatesAutoresizingMaskIntoConstraints = false
        textField.borderStyle = .none
        textField.font = UIFont.preferredFont(forTextStyle: .body)
        textField.returnKeyType = .go
        textField.clearButtonMode = .whileEditing
        textField.delegate = self
        textField.setContentHuggingPriority(.defaultLow, for: .horizontal)
        textField.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 12, height: 1))
        textField.leftViewMode = .always
        textField.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            self.onInput?(self.id, self.textField.text ?? "")
        }, for: .editingChanged)
        NSLayoutConstraint.activate([
            textField.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
            textField.widthAnchor.constraint(greaterThanOrEqualToConstant: 120),
        ])
    }

    private func applyInput(_ d: SlotDescriptor) {
        textField.placeholder = d.placeholder
        textField.accessibilityLabel = d.label
        textField.isEnabled = !d.disabled

        // Web echoes every keystroke back. While the user is typing, only accept
        // the echo when it is a clear (empty); otherwise a stale echo would eat characters.
        let next = d.value ?? ""
        guard textField.text != next else { return }
        if textField.isFirstResponder && !next.isEmpty { return }
        textField.text = next
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        onAction?(id)
        return true
    }
}
