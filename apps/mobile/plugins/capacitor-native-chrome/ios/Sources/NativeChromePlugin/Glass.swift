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
        stack.distribution = stretches ? .fillEqually : .fill
        views.forEach { view in
            view.setContentHuggingPriority(stretches ? .defaultLow : .required, for: .horizontal)
            stack.addArrangedSubview(view)
        }
        setContentHuggingPriority(stretches ? .defaultLow : .required, for: .horizontal)
        setContentCompressionResistancePriority(stretches ? .defaultLow : .required, for: .horizontal)
    }
}
