import Foundation
import Capacitor
import WebKit

@objc(LiquidGlassPlugin)
public class LiquidGlassPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LiquidGlassPlugin"
    public let jsName = "LiquidGlass"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setVisibility", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pageReady", returnType: CAPPluginReturnPromise),
    ]

    private var backgroundedAt: Date?
    private var splashHidden = false
    private var installedUserScripts = Set<String>()
    private let longBackground: TimeInterval = 6 * 60 * 60

    public override func load() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appDidEnterBackground),
            name: UIApplication.didEnterBackgroundNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appWillEnterForeground),
            name: UIApplication.willEnterForegroundNotification,
            object: nil
        )

        // Shell script (splash, status bar, keyboard, safe-area) on every iOS
        // version. The floating launcher is drawn by NativeChrome on iOS 26,
        // so the DOM-scraping launcher script is no longer injected.
        queueInjectedScript(path: "tabup-shell-inject.js")
        DispatchQueue.main.async { [weak self] in
            self?.installUserScriptIfNeeded(path: "tabup-shell-inject.js")
        }
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    /// Kept so an older injected script cannot reject. The launcher overlay is
    /// no longer attached; NativeChrome draws those buttons from slots.
    @objc func setVisibility(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func pageReady(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.hideSplashIfNeeded()
        }
        call.resolve()
    }

    private func queueInjectedScript(path: String) {
        bridge?.injectScriptBeforeLoad?(path: path)
    }

    private func installUserScriptIfNeeded(path: String) {
        guard !installedUserScripts.contains(path) else { return }
        guard let controller = bridge?.webView?.configuration.userContentController else { return }
        guard let source = loadInjectedScriptSource(path: path) else { return }
        let script = WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        controller.addUserScript(script)
        installedUserScripts.insert(path)
    }

    private func loadInjectedScriptSource(path: String) -> String? {
        let name = (path as NSString).deletingPathExtension
        let ext = (path as NSString).pathExtension
        var candidates: [URL?] = [
            Bundle.main.url(forResource: name, withExtension: ext),
            Bundle.main.url(forResource: name, withExtension: ext, subdirectory: "public"),
        ]
        if let pluginBundle = Bundle(for: LiquidGlassPlugin.self)
            .url(forResource: "TabupLiquidGlass", withExtension: "bundle")
            .flatMap({ Bundle(url: $0) })
        {
            candidates.append(pluginBundle.url(forResource: name, withExtension: ext))
        }
        #if SWIFT_PACKAGE
        candidates.append(Bundle.module.url(forResource: name, withExtension: ext))
        #endif
        for url in candidates {
            if let url, let source = try? String(contentsOf: url, encoding: .utf8) {
                return source
            }
        }
        return nil
    }

    private func hideSplashIfNeeded() {
        guard !splashHidden else { return }
        splashHidden = true
        bridge?.eval(js: "window.Capacitor?.Plugins?.SplashScreen?.hide?.();")
    }

    @objc private func appDidEnterBackground() {
        backgroundedAt = Date()
    }

    @objc private func appWillEnterForeground() {
        guard let backgroundedAt else { return }
        let elapsed = Date().timeIntervalSince(backgroundedAt)
        self.backgroundedAt = nil
        guard elapsed >= longBackground else {
            // Do not reload on ordinary resume; that would wipe open forms.
            return
        }

        bridge?.eval(js: """
            (function(){
              try {
                if (window.__tabUpHasFocusedInput && window.__tabUpHasFocusedInput()) return;
                location.reload();
              } catch (e) {}
            })();
            """)
    }
}
