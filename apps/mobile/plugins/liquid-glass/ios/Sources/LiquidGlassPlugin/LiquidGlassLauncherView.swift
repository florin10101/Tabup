import UIKit

/// Floating Liquid Glass controls that mirror the website mobile launcher.
/// Drawn only on iOS 26+; older systems keep the website buttons.
@available(iOS 26.0, *)
final class LiquidGlassLauncherView: UIView {
    private let leftGlass = UIVisualEffectView()
    private let askGlass = UIVisualEffectView()
    private let leftStack = UIStackView()
    private let cameraButton = UIButton(type: .system)
    private let addButton = UIButton(type: .system)
    private let searchButton = UIButton(type: .system)
    private let askButton = UIButton(type: .system)

    private var leftBottomConstraint: NSLayoutConstraint?
    private var askBottomConstraint: NSLayoutConstraint?
    private var currentAddLabel = "Add expense"

    var onAction: ((String) -> Void)?

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = true
        backgroundColor = .clear
        setupLeftGroup()
        setupAskButton()
        applyBottomInset()
        setVisibility(camera: false, add: false, addLabel: nil, search: false, ask: false)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func setVisibility(camera: Bool, add: Bool, addLabel: String?, search: Bool, ask: Bool) {
        if let addLabel, !addLabel.isEmpty {
            currentAddLabel = addLabel
            addButton.accessibilityLabel = addLabel
        }

        cameraButton.isHidden = !camera
        addButton.isHidden = !add
        searchButton.isHidden = !search
        leftGlass.isHidden = !(camera || add || search)
        askGlass.isHidden = !ask
        isHidden = leftGlass.isHidden && askGlass.isHidden
    }

    private func setupLeftGroup() {
        let effect = UIGlassEffect(style: .regular)
        effect.isInteractive = true
        leftGlass.effect = effect
        if #available(iOS 26.0, *) {
            leftGlass.cornerConfiguration = .capsule()
        }
        leftGlass.translatesAutoresizingMaskIntoConstraints = false
        addSubview(leftGlass)

        leftStack.axis = .horizontal
        leftStack.alignment = .center
        leftStack.spacing = 0
        leftStack.translatesAutoresizingMaskIntoConstraints = false
        leftGlass.contentView.addSubview(leftStack)

        configureGlyphButton(cameraButton, systemName: "camera", label: "Open camera", action: #selector(tapCamera))
        configureGlyphButton(addButton, systemName: "plus", label: currentAddLabel, action: #selector(tapAdd))
        configureGlyphButton(searchButton, systemName: "magnifyingglass", label: "Search", action: #selector(tapSearch))

        leftStack.addArrangedSubview(cameraButton)
        leftStack.addArrangedSubview(addButton)
        leftStack.addArrangedSubview(searchButton)

        let leftBottom = leftGlass.bottomAnchor.constraint(equalTo: safeAreaLayoutGuide.bottomAnchor)
        leftBottomConstraint = leftBottom

        NSLayoutConstraint.activate([
            leftGlass.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 16),
            leftBottom,
            leftStack.topAnchor.constraint(equalTo: leftGlass.contentView.topAnchor),
            leftStack.bottomAnchor.constraint(equalTo: leftGlass.contentView.bottomAnchor),
            leftStack.leadingAnchor.constraint(equalTo: leftGlass.contentView.leadingAnchor),
            leftStack.trailingAnchor.constraint(equalTo: leftGlass.contentView.trailingAnchor),
            cameraButton.widthAnchor.constraint(equalToConstant: 50),
            cameraButton.heightAnchor.constraint(equalToConstant: 50),
            addButton.widthAnchor.constraint(equalToConstant: 50),
            addButton.heightAnchor.constraint(equalToConstant: 50),
            searchButton.widthAnchor.constraint(equalToConstant: 50),
            searchButton.heightAnchor.constraint(equalToConstant: 50),
        ])
    }

    private func setupAskButton() {
        let effect = UIGlassEffect(style: .regular)
        effect.isInteractive = true
        effect.tintColor = .systemBlue
        askGlass.effect = effect
        if #available(iOS 26.0, *) {
            askGlass.cornerConfiguration = .capsule()
        }
        askGlass.translatesAutoresizingMaskIntoConstraints = false
        addSubview(askGlass)

        configureGlyphButton(askButton, systemName: "sparkles", label: "Ask AI assistant", action: #selector(tapAsk), prominent: true)
        askButton.translatesAutoresizingMaskIntoConstraints = false
        askGlass.contentView.addSubview(askButton)

        let askBottom = askGlass.bottomAnchor.constraint(equalTo: safeAreaLayoutGuide.bottomAnchor)
        askBottomConstraint = askBottom

        NSLayoutConstraint.activate([
            askGlass.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -16),
            askBottom,
            askGlass.widthAnchor.constraint(equalToConstant: 52),
            askGlass.heightAnchor.constraint(equalToConstant: 52),
            askButton.topAnchor.constraint(equalTo: askGlass.contentView.topAnchor),
            askButton.bottomAnchor.constraint(equalTo: askGlass.contentView.bottomAnchor),
            askButton.leadingAnchor.constraint(equalTo: askGlass.contentView.leadingAnchor),
            askButton.trailingAnchor.constraint(equalTo: askGlass.contentView.trailingAnchor),
        ])
    }

    private func configureGlyphButton(
        _ button: UIButton,
        systemName: String,
        label: String,
        action: Selector,
        prominent: Bool = false
    ) {
        var config = UIButton.Configuration.borderless()
        let symbolConfig = UIImage.SymbolConfiguration(pointSize: prominent ? 20 : 18, weight: .medium)
        config.image = UIImage(systemName: systemName, withConfiguration: symbolConfig)
        config.baseForegroundColor = prominent ? .white : .label
        button.configuration = config
        button.accessibilityLabel = label
        button.addTarget(self, action: action, for: .touchUpInside)
    }

    private func applyBottomInset() {
        // Match website: max(0.75rem, safe-area-inset-bottom) + 0.375rem, with
        // safe-area already applied via safeAreaLayoutGuide → add the 0.75rem
        // floor only when the home-indicator inset is below 12pt, plus 6pt.
        let safeBottom = safeAreaInsets.bottom
        let pad = max(12, safeBottom) - safeBottom + 6
        leftBottomConstraint?.constant = -pad
        askBottomConstraint?.constant = -pad
    }

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        applyBottomInset()
    }

    /// The overlay fills the screen so the buttons can pin to its edges.
    /// Touches that miss the glass controls must reach the WebView underneath.
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let hit = super.hitTest(point, with: event)
        return hit === self ? nil : hit
    }

    @objc private func tapCamera() { onAction?("camera") }
    @objc private func tapAdd() { onAction?("add") }
    @objc private func tapSearch() { onAction?("search") }
    @objc private func tapAsk() { onAction?("ask") }
}
