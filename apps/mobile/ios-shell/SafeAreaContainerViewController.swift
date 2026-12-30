import UIKit
import Capacitor
import Network
import WebKit

/// Root view controller that hosts Capacitor's bridge edge-to-edge.
///
/// The web view runs under the status bar (the web app pads its content with
/// `safe-area-inset-top`). The status bar text and native chrome follow the page's colors (the
/// web app picks its own theme, independent of the system setting).
final class SafeAreaContainerViewController: UIViewController {

    let bridgeViewController = HighFrameRateBridgeViewController()

    private static let topColorMessage = "nativeShellTopColor"
    /// Starts in the splash's colors (dark, light text) until the page reports its own.
    private var statusBarStyle: UIStatusBarStyle = .lightContent

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 10 / 255, green: 10 / 255, blue: 10 / 255, alpha: 1)

        addChild(bridgeViewController)
        let bridgeView: UIView = bridgeViewController.view
        bridgeView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(bridgeView)
        NSLayoutConstraint.activate([
            bridgeView.topAnchor.constraint(equalTo: view.topAnchor),
            bridgeView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            bridgeView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bridgeView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])
        bridgeViewController.didMove(toParent: self)
        installSplash()
        installOfflineHandling()

        Self.allowProgrammaticFocus()
        guard let contentController = bridgeViewController.webView?.configuration.userContentController else { return }
        installSafeAreaStyles(contentController)
        installTopColorTracking(contentController)
        installKeyboardLift(contentController)
        installSplashHandoff(contentController)
    }

    // MARK: Focus

    /// WKWebView only shows the keyboard for a focus that comes from a touch on the page, so an
    /// input focused by script (`autoFocus` on the next onboarding step, after the native Continue
    /// tap) stays unfocused. Treat every focus as user-initiated, like Cordova's
    /// `KeyboardDisplayRequiresUserAction = false` does.
    private static let focusPatch: Void = {
        guard let contentView = NSClassFromString("WKContentView") else { return }
        let selector = sel_getUid("_elementDidFocus:userIsInteracting:blurPreviousNode:activityStateChanges:userObject:")
        guard let method = class_getInstanceMethod(contentView, selector) else { return }
        typealias Focus = @convention(c) (AnyObject, Selector, UnsafeRawPointer, Bool, Bool, UInt64, AnyObject?) -> Void
        let original = unsafeBitCast(method_getImplementation(method), to: Focus.self)
        let patched: @convention(block) (AnyObject, UnsafeRawPointer, Bool, Bool, UInt64, AnyObject?) -> Void = {
            original($0, selector, $1, true, $3, $4, $5)
        }
        method_setImplementation(method, imp_implementationWithBlock(patched))
    }()

    private static func allowProgrammaticFocus() { _ = focusPatch }

    // MARK: Offline

    private let pathMonitor = NWPathMonitor()
    private var isOnline = true
    private var loadingObservation: NSKeyValueObservation?
    private lazy var offlineScreen = OfflineScreenView { [weak self] in self?.retryLoad() }
    private lazy var offlineBanner = OfflineBannerView()

    /// The page comes from the server, so without a connection there is nothing to show:
    /// - The first load failed (offline at launch, server unreachable): a full-screen notice with
    ///   Try Again, which also retries by itself as soon as the connection is back.
    /// - The page is up and the connection drops: a small pill at the top until it's back
    ///   (the page's data refreshes itself on reconnect).
    private func installOfflineHandling() {
        guard let webView = bridgeViewController.webView else { return }
        loadingObservation = webView.observe(\.isLoading, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.updateOfflineUI() }
        }
        pathMonitor.pathUpdateHandler = { [weak self] path in
            DispatchQueue.main.async { self?.setOnline(path.status == .satisfied) }
        }
        pathMonitor.start(queue: DispatchQueue(label: "com.tabup.app.network-path"))
    }

    deinit {
        pathMonitor.cancel()
    }

    /// A page has been shown at least once (a failed first load leaves the history empty).
    private var hasPage: Bool { bridgeViewController.webView?.backForwardList.currentItem != nil }

    private func setOnline(_ online: Bool) {
        guard online != isOnline else { return }
        isOnline = online
        if online, offlineScreen.superview != nil { retryLoad() }
        updateOfflineUI()
        if hasPage {
            UIAccessibility.post(notification: .announcement, argument: online
                ? String(localized: "Back online")
                : String(localized: "No internet connection"))
        }
    }

    private func retryLoad() {
        guard let webView = bridgeViewController.webView, !webView.isLoading,
              let url = bridgeViewController.bridge?.config.appStartServerURL else { return }
        offlineScreen.isRetrying = true
        webView.load(URLRequest(url: url))
    }

    private func updateOfflineUI() {
        guard let webView = bridgeViewController.webView else { return }
        if hasPage {
            hideOfflineScreen()
        } else if !webView.isLoading {
            showOfflineScreen()
        }
        offlineScreen.isRetrying = webView.isLoading
        offlineScreen.isOnline = isOnline
        setBannerVisible(!isOnline && hasPage)
    }

    private func showOfflineScreen() {
        guard offlineScreen.superview == nil else { return }
        offlineScreen.frame = view.bounds
        offlineScreen.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        offlineScreen.alpha = 0
        view.addSubview(offlineScreen)
        UIView.animate(withDuration: 0.25) { self.offlineScreen.alpha = 1 }
    }

    private func hideOfflineScreen() {
        guard offlineScreen.superview != nil else { return }
        UIView.animate(withDuration: 0.25, animations: { self.offlineScreen.alpha = 0 }) { _ in
            if self.hasPage { self.offlineScreen.removeFromSuperview() }
        }
    }

    private func setBannerVisible(_ visible: Bool) {
        if visible, offlineBanner.superview == nil {
            offlineBanner.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(offlineBanner)
            NSLayoutConstraint.activate([
                offlineBanner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
                offlineBanner.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 6),
            ])
            offlineBanner.alpha = 0
            offlineBanner.transform = CGAffineTransform(translationX: 0, y: -12)
        }
        guard offlineBanner.superview != nil else { return }
        view.bringSubviewToFront(offlineBanner)
        UIView.animate(withDuration: 0.3, delay: 0, usingSpringWithDamping: 0.85, initialSpringVelocity: 0) {
            self.offlineBanner.alpha = visible ? 1 : 0
            self.offlineBanner.transform = visible ? .identity : CGAffineTransform(translationX: 0, y: -12)
        }
    }

    // MARK: Splash

    private static let splashMessage = "nativeShellSplash"
    private let splash = UIView()
    private let splashLogo = UIImageView(image: UIImage(named: "LaunchLogo"))

    /// Continues the launch screen (dark, logo centered) until the page is ready.
    private func installSplash() {
        splash.backgroundColor = view.backgroundColor
        splash.frame = view.bounds
        splash.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        splashLogo.bounds = CGRect(x: 0, y: 0, width: 64, height: 64)
        splashLogo.center = CGPoint(x: view.bounds.midX, y: view.bounds.midY)
        splashLogo.autoresizingMask = [.flexibleLeftMargin, .flexibleRightMargin, .flexibleTopMargin, .flexibleBottomMargin]
        splash.addSubview(splashLogo)
        view.addSubview(splash)
        // Never stay stuck on the splash.
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in self?.dismissSplash(to: nil) }
    }

    /// The page reports where the auth screen's logo settled (or nothing, e.g. when signed in).
    private func installSplashHandoff(_ contentController: WKUserContentController) {
        let source = """
        (() => {
          let loadedAt = 0, last = '', stable = 0;
          const check = () => {
            if (document.readyState === 'complete' && !loadedAt) loadedAt = Date.now();
            const logo = document.querySelector('.dark img[src*="tabup-logo"]');
            const r = logo && logo.complete && logo.getBoundingClientRect();
            if (r && r.width > 0 && getComputedStyle(logo).opacity === '1') {
              const key = [r.x, r.y, r.width].join();
              stable = key === last ? stable + 1 : 0;
              last = key;
              if (stable >= 3) return window.webkit.messageHandlers.\(Self.splashMessage).postMessage([r.x, r.y, r.width, r.height]);
            } else if (loadedAt && Date.now() - loadedAt > 2000) {
              return window.webkit.messageHandlers.\(Self.splashMessage).postMessage(null);
            }
            setTimeout(check, 50);
          };
          check();
        })();
        """
        contentController.add(WeakScriptMessageHandler(self), name: Self.splashMessage)
        contentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    }

    private var splashDismissing = false

    /// Slides the logo onto the page's own logo, then fades the splash to reveal the page under it.
    fileprivate func dismissSplash(to target: CGRect?) {
        guard splash.superview != nil, !splashDismissing else { return }
        splashDismissing = true
        let fade = {
            UIView.animate(withDuration: 0.25, animations: { self.splash.alpha = 0 }) { _ in self.splash.removeFromSuperview() }
        }
        guard let target else { return fade() }
        UIView.animate(withDuration: 0.55, delay: 0, usingSpringWithDamping: 1, initialSpringVelocity: 0, animations: {
            self.splashLogo.center = CGPoint(x: target.midX, y: target.midY)
            self.splashLogo.bounds.size = target.size
        }) { _ in fade() }
    }

    // MARK: Keyboard

    private static let focusMessage = "nativeShellFocus"
    /// Top of the keyboard in this view's coordinates while it's on screen.
    private var keyboardTop: CGFloat?

    /// When the keyboard opens, the drawer or bar (any fixed layer) holding the focused input slides
    /// up onto the keyboard, and an input on the page scrolls into view; the page itself never moves.
    private func installKeyboardLift(_ contentController: WKUserContentController) {
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardWillChangeFrame(_:)),
                                               name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardWillHide),
                                               name: UIResponder.keyboardWillHideNotification, object: nil)
        // Moving focus to another input while the keyboard stays up.
        let source = "document.addEventListener('focusin', () => window.webkit.messageHandlers.\(Self.focusMessage).postMessage(1), true);"
        contentController.add(WeakScriptMessageHandler(self), name: Self.focusMessage)
        contentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    }

    @objc private func keyboardWillChangeFrame(_ note: Notification) {
        guard let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
        let endFrame = view.convert(frame, from: nil)
        guard endFrame.minY < view.bounds.maxY else { return keyboardWillHide() }
        keyboardTop = endFrame.minY
        liftFocusedInput()
    }

    @objc private func keyboardWillHide() {
        keyboardTop = nil
        bridgeViewController.webView?.evaluateJavaScript(Self.liftScript + "(null, null)", completionHandler: nil)
    }

    fileprivate func focusDidChange() {
        if keyboardTop != nil { liftFocusedInput() }
    }

    private func liftFocusedInput() {
        guard let keyboardTop, let webView = bridgeViewController.webView else { return }
        let keyboardTopInPage = webView.convert(CGPoint(x: 0, y: keyboardTop), from: view).y
        // A native field (e.g. search) is drawn over its web placeholder; lift the placeholder's layer.
        // Identified by its slot id (the native field may still be catching up with a sliding
        // panel, so its position can miss the placeholder), with its center as a fallback.
        let field = firstResponder(in: bridgeViewController.view)
        let point = field.map { field -> String in
            let center = webView.convert(CGPoint(x: field.bounds.midX, y: field.bounds.midY), from: field)
            let id = (try? JSONSerialization.data(withJSONObject: [field.accessibilityIdentifier ?? ""]))
                .flatMap { String(data: $0, encoding: .utf8) }.map { String($0.dropFirst().dropLast()) } ?? "\"\""
            return "{ id: \(id), x: \(Double(center.x)), y: \(Double(center.y)) }"
        } ?? "null"
        let safeTop = Double(webView.safeAreaInsets.top)
        webView.evaluateJavaScript("window.__nativeSafeTop = \(safeTop);" + Self.liftScript + "(\(Double(keyboardTopInPage)), \(point))", completionHandler: nil)
    }

    /// Called with the keyboard top in CSS px (null when it hides) and, for a native field, its
    /// center. Drawers often focus while still sliding in, so a layer is measured where it comes to
    /// rest (offset*), not mid-animation. A layer too tall for the space left is capped so its header
    /// stays on screen, and its own scroll area brings the input into view.
    private static let liftScript = """
    ((keyboardTop, nativePoint) => {
      // Fits `layer` above the keyboard (or restores it when `keyboardTop` is null): its height is
      // capped to the space above the keyboard, then whatever still reaches below the keyboard is
      // slid up. A drawer (anchored to the bottom) ends up sitting on the keyboard; a full-screen
      // panel (the assistant) just ends at it, with its composer right above the keyboard.
      const slide = (layer, keyboardTop) => {
        const from = layer.style.translate || '0 0';
        layer.style.removeProperty('max-height');
        let to = '';
        if (keyboardTop != null) {
          // The layer's bottom padding (sized for the home indicator) may tuck under the keyboard:
          // only its content needs to clear it, by 16px.
          const box = layer.getBoundingClientRect();
          // Content = whole controls, innermost elements outside them (not a button's icon), and
          // cards (a border or fill) that don't just run to the layer's bottom edge.
          const control = 'button, input, textarea, select, a, [role="button"]';
          const isCard = (el) => {
            const s = getComputedStyle(el);
            return parseFloat(s.borderBottomWidth) > 0 || !['rgba(0, 0, 0, 0)', 'transparent'].includes(s.backgroundColor);
          };
          const contentBottom = Math.max(...Array.from(layer.querySelectorAll('*')).map((el) => {
            const r = el.getBoundingClientRect();
            if (r.height === 0 || r.bottom > box.bottom + 0.5) return box.top;
            const counts = el.matches(control) || (!el.children.length && !el.closest(control))
              || (r.bottom < box.bottom - 1 && isCard(el));
            return counts ? r.bottom : box.top;
          }), box.top);
          keyboardTop += Math.max(0, box.bottom - contentBottom - 16);
          // A full-screen panel (the assistant) keeps its background full-screen, under the
          // translucent keyboard, and stays put; only its content is capped to end at the keyboard.
          // Capping the panel itself would open a gap where the page behind shows through.
          if (layer.offsetTop === 0 && layer.offsetHeight >= window.innerHeight - 1) {
            // offsetTop (layout, not the on-screen rect): the panel may still be sliding in.
            for (const child of layer.children) {
              child.style.setProperty('max-height', `${keyboardTop - child.offsetTop}px`, 'important');
              window.__nativeShellCapped.push(child);
            }
            if (layer.style.translate) layer.style.translate = '';
            return keyboardTop;
          }
          // Never rise past the top safe area (status bar); full-screen layers (top 0) pad for it themselves.
          const topLimit = layer.offsetTop === 0 ? 0 : Math.max(Math.min(layer.offsetTop, 16), window.__nativeSafeTop || 0);
          layer.style.setProperty('max-height', `${keyboardTop - topLimit}px`, 'important');
          const lift = layer.offsetTop + layer.offsetHeight - keyboardTop;
          if (lift > 0) to = `0 ${-lift}px`;
        }
        if (layer.style.translate !== to) {
          layer.style.translate = to;
          layer.animate([{ translate: from }, { translate: to || '0 0' }], { duration: 250, easing: 'ease-out' });
        }
        return keyboardTop;
      };
      let focused = null;
      if (keyboardTop != null && nativePoint) {
        const byId = nativePoint.id && window.__nativeChrome && window.__nativeChrome.wrapperFor
          ? window.__nativeChrome.wrapperFor(nativePoint.id) : null;
        focused = byId || Array.from(document.querySelectorAll('span.contents[inert]')).find((w) => Array.from(w.children).some((c) => {
          const r = c.getBoundingClientRect();
          return nativePoint.x >= r.left && nativePoint.x <= r.right && nativePoint.y >= r.top && nativePoint.y <= r.bottom;
        })) || null;
      } else if (keyboardTop != null) {
        const el = document.activeElement;
        if (el && el !== document.body && el.matches('input, textarea, select, [contenteditable]')) focused = el;
      }
      let layer = focused;
      while (layer && layer !== document.body && getComputedStyle(layer).position !== 'fixed') layer = layer.parentElement;
      if (layer === document.body) layer = null;
      const previous = window.__nativeShellLifted;
      if (previous && previous !== layer) slide(previous, null);
      window.__nativeShellLifted = layer;
      (window.__nativeShellCapped || []).forEach((el) => el.style.removeProperty('max-height'));
      window.__nativeShellCapped = [];
      // Bars pinned to the screen bottom inside the layer (a form's Continue footer) sit on the keyboard.
      const bars = !focused || !layer ? [] : Array.from(layer.querySelectorAll('*')).filter((el) =>
        getComputedStyle(el).position === 'fixed' && el.offsetHeight > 0 && el.offsetTop + el.offsetHeight >= window.innerHeight - 1);
      (window.__nativeShellRaised || []).filter((el) => !bars.includes(el)).forEach((el) => slide(el, null));
      window.__nativeShellRaised = bars;
      if (!focused) return;
      bars.forEach((bar) => slide(bar, keyboardTop));
      if (layer) keyboardTop = slide(layer, keyboardTop);
      // Wrappers inside the layer that pin their own inline height (the assistant panel sizes itself
      // to the visual viewport, which doesn't shrink here) get the same cap, so their bottom content
      // (the composer) isn't clipped below the keyboard.
      if (layer && keyboardTop != null) {
        for (let el = focused.parentElement; el && el !== layer; el = el.parentElement) {
          if (!el.style.height || window.__nativeShellCapped.includes(el)) continue;
          el.style.setProperty('max-height', `${keyboardTop - el.getBoundingClientRect().top}px`, 'important');
          window.__nativeShellCapped.push(el);
        }
      }
      if (!nativePoint) setTimeout(() => focused.scrollIntoView({ block: 'nearest' }), 260);
    })
    """

    private func firstResponder(in root: UIView) -> UIView? {
        if root.isFirstResponder, root is UITextField || root is UITextView { return root }
        for subview in root.subviews {
            if let found = firstResponder(in: subview) { return found }
        }
        return nil
    }

    // MARK: Page styles

    private func installSafeAreaStyles(_ contentController: WKUserContentController) {
        // `--safe-bottom`: the page reaches the bottom edge (Capacitor `contentInset: 'never'`).
        // The web app only enables its home-indicator clearance under
        // `@media (display-mode: standalone)`, which never matches in a WKWebView.
        let css = """
        :root { --safe-bottom: max(calc(env(safe-area-inset-bottom, 0px) - 1.25rem), 0px) !important; }
        :root[data-keyboard-open='true'] { --safe-bottom: 0px !important; }
        """
        let source = """
        (() => {
          const style = document.createElement('style');
          style.id = 'native-shell-safe-area';
          style.textContent = `\(css)`;
          (document.head || document.documentElement).appendChild(style);
        })();
        """
        contentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    }

    // MARK: Status bar appearance

    /// Reports the color drawn under the status bar (translucent layers such as a sheet's
    /// dimmed backdrop are blended in). Colors go through a 1x1 canvas so oklch() arrives as RGB.
    private func installTopColorTracking(_ contentController: WKUserContentController) {
        let source = """
        (() => {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 1;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          const cache = new Map();
          const toRGBA = (color) => {
            let rgba = cache.get(color);
            if (!rgba) {
              ctx.clearRect(0, 0, 1, 1);
              ctx.fillStyle = '#000';
              ctx.fillStyle = color;
              ctx.fillRect(0, 0, 1, 1);
              rgba = Array.from(ctx.getImageData(0, 0, 1, 1).data);
              if (cache.size > 64) cache.clear();
              cache.set(color, rgba);
            }
            return rgba;
          };
          // Hit testing skips `pointer-events: none` layers (e.g. the auth backdrop), which still
          // paint. Seeing them means enabling a `*` rule, which restyles the whole page, so that
          // full pass only runs once the page is idle. It remembers which layers only it found and
          // where they sat in the stack; the cheap per-frame pass puts them back in.
          const hittable = new CSSStyleSheet();
          hittable.replaceSync('* { pointer-events: auto !important; }');
          hittable.disabled = true;
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, hittable];
          let passthrough = []; // [{ el, anchor }]: anchor = the hittable layer right below el
          const covers = (el, x, y) => {
            const r = el.getBoundingClientRect();
            return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
          };
          const topStack = (full) => {
            const x = window.innerWidth / 2, y = 1;
            const stack = document.elementsFromPoint(x, y);
            if (full) {
              hittable.disabled = false;
              let all;
              try { all = document.elementsFromPoint(x, y); } finally { hittable.disabled = true; }
              passthrough = all.filter((el) => !stack.includes(el)).map((el) => ({
                el, anchor: all.slice(all.indexOf(el) + 1).find((below) => stack.includes(below)) || null,
              }));
              return all;
            }
            for (const { el, anchor } of passthrough) {
              if (!el.isConnected || stack.includes(el) || !covers(el, x, y)) continue;
              const i = anchor ? stack.indexOf(anchor) : -1;
              stack.splice(i >= 0 ? i : stack.length, 0, el);
            }
            return stack;
          };
          const topColor = (full) => {
            let r = 0, g = 0, b = 0, remaining = 1;
            const layers = topStack(full);
            layers.push(document.documentElement);
            for (const el of layers) {
              const s = getComputedStyle(el);
              const c = toRGBA(s.backgroundColor);
              const a = (c[3] / 255) * parseFloat(s.opacity || '1');
              if (a <= 0) continue;
              r += remaining * a * c[0]; g += remaining * a * c[1]; b += remaining * a * c[2];
              remaining *= 1 - a;
              if (remaining < 0.02) break;
            }
            if (remaining >= 0.98) return null;
            const k = 1 / (1 - remaining);
            return [Math.round(r * k), Math.round(g * k), Math.round(b * k)];
          };
          // Sampled every frame while the page is changing (transitions, animations, DOM
          // updates, scrolling) so the band follows the page frame by frame, then idles.
          let last = '';
          let idleFrames = 0;
          let running = false;
          const report = (full) => {
            const rgb = topColor(full);
            // App theme: `html.dark`, or a screen that forces dark (e.g. the logged-out shell).
            // `.dark` is an ancestor class, so the hittable element under the center finds it too.
            const center = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
            const dark = document.documentElement.classList.contains('dark') || !!(center && center.closest('.dark'));
            const key = rgb ? rgb.join(',') + (dark ? 'd' : 'l') : '';
            if (rgb && key !== last) {
              last = key;
              idleFrames = 0;
              window.webkit.messageHandlers.\(Self.topColorMessage).postMessage({ rgb, dark });
            } else {
              idleFrames++;
            }
          };
          const frame = () => {
            report(false);
            if (idleFrames < 30) return requestAnimationFrame(frame);
            running = false;
            // Settled: one full pass picks up (or drops) pointer-events: none layers.
            report(true);
          };
          const wake = () => {
            idleFrames = 0;
            if (!running) { running = true; requestAnimationFrame(frame); }
          };
          new MutationObserver(wake).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'data-state', 'open'] });
          ['transitionstart', 'transitionrun', 'animationstart', 'scroll', 'resize', 'pointerdown', 'pointerup'].forEach((type) =>
            window.addEventListener(type, wake, { capture: true, passive: true }));
          setInterval(() => { if (!running) report(true); }, 500);
          wake();
        })();
        """
        contentController.add(WeakScriptMessageHandler(self), name: Self.topColorMessage)
        contentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    }

    fileprivate func applyTopColor(red: CGFloat, green: CGFloat, blue: CGFloat, darkTheme: Bool) {
        // Shows through only while the page is loading or overscrolled.
        view.backgroundColor = UIColor(red: red / 255, green: green / 255, blue: blue / 255, alpha: 1)

        // Relative luminance decides whether dark or light status bar text stays legible.
        let luminance = 0.2126 * red / 255 + 0.7152 * green / 255 + 0.0722 * blue / 255
        let isLight = luminance > 0.5
        let style: UIStatusBarStyle = isLight ? .darkContent : .lightContent
        if style != statusBarStyle {
            statusBarStyle = style
            UIView.animate(withDuration: 0.2) { self.setNeedsStatusBarAppearanceUpdate() }
        }

        // The web app picks its own theme (`html.dark`, independent of the system setting),
        // so native chrome (glass buttons, text fields) follows that theme. Not the band color:
        // a sheet's dimmed backdrop darkens the band without the app switching to dark mode.
        let interfaceStyle: UIUserInterfaceStyle = darkTheme ? .dark : .light
        if view.overrideUserInterfaceStyle != interfaceStyle {
            view.overrideUserInterfaceStyle = interfaceStyle
        }
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { statusBarStyle }
    override var childForStatusBarHidden: UIViewController? { bridgeViewController }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { bridgeViewController.supportedInterfaceOrientations }
}

/// Capacitor's bridge with the web view allowed to render at the display's full refresh rate.
///
/// WebKit holds page rendering (requestAnimationFrame, CSS / Web Animations, JS-driven updates) to
/// ~60fps by default even on 120Hz ProMotion screens; only scrolling runs faster. There is no public
/// API for this, so the two WebKit feature flags are flipped through `WKPreferences`' feature list
/// (`_features` / `_setEnabled:forFeature:`), checked at runtime so a WebKit without them is a no-op.
/// The system still lowers the rate when it must (Low Power Mode, thermal pressure).
final class HighFrameRateBridgeViewController: CAPBridgeViewController {
    override func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let configuration = super.webViewConfiguration(for: instanceConfiguration)
        Self.setFeature("PreferPageRenderingUpdatesNear60FPSEnabled", enabled: false, in: configuration.preferences)
        Self.setFeature("ThreadedTimeBasedAnimationsAtHighFrameRateEnabled", enabled: true, in: configuration.preferences)
        return configuration
    }

    private static func setFeature(_ key: String, enabled: Bool, in preferences: WKPreferences) {
        let listSelector = NSSelectorFromString("_features")
        let setSelector = NSSelectorFromString("_setEnabled:forFeature:")
        guard WKPreferences.responds(to: listSelector), preferences.responds(to: setSelector),
              let features = WKPreferences.perform(listSelector)?.takeUnretainedValue() as? [NSObject],
              let feature = features.first(where: { ($0.value(forKey: "key") as? String) == key }) else { return }
        typealias SetEnabled = @convention(c) (AnyObject, Selector, Bool, AnyObject) -> Void
        unsafeBitCast(preferences.method(for: setSelector), to: SetEnabled.self)(preferences, setSelector, enabled, feature)
    }
}

/// `WKUserContentController` retains its handlers; this breaks the cycle with the view controller.
private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    private weak var owner: SafeAreaContainerViewController?

    init(_ owner: SafeAreaContainerViewController) { self.owner = owner }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "nativeShellFocus" { return owner?.focusDidChange() ?? () }
        if message.name == "nativeShellSplash" {
            let r = (message.body as? [NSNumber])?.map { CGFloat($0.doubleValue) }
            return owner?.dismissSplash(to: r.map { CGRect(x: $0[0], y: $0[1], width: $0[2], height: $0[3]) }) ?? ()
        }
        guard let body = message.body as? [String: Any],
              let rgb = body["rgb"] as? [NSNumber], rgb.count == 3 else { return }
        owner?.applyTopColor(
            red: CGFloat(rgb[0].doubleValue),
            green: CGFloat(rgb[1].doubleValue),
            blue: CGFloat(rgb[2].doubleValue),
            darkTheme: (body["dark"] as? Bool) ?? false
        )
    }
}

/// Shown when the page couldn't load at all: the launch screen's look, with a way to retry.
private final class OfflineScreenView: UIView {
    var isOnline = true { didSet { if isOnline != oldValue { updateText() } } }
    var isRetrying = false { didSet { if isRetrying != oldValue { updateButton() } } }

    private let onRetry: () -> Void
    private let icon = UIImageView()
    private let titleLabel = UILabel()
    private let messageLabel = UILabel()
    private let retryButton = UIButton(type: .system)

    init(onRetry: @escaping () -> Void) {
        self.onRetry = onRetry
        super.init(frame: .zero)
        overrideUserInterfaceStyle = .dark
        backgroundColor = UIColor(red: 10 / 255, green: 10 / 255, blue: 10 / 255, alpha: 1)

        icon.image = UIImage(systemName: "wifi.slash", withConfiguration: UIImage.SymbolConfiguration(pointSize: 44, weight: .regular))
        icon.tintColor = .secondaryLabel
        icon.contentMode = .scaleAspectFit

        titleLabel.font = UIFontMetrics(forTextStyle: .title2).scaledFont(for: .systemFont(ofSize: 22, weight: .semibold))
        titleLabel.adjustsFontForContentSizeCategory = true
        titleLabel.textColor = .label
        titleLabel.textAlignment = .center
        titleLabel.numberOfLines = 0

        messageLabel.font = .preferredFont(forTextStyle: .body)
        messageLabel.adjustsFontForContentSizeCategory = true
        messageLabel.textColor = .secondaryLabel
        messageLabel.textAlignment = .center
        messageLabel.numberOfLines = 0

        retryButton.addAction(UIAction { [weak self] _ in
            guard let self, !self.isRetrying else { return }
            self.onRetry()
        }, for: .touchUpInside)

        let stack = UIStackView(arrangedSubviews: [icon, titleLabel, messageLabel, retryButton])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 12
        stack.setCustomSpacing(20, after: icon)
        stack.setCustomSpacing(28, after: messageLabel)
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: readableContentGuide.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(equalTo: readableContentGuide.trailingAnchor, constant: -24),
            retryButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 48),
            retryButton.widthAnchor.constraint(greaterThanOrEqualToConstant: 160),
        ])
        updateText()
        updateButton()
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    private func updateText() {
        titleLabel.text = isOnline
            ? String(localized: "Can't reach Tab Up")
            : String(localized: "You're offline")
        messageLabel.text = isOnline
            ? String(localized: "Something went wrong while loading. Try again in a moment.")
            : String(localized: "Check your internet connection. Tab Up will load as soon as you're back online.")
        accessibilityElements = [icon, titleLabel, messageLabel, retryButton]
    }

    private func updateButton() {
        var config: UIButton.Configuration
        if #available(iOS 26.0, *) {
            config = .prominentGlass()
        } else {
            config = .filled()
        }
        config.cornerStyle = .capsule
        config.baseForegroundColor = .black
        config.baseBackgroundColor = .white
        config.title = isRetrying ? String(localized: "Connecting…") : String(localized: "Try Again")
        config.showsActivityIndicator = isRetrying
        config.imagePadding = 8
        config.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 24, bottom: 12, trailing: 24)
        config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer {
            var attributes = $0
            attributes.font = UIFont.preferredFont(forTextStyle: .headline)
            return attributes
        }
        retryButton.configuration = config
    }
}

/// "No internet connection" pill at the top while the page is up but the connection is gone.
private final class OfflineBannerView: UIView {
    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        let background: UIVisualEffectView
        if #available(iOS 26.0, *) {
            background = UIVisualEffectView(effect: UIGlassEffect())
        } else {
            background = UIVisualEffectView(effect: UIBlurEffect(style: .systemChromeMaterial))
        }
        background.layer.cornerCurve = .continuous
        background.clipsToBounds = true
        background.translatesAutoresizingMaskIntoConstraints = false
        addSubview(background)

        let icon = UIImageView(image: UIImage(systemName: "wifi.slash", withConfiguration: UIImage.SymbolConfiguration(textStyle: .footnote, scale: .medium)))
        icon.tintColor = .label
        let label = UILabel()
        label.text = String(localized: "No internet connection")
        label.font = UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .systemFont(ofSize: 13, weight: .semibold))
        label.adjustsFontForContentSizeCategory = true
        label.textColor = .label
        let row = UIStackView(arrangedSubviews: [icon, label])
        row.spacing = 6
        row.alignment = .center
        row.translatesAutoresizingMaskIntoConstraints = false
        background.contentView.addSubview(row)

        NSLayoutConstraint.activate([
            background.topAnchor.constraint(equalTo: topAnchor),
            background.bottomAnchor.constraint(equalTo: bottomAnchor),
            background.leadingAnchor.constraint(equalTo: leadingAnchor),
            background.trailingAnchor.constraint(equalTo: trailingAnchor),
            row.topAnchor.constraint(equalTo: background.contentView.topAnchor, constant: 8),
            row.bottomAnchor.constraint(equalTo: background.contentView.bottomAnchor, constant: -8),
            row.leadingAnchor.constraint(equalTo: background.contentView.leadingAnchor, constant: 14),
            row.trailingAnchor.constraint(equalTo: background.contentView.trailingAnchor, constant: -14),
        ])
        isAccessibilityElement = true
        accessibilityLabel = label.text
        accessibilityTraits = .staticText
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func layoutSubviews() {
        super.layoutSubviews()
        subviews.first?.layer.cornerRadius = bounds.height / 2
    }
}
