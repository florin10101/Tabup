import Foundation
import UIKit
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

    private var launcherView: UIView?
    private var currentAddLabel: String = "Add expense"
    private var backgroundedAt: Date?
    private var splashHidden = false
    private var installedUserScripts = Set<String>()
    private let longBackground: TimeInterval = 6 * 60 * 60

    private var supportsGlass: Bool {
        if #available(iOS 26.0, *) {
            return true
        }
        return false
    }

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

        // Shell script (splash + focus helper) on every iOS version.
        // Launcher hide/observe + glass UI only on iOS 26+.
        queueInjectedScript(path: "tabup-shell-inject.js")
        if supportsGlass {
            queueInjectedScript(path: "tabup-launcher-inject.js")
        }
        DispatchQueue.main.async { [weak self] in
            self?.installUserScriptIfNeeded(path: "tabup-shell-inject.js")
            if self?.supportsGlass == true {
                self?.installUserScriptIfNeeded(path: "tabup-launcher-inject.js")
                self?.attachLauncher()
            }
        }
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc func setVisibility(_ call: CAPPluginCall) {
        let camera = call.getBool("camera") ?? false
        let add = call.getBool("add") ?? false
        let search = call.getBool("search") ?? false
        let ask = call.getBool("ask") ?? false
        let addLabel = call.getString("addLabel")
        if let addLabel, !addLabel.isEmpty {
            currentAddLabel = addLabel
        }

        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            if #available(iOS 26.0, *) {
                (self.launcherView as? LiquidGlassLauncherView)?.setVisibility(
                    camera: camera,
                    add: add,
                    addLabel: addLabel,
                    search: search,
                    ask: ask
                )
            }
        }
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

    private func attachLauncher() {
        guard #available(iOS 26.0, *) else { return }
        guard launcherView == nil else { return }
        guard let host = bridge?.viewController?.view else { return }

        let launcher = LiquidGlassLauncherView()
        launcher.translatesAutoresizingMaskIntoConstraints = false
        launcher.onAction = { [weak self] action in
            self?.forwardClick(action: action)
        }
        host.addSubview(launcher)
        NSLayoutConstraint.activate([
            launcher.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            launcher.trailingAnchor.constraint(equalTo: host.trailingAnchor),
            launcher.topAnchor.constraint(equalTo: host.topAnchor),
            launcher.bottomAnchor.constraint(equalTo: host.bottomAnchor),
        ])
        launcherView = launcher
    }

    private func forwardClick(action: String) {
        let escapedLabel = currentAddLabel
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "'", with: "\\'")
        let js =
            "window.__tabUpClickLauncher && window.__tabUpClickLauncher('\(action)', '\(escapedLabel)');"
        bridge?.eval(js: js)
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
