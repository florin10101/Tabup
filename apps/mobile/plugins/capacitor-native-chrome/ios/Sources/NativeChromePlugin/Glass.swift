import UIKit

/// Single place that touches iOS 26 Liquid Glass APIs. Everything is gated
/// twice: `#if compiler(>=6.2)` so the plugin still builds on Xcode < 26, and
/// `#available` so older devices get a system material instead.
enum Glass {
    static var isAvailable: Bool {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) { return true }
        #endif
        return false
    }

    static func buttonConfiguration(prominent: Bool) -> UIButton.Configuration {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            return prominent ? .prominentGlass() : .glass()
        }
        #endif
        var config: UIButton.Configuration = prominent ? .filled() : .tinted()
        config.cornerStyle = .capsule
        return config
    }

    static func capsuleEffect() -> UIVisualEffect {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            let effect = UIGlassEffect()
            effect.isInteractive = true
            return effect
        }
        #endif
        return UIBlurEffect(style: .systemThinMaterial)
    }
}

/// Visual effect view that is always a capsule, with or without glass.
class CapsuleEffectView: UIVisualEffectView {
    override init(effect: UIVisualEffect?) {
        super.init(effect: effect)
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) { cornerConfiguration = .capsule() }
        #endif
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func layoutSubviews() {
        super.layoutSubviews()
        if !Glass.isAvailable {
            layer.cornerRadius = bounds.height / 2
            clipsToBounds = true
        }
    }
}

/// One glass capsule holding several slots as a single component.
final class PillView: CapsuleEffectView {
    private let stack = UIStackView()

    convenience init() { self.init(effect: Glass.capsuleEffect()) }

    override init(effect: UIVisualEffect?) {
        super.init(effect: effect)
        translatesAutoresizingMaskIntoConstraints = false
        stack.axis = .horizontal
        stack.spacing = 2
        stack.alignment = .center
        stack.translatesAutoresizingMaskIntoConstraints = false
        contentView.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 4),
            stack.bottomAnchor.constraint(equalTo: contentView.bottomAnchor, constant: -4),
            stack.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 4),
            stack.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -4),
        ])
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    func setMembers(_ views: [UIView], stretches: Bool) {
        stack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        views.forEach { stack.addArrangedSubview($0) }
        setContentHuggingPriority(stretches ? .defaultLow : .required, for: .horizontal)
    }
}

/// Glass capsule positioned by frame (geometry mode): members are placed at
/// explicit frames inside it instead of being stacked.
final class FramePillView: CapsuleEffectView {
    convenience init() { self.init(effect: Glass.capsuleEffect()) }

    /// Fixed corner radius for a card (e.g. the chat composer); nil keeps the capsule.
    var cardRadius: CGFloat? {
        didSet {
            guard cardRadius != oldValue else { return }
            #if compiler(>=6.2)
            if #available(iOS 26.0, *) { cornerConfiguration = cardRadius.map { .corners(radius: .fixed($0)) } ?? .capsule() }
            #endif
            setNeedsLayout()
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        if !Glass.isAvailable, let cardRadius { layer.cornerRadius = cardRadius }
    }
}
