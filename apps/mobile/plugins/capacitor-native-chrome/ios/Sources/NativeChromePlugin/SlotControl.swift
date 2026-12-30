import UIKit

/// The native control behind one slot id. Created once, then `apply`-ed on every update.
final class SlotControl: NSObject, UITextFieldDelegate, UITextViewDelegate {
    let id: String
    private(set) var descriptor: SlotDescriptor
    /// Work in progress: the button shows a spinner in place of its symbol.
    var isBusy = false {
        didSet { if isBusy != oldValue, let appliedStyle, !descriptor.isInput { apply(descriptor, style: appliedStyle) } }
    }
    var onAction: ((String) -> Void)?
    var onInput: ((String, String) -> Void)?
    /// A native menu the button opens on tap instead of sending its action (composer paperclip).
    var menu: UIMenu? {
        didSet {
            button.menu = menu
            button.showsMenuAsPrimaryAction = menu != nil
            button.preferredMenuElementOrder = .fixed
        }
    }

    private let button = UIButton(type: .system)
    private let textField = UITextField()
    /// Used instead of `textField` where the web field is a multi-line textarea (chat composer).
    private let textArea = PlaceholderTextView()
    private var multiline = false
    private let badgeDot = UIView()
    /// Pinned to the button's center (not laid out as button content), so it stays concentric with
    /// the round button whatever its insets.
    private let spinner = UIActivityIndicatorView(style: .medium)
    private let haptics = UIImpactFeedbackGenerator(style: .light)
    private var minWidth: NSLayoutConstraint!
    private var minHeight: NSLayoutConstraint!
    private var textFieldSize: [NSLayoutConstraint] = []
    private var leadingSymbol: String?
    /// How a button is drawn inside a text field's glass (set by the overlay): `filled` is the
    /// web's dark round button (search AI, composer send), `plain` a muted icon (paperclip).
    enum FieldRole { case filled, plain }
    var fieldRole: FieldRole? {
        didSet { if fieldRole != oldValue, let appliedStyle { apply(descriptor, style: appliedStyle) } }
    }
    /// Geometry mode: the view is positioned by explicit frame matching the web control.
    private var placedByFrame = false
    /// Geometry mode: the web control is a wide pill (icon + text), so show the label too.
    private var isWide = false
    private var appliedStyle: Style?

    var view: UIView { descriptor.isInput ? (multiline ? textArea : textField) : button }

    /// Slots drawn as a round icon-only button even where the web control is a wide
    /// icon + text pill. The label is kept for accessibility.
    private static let iconOnlyIDs: Set<String> = ["receipt.askAI", "signal.askAI"]
    /// Slots drawn in the web's `--primary` color (`bg-primary text-primary-foreground`)
    /// instead of the system tint.
    private static let primaryColoredIDs: Set<String> = ["fab.assistant"]
    /// Prominent text buttons (Continue) are the web's primary buttons too; prominent icon
    /// buttons (the dialog ✓) keep the system blue.
    private var usesPrimaryColor: Bool {
        (descriptor.prominent && descriptor.symbol == nil) || Self.primaryColoredIDs.contains(id)
    }
    private static let primary = UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0.898, green: 0.898, blue: 0.898, alpha: 1)   // neutral-200
        : UIColor(red: 0.090, green: 0.090, blue: 0.090, alpha: 1) } // neutral-900
    private static let primaryForeground = UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0.090, green: 0.090, blue: 0.090, alpha: 1)   // neutral-900
        : UIColor(red: 0.980, green: 0.980, blue: 0.980, alpha: 1) } // neutral-50
    /// Slots drawn with a different SF Symbol than the web asks for (home screen settings button).
    private static let symbolOverrides: [String: String] = ["header.account": "gearshape"]
    /// Dialog footer buttons get generated ids (`modal.secondary:r5:`), so they match by prefix + label.
    private static let iconOnlyDialogLabels: Set<String> = ["Clear"]
    private var isIconOnly: Bool {
        guard descriptor.symbol != nil else { return false }
        if Self.iconOnlyIDs.contains(id) { return true }
        return id.hasPrefix("modal.secondary") && Self.iconOnlyDialogLabels.contains(descriptor.label)
    }

    init(_ descriptor: SlotDescriptor) {
        self.id = descriptor.id
        self.descriptor = descriptor
        super.init()
        configureButton()
        configureTextField()
        // Lets the host find the web placeholder of the focused field by slot id (keyboard lift).
        [button, textField, textArea].forEach { $0.accessibilityIdentifier = descriptor.id }
    }

    func apply(_ next: SlotDescriptor, style: Style) {
        descriptor = next
        appliedStyle = style
        if next.isInput {
            applyInput(next)
        } else {
            applyButton(next, style: style)
        }
    }

    /// Re-styles only when the style changed (geometry layout runs every web frame).
    func setStyle(_ style: Style) {
        guard style != appliedStyle else { return }
        apply(descriptor, style: style)
    }

    /// Moves the control into `container` at `frame`, sized exactly like the web control.
    func place(in container: UIView, frame: CGRect) {
        // A field taller than one line (the web composer's 2-row textarea) wraps its text.
        if descriptor.isInput, (frame.height > 56) != multiline {
            view.removeFromSuperview()
            multiline = frame.height > 56
            applyInput(descriptor)
        }
        let view = self.view
        if !placedByFrame {
            placedByFrame = true
            NSLayoutConstraint.deactivate([minWidth, minHeight] + textFieldSize)
            button.translatesAutoresizingMaskIntoConstraints = true
            textField.translatesAutoresizingMaskIntoConstraints = true
            textArea.translatesAutoresizingMaskIntoConstraints = true
            apply(descriptor, style: appliedStyle ?? .standalone)
        }
        if view.superview !== container {
            view.removeFromSuperview()
            container.addSubview(view)
        }
        var frame = frame
        if isIconOnly && frame.width > frame.height {
            // A circle the web control's height, on the side the slot's group is aligned to.
            let x = descriptor.group.hasSuffix(".leading") ? frame.minX : frame.maxX - frame.height
            frame = CGRect(x: x, y: frame.minY, width: frame.height, height: frame.height)
        }
        let wide = frame.width > frame.height * 1.6
        if wide != isWide {
            isWide = wide
            apply(descriptor, style: appliedStyle ?? .standalone)
        }
        if view.frame != frame { view.frame = frame }
        view.isHidden = false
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
        spinner.hidesWhenStopped = true
        spinner.isUserInteractionEnabled = false
        spinner.translatesAutoresizingMaskIntoConstraints = false
        button.addSubview(spinner)

        minWidth = button.widthAnchor.constraint(greaterThanOrEqualToConstant: 44)
        minHeight = button.heightAnchor.constraint(greaterThanOrEqualToConstant: 44)
        NSLayoutConstraint.activate([
            minWidth, minHeight,
            badgeDot.widthAnchor.constraint(equalToConstant: 9),
            badgeDot.heightAnchor.constraint(equalToConstant: 9),
            badgeDot.topAnchor.constraint(equalTo: button.topAnchor, constant: 7),
            badgeDot.trailingAnchor.constraint(equalTo: button.trailingAnchor, constant: -7),
            spinner.centerXAnchor.constraint(equalTo: button.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: button.centerYAnchor),
        ])
    }

    private func applyButton(_ d: SlotDescriptor, style: Style) {
        let isShutter = d.group.hasSuffix("controls.center")

        var config: UIButton.Configuration
        switch style {
        case .standalone:
            config = Glass.buttonConfiguration(prominent: d.prominent)
            if usesPrimaryColor {
                config.baseForegroundColor = Self.primaryForeground
            }
        case .pill where fieldRole == .filled:
            // The web's dark round button. Colors are pinned so the disabled state keeps the
            // white icon; it's dimmed like the web's opacity instead of turning gray.
            config = .filled()
            config.baseBackgroundColor = .label
            config.baseForegroundColor = .systemBackground
            config.background.backgroundColorTransformer = UIConfigurationColorTransformer { _ in .label }
            config.imageColorTransformer = UIConfigurationColorTransformer { _ in .systemBackground }
        case .pill where fieldRole == .plain:
            config = .plain()
            config.baseForegroundColor = .secondaryLabel
        case .pill:
            config = d.prominent ? .filled() : .plain()
        case .segment:
            // Matches the web segmented control: the selected item is a white pill with a
            // hairline border; the others are plain muted text.
            config = .plain()
            if d.selected == true {
                config.background.backgroundColor = .systemBackground
                config.background.strokeColor = .separator
                config.background.strokeWidth = 1
                config.baseForegroundColor = .label
            } else {
                config.baseForegroundColor = .secondaryLabel
            }
        }
        config.cornerStyle = .capsule

        let showsTitle = !isIconOnly && (d.symbol == nil || style == .segment || (placedByFrame && isWide && style == .standalone))
        let symbolConfig = UIImage.SymbolConfiguration(pointSize: isShutter ? 40 : (fieldRole != nil ? 15 : 17), weight: isShutter ? .regular : .semibold)
        // Segments are text only, like the web control.
        let symbol = Self.symbolOverrides[id] ?? d.symbol
        config.image = style == .segment ? nil : symbol.flatMap { UIImage(systemName: $0, withConfiguration: symbolConfig) }
        if style == .pill, let fieldRole {
            // The glass tints template images; draw these in their own color.
            config.image = config.image?.withTintColor(fieldRole == .filled ? .systemBackground : .secondaryLabel,
                                                       renderingMode: .alwaysOriginal)
        }
        config.title = showsTitle ? d.label : nil
        // Busy (e.g. Deep Search running): the content gives way to a spinner at the button's
        // center, in the symbol's color.
        if isBusy {
            config.image = nil
            config.title = nil
            spinner.color = style == .pill && fieldRole != nil
                ? (fieldRole == .filled ? .systemBackground : .secondaryLabel)
                : (config.baseForegroundColor ?? .label)
            spinner.startAnimating()
        } else {
            spinner.stopAnimating()
        }
        config.imagePadding = 6
        let font = style == .segment
            ? UIFontMetrics(forTextStyle: .subheadline).scaledFont(for: .systemFont(ofSize: 14, weight: .semibold))
            : UIFont.preferredFont(forTextStyle: .headline)
        config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer {
            var attributes = $0
            attributes.font = font
            return attributes
        }
        if placedByFrame {
            // The frame already matches the web control; don't let padding push content out.
            let horizontal: CGFloat = showsTitle ? 8 : 0
            config.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: horizontal, bottom: 0, trailing: horizontal)
        } else {
            config.contentInsets = NSDirectionalEdgeInsets(top: 10, leading: showsTitle ? 16 : 12, bottom: 10, trailing: showsTitle ? 16 : 12)
        }

        button.configuration = config
        // The button's own content / background views stay underneath.
        if isBusy { button.bringSubviewToFront(spinner) }
        button.tintColor = style == .standalone && usesPrimaryColor ? Self.primary : nil
        button.isEnabled = !d.disabled
        // Web: disabled send is 40% opacity, the search AI button 70%.
        button.alpha = style == .pill && fieldRole != nil && d.disabled ? (d.prominent ? 0.4 : 0.7) : 1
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
        textField.clearButtonMode = .never
        textField.delegate = self
        textField.setContentHuggingPriority(.defaultLow, for: .horizontal)
        textField.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 12, height: 1))
        textField.leftViewMode = .always
        textField.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            self.onInput?(self.id, self.textField.text ?? "")
        }, for: .editingChanged)
        textFieldSize = [
            textField.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
            textField.widthAnchor.constraint(greaterThanOrEqualToConstant: 120),
        ]
        NSLayoutConstraint.activate(textFieldSize)

        // Matches the web textarea: 12pt sides, text starting near the top.
        textArea.backgroundColor = .clear
        textArea.font = UIFont.preferredFont(forTextStyle: .body)
        textArea.textContainerInset = UIEdgeInsets(top: 12, left: 12, bottom: 8, right: 12)
        textArea.textContainer.lineFragmentPadding = 0
        textArea.returnKeyType = .send
        textArea.delegate = self
    }

    private func applyInput(_ d: SlotDescriptor) {
        textField.placeholder = d.placeholder
        // Leading icon (e.g. the search magnifier), like the web field.
        if let symbol = d.symbol, leadingSymbol != symbol {
            leadingSymbol = symbol
            let icon = UIImageView(image: UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .medium)))
            icon.tintColor = .secondaryLabel
            icon.contentMode = .center
            icon.frame = CGRect(x: 18, y: 0, width: 22, height: 24)
            // UITextField sizes an image view to its image, so pad it inside a container.
            let leading = UIView(frame: CGRect(x: 0, y: 0, width: 50, height: 24))
            leading.addSubview(icon)
            textField.leftView = leading
        }
        textField.accessibilityLabel = d.label
        textField.isEnabled = !d.disabled
        textArea.placeholder = d.placeholder
        textArea.accessibilityLabel = d.label
        textArea.isEditable = !d.disabled

        // Web echoes every keystroke back. While the user is typing, only accept
        // the echo when it is a clear (empty); otherwise a stale echo would eat characters.
        let next = d.value ?? ""
        if multiline {
            guard textArea.text != next else { return }
            if textArea.isFirstResponder && !next.isEmpty { return }
            textArea.text = next
        } else {
            guard textField.text != next else { return }
            if textField.isFirstResponder && !next.isEmpty { return }
            textField.text = next
        }
    }

    func textViewDidChange(_ textView: UITextView) {
        onInput?(id, textView.text)
    }

    /// Return sends, like Enter in the web composer.
    func textView(_ textView: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
        guard text == "\n" else { return true }
        onAction?(id)
        return false
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        onAction?(id)
        return true
    }
}

/// Multi-line field with a wrapping placeholder, like a web textarea.
final class PlaceholderTextView: UITextView {
    private let placeholderLabel = UILabel()

    var placeholder: String? {
        get { placeholderLabel.text }
        set { placeholderLabel.text = newValue }
    }

    override var text: String! {
        didSet { placeholderLabel.isHidden = !(text ?? "").isEmpty }
    }

    override var font: UIFont? {
        didSet { placeholderLabel.font = font }
    }

    override init(frame: CGRect, textContainer: NSTextContainer?) {
        super.init(frame: frame, textContainer: textContainer)
        placeholderLabel.textColor = .placeholderText
        placeholderLabel.numberOfLines = 2
        addSubview(placeholderLabel)
        NotificationCenter.default.addObserver(forName: UITextView.textDidChangeNotification, object: self, queue: .main) { [weak self] _ in
            guard let self else { return }
            self.placeholderLabel.isHidden = !self.text.isEmpty
        }
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func layoutSubviews() {
        super.layoutSubviews()
        let inset = textContainerInset
        let width = bounds.width - inset.left - inset.right
        let size = placeholderLabel.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        placeholderLabel.frame = CGRect(x: inset.left, y: inset.top, width: width, height: size.height)
    }
}
