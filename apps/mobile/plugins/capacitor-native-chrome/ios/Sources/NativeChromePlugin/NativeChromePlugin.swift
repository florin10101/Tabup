import Capacitor
import PhotosUI
import UIKit
import UIKit.UIGestureRecognizerSubclass
import UniformTypeIdentifiers
import WebKit

/// JS name "NativeChrome" must match `registerPlugin("NativeChrome")` in lib/native/bridge.ts.
@objc(NativeChromePlugin)
public class NativeChromePlugin: CAPPlugin, CAPBridgedPlugin, UIGestureRecognizerDelegate {
    public let identifier = "NativeChromePlugin"
    public let jsName = "NativeChrome"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "layout", returnType: CAPPluginReturnPromise),
    ]

    private var overlay: ChromeOverlayView?
    /// Slots whose web handler opens a file picker: native shows the picker menu itself, anchored
    /// to the button (WebKit would anchor its own menu at the page's last touch).
    private static let fileMenuSlots: Set<String> = ["assistant.attach"]
    private lazy var filePicker = FilePickerMenu { [weak self] in self?.bridge?.viewController } deliver: { [weak self] id, files in
        self?.deliver(files, to: id)
    }

    /// Hands picked files to the page's file input, as if picked there.
    private func deliver(_ files: [FilePickerMenu.PickedFile], to id: String) {
        let payload = files.map { ["name": $0.name, "type": $0.type, "data": $0.data.base64EncodedString()] }
        guard !payload.isEmpty,
              let data = try? JSONSerialization.data(withJSONObject: [id, payload]),
              let json = String(data: data, encoding: .utf8) else { return }
        bridge?.webView?.evaluateJavaScript("window.__nativeChrome && window.__nativeChrome.deliverFiles(...\(json));", completionHandler: nil)
    }
    /// Whether the field being edited has something to send (an empty Send key press does nothing).
    private static func hasTypedText(in view: UIView) -> Bool {
        if view.isFirstResponder {
            let text = (view as? UITextView)?.text ?? (view as? UITextField)?.text ?? ""
            return !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
        return view.subviews.contains { hasTypedText(in: $0) }
    }

    private var pendingSlots: [SlotDescriptor] = []
    private var pendingGeometry: (items: [SlotGeometry], scroll: CGPoint)?

    override public func load() {
        DispatchQueue.main.async { [weak self] in
            self?.installTracker()
            self?.installOverlay()
        }
    }

    /// Injects the placeholder tracker into every page load, and into the page
    /// that may already be loading.
    private func installTracker() {
        guard let webView = bridge?.webView else { return }
        let contentController = webView.configuration.userContentController
        // Layout reports arrive on the main thread with no reply, one hop shorter than a plugin call.
        contentController.removeScriptMessageHandler(forName: ChromeTracker.layoutMessage)
        contentController.add(LayoutMessageHandler(self), name: ChromeTracker.layoutMessage)
        let script = WKUserScript(source: ChromeTracker.source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        contentController.addUserScript(script)
        webView.evaluateJavaScript(ChromeTracker.source, completionHandler: nil)
    }

    // MARK: Swipe back

    /// Snapshot of the screen as it was at the last touch-down: the screen you were on just before a
    /// tap navigated somewhere, so it can sit under the page while you swipe back to it.
    private var touchSnapshot: UIView?
    /// Screens with a header back button that were reached in turn, each with what was on screen
    /// before it (shown under the page while swiping back from it).
    private var backStack: [(key: String, under: UIView?)] = []
    private var lastBackKey: String?
    /// The swipe in progress (or settling): underlay = previous screen + dimming.
    private var swipe: (underlay: UIView, dim: UIView)?
    private var swipeSettling = false
    /// Last distance / speed seen while the finger moved. A flick that lifts mid-motion can end up
    /// cancelled (the web view's own touch handling) rather than ended, and the speed reported at
    /// lift-off isn't reliable, so the decision uses these.
    private var edgeSwipe: (distance: CGFloat, velocity: CGFloat) = (0, 0)

    /// A swipe in from the left edge drags the page away like a navigation pop, wherever a header back
    /// button is shown. On the host view (above the web view and the overlay) so it sees touches on both.
    private func installBackGesture(on host: UIView) {
        let edgePan = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(handleEdgePan(_:)))
        edgePan.edges = .left
        edgePan.delegate = self
        host.addGestureRecognizer(edgePan)

        let touchDown = TouchDownObserver()
        touchDown.onTouchDown = { [weak self, weak host] in
            guard let self, let host, self.swipe == nil else { return }
            self.touchSnapshot = host.snapshotView(afterScreenUpdates: false)
        }
        host.addGestureRecognizer(touchDown)
    }

    /// Follows which back-button screen is showing, to know what's under each one.
    private func trackBackScreen() {
        let key = overlay?.backScreenKey
        let previous = lastBackKey
        guard key != previous else { return }
        lastBackKey = key
        guard let key else { return }
        if let index = backStack.firstIndex(where: { $0.key == key }) {
            // Went back to a screen already in the stack.
            backStack.removeSubrange((index + 1)...)
        } else {
            // From a screen without a back button: a fresh stack.
            if previous == nil { backStack.removeAll() }
            backStack.append((key, touchSnapshot))
            if backStack.count > 8 { backStack.removeFirst() }
        }
    }

    @objc private func handleEdgePan(_ gesture: UIScreenEdgePanGestureRecognizer) {
        guard let host = gesture.view, let container = host.superview else { return }
        let width = host.bounds.width
        switch gesture.state {
        case .began:
            edgeSwipe = (0, 0)
            beginSwipe(host: host, in: container)
            fallthrough
        case .changed:
            edgeSwipe = (gesture.translation(in: container).x, gesture.velocity(in: container).x)
            setSwipeProgress(max(0, min(edgeSwipe.distance, width)), host: host)
        case .ended, .cancelled, .failed:
            let (distance, velocity) = edgeSwipe
            edgeSwipe = (0, 0)
            // Like the system back swipe: far enough (and not flicked back), or flicked to the right.
            let commit = (distance > width * 0.3 && velocity > -200) || (distance > 24 && velocity > 600)
            if commit && overlay?.activeBackButtonID != nil {
                finishSwipe(host: host, velocity: velocity)
            } else {
                cancelSwipe(host: host, velocity: velocity)
            }
        default:
            break
        }
    }

    private func beginSwipe(host: UIView, in container: UIView) {
        swipe?.underlay.removeFromSuperview()
        host.layer.removeAllAnimations()
        overlay?.endEditing(true)

        let underlay = UIView(frame: host.frame)
        underlay.backgroundColor = .systemBackground
        underlay.isUserInteractionEnabled = false
        underlay.clipsToBounds = true
        if let key = lastBackKey, let under = backStack.last(where: { $0.key == key })?.under {
            under.frame = underlay.bounds
            under.transform = .identity
            underlay.addSubview(under)
        }
        let dim = UIView(frame: underlay.bounds)
        dim.backgroundColor = UIColor.black.withAlphaComponent(0.1)
        underlay.addSubview(dim)
        container.insertSubview(underlay, belowSubview: host)
        swipe = (underlay, dim)
        swipeSettling = false

        host.layer.shadowColor = UIColor.black.cgColor
        host.layer.shadowOpacity = 0.2
        host.layer.shadowRadius = 10
        host.layer.shadowOffset = .zero
        host.layer.shadowPath = UIBezierPath(rect: CGRect(x: 0, y: 0, width: 8, height: host.bounds.height)).cgPath
    }

    /// `x` = how far the page has moved right. The screen underneath slides in from a little to the
    /// left (parallax) and brightens, as in a navigation pop.
    private func setSwipeProgress(_ x: CGFloat, host: UIView) {
        guard let swipe else { return }
        let width = max(host.bounds.width, 1)
        let progress = x / width
        host.transform = CGAffineTransform(translationX: x, y: 0)
        swipe.underlay.transform = CGAffineTransform(translationX: -0.3 * width * (1 - progress), y: 0)
        swipe.dim.alpha = 1 - progress
    }

    private func finishSwipe(host: UIView, velocity: CGFloat) {
        let width = host.bounds.width
        let remaining = max(width - host.transform.tx, 1)
        swipeSettling = true
        let animator = UIViewPropertyAnimator(
            duration: 0.3,
            timingParameters: UISpringTimingParameters(
                dampingRatio: 1, initialVelocity: CGVector(dx: max(velocity, 0) / remaining, dy: 0)))
        animator.addAnimations { self.setSwipeProgress(width, host: host) }
        animator.addCompletion { [weak self] _ in
            guard let self, let swipe = self.swipe else { return }
            // The snapshot of the previous screen covers the page while the web navigates back,
            // so the page can return to place underneath it.
            swipe.underlay.superview?.bringSubviewToFront(swipe.underlay)
            self.resetHost(host)
            let before = self.lastBackKey
            self.overlay?.performBack(haptic: false)
            self.revealAfterBack(from: before, started: CACurrentMediaTime())
        }
        animator.startAnimation()
    }

    /// Fades out the snapshot once the page has drawn the previous screen (back key changed, then a
    /// moment to paint), or after a time limit.
    private func revealAfterBack(from key: String?, started: CFTimeInterval) {
        let changed = lastBackKey != key
        let waited = CACurrentMediaTime() - started
        if !changed && waited < 0.8 {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.0 / 60) { [weak self] in
                self?.revealAfterBack(from: key, started: started)
            }
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + (changed ? 0.15 : 0)) { [weak self] in
            guard let self, let swipe = self.swipe else { return }
            UIView.animate(withDuration: 0.15, animations: { swipe.underlay.alpha = 0 }) { _ in
                swipe.underlay.removeFromSuperview()
                if self.swipe?.underlay === swipe.underlay { self.swipe = nil }
                self.swipeSettling = false
            }
        }
    }

    private func cancelSwipe(host: UIView, velocity: CGFloat) {
        swipeSettling = true
        let animator = UIViewPropertyAnimator(
            duration: 0.3,
            timingParameters: UISpringTimingParameters(
                dampingRatio: 1, initialVelocity: CGVector(dx: -min(velocity, 0) / max(host.transform.tx, 1), dy: 0)))
        animator.addAnimations { self.setSwipeProgress(0, host: host) }
        animator.addCompletion { [weak self] _ in
            guard let self else { return }
            self.resetHost(host)
            self.swipe?.underlay.removeFromSuperview()
            self.swipe = nil
            self.swipeSettling = false
        }
        animator.startAnimation()
    }

    private func resetHost(_ host: UIView) {
        host.transform = .identity
        host.layer.shadowOpacity = 0
        host.layer.shadowPath = nil
    }

    /// Only starts where there is a back button to act on, and not while a swipe is still settling.
    public func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        guard gestureRecognizer is UIScreenEdgePanGestureRecognizer else { return true }
        return !swipeSettling && overlay?.activeBackButtonID != nil
    }

    /// The page keeps its own touches (e.g. a vertical scroll that started at the edge).
    public func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                                  shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
        true
    }

    /// `{ items, scrollX, scrollY }` from the tracker, already on the main thread.
    fileprivate func receiveLayout(_ body: Any) {
        guard let body = body as? [String: Any] else { return }
        let items = (body["items"] as? [[String: Any]] ?? []).compactMap { SlotGeometry($0) }
        let scroll = CGPoint(x: (body["scrollX"] as? NSNumber)?.doubleValue ?? 0,
                             y: (body["scrollY"] as? NSNumber)?.doubleValue ?? 0)
        pendingGeometry = (items, scroll)
        applyGeometry(items, scroll: scroll)
    }

    private func pushSlotsToTracker(_ slots: [SlotDescriptor]) {
        guard let call = ChromeTracker.setSlotsCall(slots) else { return }
        bridge?.webView?.evaluateJavaScript(call, completionHandler: nil)
    }

    @objc func update(_ call: CAPPluginCall) {
        let raw = call.getArray("slots", JSObject.self) ?? []
        let slots = raw.compactMap { SlotDescriptor($0) }.filter { !Self.isOmitted($0) }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.pendingSlots = slots
            self.overlay?.apply(slots)
            self.trackBackScreen()
            self.pushSlotsToTracker(slots)
            call.resolve()
        }
    }

    /// Web slots native doesn't draw at all: the signal editor's footer Cancel (its header X closes it).
    private static func isOmitted(_ slot: SlotDescriptor) -> Bool {
        slot.id.hasPrefix("modal.secondary") && slot.label == "Cancel"
    }

    /// Web reports where each slot's placeholder is drawn; native draws the control right there.
    @objc func layout(_ call: CAPPluginCall) {
        let raw = call.getArray("items", JSObject.self) ?? []
        let items = raw.compactMap { SlotGeometry($0) }
        let scroll = CGPoint(x: call.getDouble("scrollX") ?? 0, y: call.getDouble("scrollY") ?? 0)
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.pendingGeometry = (items, scroll)
            self.applyGeometry(items, scroll: scroll)
            call.resolve()
        }
    }

    private func applyGeometry(_ items: [SlotGeometry], scroll: CGPoint) {
        guard let overlay, let scrollView = bridge?.webView?.scrollView else { return }
        overlay.setBusy(Set(items.filter(\.busy).map(\.id)))
        overlay.applyGeometry(items.map { item in
            SlotGeometry(
                id: item.id,
                visible: item.visible,
                frame: convert(item.frame, scroll: scroll, scrollView: scrollView, to: overlay),
                container: item.container.map { convert($0, scroll: scroll, scrollView: scrollView, to: overlay) },
                dim: item.dim,
                motion: item.motion.map { motion in
                    var motion = motion
                    motion.offset = CGPoint(x: motion.offset.x * scrollView.zoomScale, y: motion.offset.y * scrollView.zoomScale)
                    return motion
                }
            )
        })
        trackBackScreen()
    }

    /// CSS viewport rect -> overlay rect. The scroll view's bounds space is the
    /// page's content space (scaled by zoom), so document coordinates convert directly.
    private func convert(_ rect: CGRect, scroll: CGPoint, scrollView: UIScrollView, to view: UIView) -> CGRect {
        let zoom = scrollView.zoomScale
        let documentRect = CGRect(
            x: (rect.minX + scroll.x) * zoom,
            y: (rect.minY + scroll.y) * zoom,
            width: rect.width * zoom,
            height: rect.height * zoom
        )
        return scrollView.convert(documentRect, to: view)
    }

    private func installOverlay() {
        guard overlay == nil, let host = bridge?.viewController?.view else { return }

        let overlay = ChromeOverlayView()
        overlay.translatesAutoresizingMaskIntoConstraints = false
        host.addSubview(overlay)
        NSLayoutConstraint.activate([
            overlay.topAnchor.constraint(equalTo: host.topAnchor),
            overlay.bottomAnchor.constraint(equalTo: host.bottomAnchor),
            overlay.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            overlay.trailingAnchor.constraint(equalTo: host.trailingAnchor),
        ])

        overlay.onAction = { [weak self, weak overlay] id in
            // Sending an AI query (send button or the keyboard's Send key) closes the keyboard.
            if let overlay, id == "assistant.send" || (id == "assistant.input" && Self.hasTypedText(in: overlay)) {
                overlay.endEditing(true)
            }
            self?.notifyListeners("action", data: ["id": id])
        }
        overlay.onInput = { [weak self] id, value in
            self?.notifyListeners("input", data: ["id": id, "value": value])
        }
        // Retained so a late JS listener still receives the latest insets.
        overlay.onInsets = { [weak self] top, bottom in
            self?.notifyListeners("insets", data: ["top": Double(top), "bottom": Double(bottom)], retainUntilConsumed: true)
        }
        overlay.menuForSlot = { [weak self] id in
            guard let self, Self.fileMenuSlots.contains(id) else { return nil }
            return self.filePicker.menu(for: id)
        }

        self.overlay = overlay
        installBackGesture(on: host)
        // Controls are only drawn where the tracker finds their web placeholders.
        overlay.applyGeometry([])
        if !pendingSlots.isEmpty { overlay.apply(pendingSlots) }
        if let pendingGeometry { applyGeometry(pendingGeometry.items, scroll: pendingGeometry.scroll) }
    }
}

/// `WKUserContentController` retains its handlers; this keeps the plugin out of that cycle.
private final class LayoutMessageHandler: NSObject, WKScriptMessageHandler {
    private weak var plugin: NativeChromePlugin?

    init(_ plugin: NativeChromePlugin) { self.plugin = plugin }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        plugin?.receiveLayout(message.body)
    }
}

/// The system attach menu (Photo Library, Take Photo, Choose Files) for a native button, with
/// the pickers behind it. Photos arrive as JPEG; files as images or PDFs, like the web input accepts.
final class FilePickerMenu: NSObject, PHPickerViewControllerDelegate, UIImagePickerControllerDelegate,
    UINavigationControllerDelegate, UIDocumentPickerDelegate {
    struct PickedFile { let name: String; let type: String; let data: Data }

    private let presenter: () -> UIViewController?
    private let deliver: (String, [PickedFile]) -> Void
    private var slotID = ""

    init(presenter: @escaping () -> UIViewController?, deliver: @escaping (String, [PickedFile]) -> Void) {
        self.presenter = presenter
        self.deliver = deliver
    }

    func menu(for id: String) -> UIMenu {
        var actions = [
            UIAction(title: "Photo Library", image: UIImage(systemName: "photo.on.rectangle")) { [weak self] _ in self?.showPhotoLibrary(id) },
        ]
        if UIImagePickerController.isSourceTypeAvailable(.camera) {
            actions.append(UIAction(title: "Take Photo", image: UIImage(systemName: "camera")) { [weak self] _ in self?.showCamera(id) })
        }
        actions.append(UIAction(title: "Choose Files", image: UIImage(systemName: "folder")) { [weak self] _ in self?.showFiles(id) })
        return UIMenu(children: actions)
    }

    private func present(_ controller: UIViewController, for id: String) {
        slotID = id
        // After the menu has gone, from the top of the window (the bridge is a child controller).
        DispatchQueue.main.async { [weak self] in
            guard var top = self?.presenter()?.view.window?.rootViewController else { return }
            while let next = top.presentedViewController { top = next }
            top.present(controller, animated: true)
        }
    }

    private func showPhotoLibrary(_ id: String) {
        var config = PHPickerConfiguration()
        config.filter = .images
        config.selectionLimit = 0
        let picker = PHPickerViewController(configuration: config)
        picker.delegate = self
        present(picker, for: id)
    }

    private func showCamera(_ id: String) {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = self
        present(picker, for: id)
    }

    private func showFiles(_ id: String) {
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.image, .pdf], asCopy: true)
        picker.allowsMultipleSelection = true
        picker.delegate = self
        present(picker, for: id)
    }

    private static func jpeg(_ image: UIImage, name: String) -> PickedFile? {
        image.jpegData(compressionQuality: 0.9).map { PickedFile(name: name, type: "image/jpeg", data: $0) }
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        let id = slotID
        let group = DispatchGroup()
        var files = [PickedFile?](repeating: nil, count: results.count)
        for (index, result) in results.enumerated() {
            group.enter()
            result.itemProvider.loadObject(ofClass: UIImage.self) { object, _ in
                if let image = object as? UIImage { files[index] = Self.jpeg(image, name: "photo-\(index + 1).jpg") }
                group.leave()
            }
        }
        group.notify(queue: .main) { [weak self] in self?.deliver(id, files.compactMap { $0 }) }
    }

    func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        picker.dismiss(animated: true)
        guard let image = info[.originalImage] as? UIImage, let file = Self.jpeg(image, name: "photo.jpg") else { return }
        deliver(slotID, [file])
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        let files = urls.compactMap { url -> PickedFile? in
            guard let data = try? Data(contentsOf: url) else { return nil }
            let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
            return PickedFile(name: url.lastPathComponent, type: type, data: data)
        }
        deliver(slotID, files)
    }
}

/// Reports each first touch-down on the view without taking part in touch handling.
private final class TouchDownObserver: UIGestureRecognizer {
    var onTouchDown: (() -> Void)?

    init() {
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        if touches.count == (event.allTouches?.count ?? touches.count) { onTouchDown?() }
        state = .failed
    }
}
