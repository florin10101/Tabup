import Foundation

/// Script the plugin injects into the web view to find where each slot's
/// (invisible, inert) web placeholder is drawn, so the native control can be
/// drawn exactly on top of it. Needs no cooperation from the web app beyond
/// the existing `NativeSlot` markup: `<span class="contents ..." inert>`.
///
/// Native pushes the live slot list with `__nativeChrome.setSlots(...)`; the
/// script measures every animation frame while the page is changing (idle otherwise)
/// and posts to `layoutMessage` only when something moved, appeared, or disappeared.
enum ChromeTracker {
    /// WebKit message handler receiving `{ items, scrollX, scrollY }`.
    static let layoutMessage = "nativeChromeLayout"

    static func setSlotsCall(_ slots: [SlotDescriptor]) -> String? {
        let payload: [[String: Any]] = slots.map { slot in
            var entry: [String: Any] = ["id": slot.id, "group": slot.group, "label": slot.label]
            if let symbol = slot.symbol { entry["symbol"] = symbol }
            if let placeholder = slot.placeholder { entry["placeholder"] = placeholder }
            if slot.isInput { entry["input"] = true }
            return entry
        }
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return nil }
        return "window.__nativeChrome && window.__nativeChrome.setSlots(\(json));"
    }

    static let source = #"""
(() => {
  if (window.__nativeChrome) return;

  // SF Symbol -> lucide icon class(es), for placeholders without a readable label.
  const ICONS = {
    "person": ["user", "user-round", "circle-user"],
    "xmark": ["x"],
    "plus": ["plus"],
    "chevron.left": ["chevron-left", "arrow-left"],
    "magnifyingglass": ["search"],
    "camera": ["camera"],
    "sparkles": ["sparkles"],
    "trash": ["trash", "trash-2"],
    "checkmark": ["check"],
    "clock.arrow.circlepath": ["history"],
    "arrow.down.circle": ["download", "circle-arrow-down"],
    "bell": ["bell"],
    "paperclip": ["paperclip"],
    "arrow.up": ["arrow-up"],
    "stop.fill": ["square"],
    "pencil": ["pencil"],
    "bolt.fill": ["zap"],
    "bolt.slash.fill": ["zap-off"],
    "circle.fill": ["circle"],
  };

  let slots = [];
  let assignment = new Map(); // slot id -> candidate wrappers (several when a component is mounted twice)
  let dirty = true;
  let last = "";
  const surfaces = new WeakSet(); // web group capsules whose look native has taken over
  const warned = new Set();

  function textKeys(wrapper) {
    const keys = new Set();
    const add = (v) => { if (v && v.trim()) keys.add(v.trim()); };
    wrapper.querySelectorAll("*").forEach((el) => {
      add(el.getAttribute("aria-label"));
      add(el.getAttribute("title"));
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") add(el.getAttribute("placeholder"));
      if (el.classList.contains("sr-only")) add(el.textContent);
    });
    add(wrapper.textContent);
    return keys;
  }

  function hasIcon(wrapper, symbol) {
    if (!symbol) return false;
    return (ICONS[symbol] || [symbol]).some((name) => wrapper.querySelector("svg.lucide-" + name));
  }

  // Slots of one group sit next to each other in the web layout.
  function near(a, b) {
    const pa = a.parentElement, pb = b.parentElement;
    return !!pa && !!pb && (pa === pb || (pa.parentElement && pa.parentElement === pb.parentElement));
  }

  function match() {
    const wrappers = Array.from(document.querySelectorAll("span.contents[inert]"));
    const keys = new Map(wrappers.map((w) => [w, textKeys(w)]));
    const used = new Set();
    const next = new Map();
    const assign = (slot, list) => { next.set(slot.id, list); list.forEach((w) => used.add(w)); };
    const groupPeers = (slot) => slots.filter((s) => s.group === slot.group && s.id !== slot.id && next.has(s.id)).flatMap((s) => next.get(s.id));
    const preferGroup = (slot, list) => {
      const peers = groupPeers(slot);
      if (!peers.length) return list;
      const close = list.filter((w) => peers.some((p) => near(w, p)));
      return close.length ? close : list;
    };

    const byLabel = new Map(slots.map((s) => [s.id, wrappers.filter((w) => keys.get(w).has(s.label) || (s.placeholder && keys.get(w).has(s.placeholder)))]));
    const shared = (s) => slots.some((o) => o.id !== s.id && byLabel.get(o.id).some((w) => byLabel.get(s.id).includes(w)));

    // 1. Unambiguous labels.
    for (const s of slots) if (byLabel.get(s.id).length && !shared(s)) assign(s, byLabel.get(s.id));
    // 2. Labels shared by several slots ("New chat"): keep each next to its group.
    for (let pass = 0; pass < 2; pass++) {
      for (const s of slots) {
        if (next.has(s.id) || !byLabel.get(s.id).length) continue;
        const free = byLabel.get(s.id).filter((w) => !used.has(w));
        const close = preferGroup(s, free);
        if (!close.length || (close.length === free.length && pass === 0)) continue;
        // Other slots still waiting on these placeholders (e.g. the page's and a drawer's
        // "Close"): take one each, in order, so every slot gets drawn.
        const contested = slots.some((o) => o.id !== s.id && !next.has(o.id) && byLabel.get(o.id).some((w) => close.includes(w)));
        assign(s, contested ? [close[0]] : close);
      }
    }
    // 3. No readable label: match the icon, then fall back to document order. Placeholders whose
    // text names another slot belong to that slot (e.g. the assistant composer appearing while the
    // home buttons' slots are still being removed), never to a leftover slot.
    const claimed = (w) => slots.some((o) => keys.get(w).has(o.label) || (o.placeholder && keys.get(w).has(o.placeholder)));
    for (const s of slots) {
      if (next.has(s.id)) continue;
      const free = wrappers.filter((w) => !used.has(w) && !claimed(w) && hasIcon(w, s.symbol));
      const close = preferGroup(s, free);
      if (close.length) assign(s, [close[0]]);
    }
    for (const s of slots) {
      if (next.has(s.id)) continue;
      const free = wrappers.find((w) => !used.has(w) && !claimed(w));
      if (free) assign(s, [free]);
      else if (!warned.has(s.id)) { warned.add(s.id); console.warn("[NativeChrome] no web placeholder found for slot " + s.id); }
    }
    assignment = next;
  }

  const round = (n) => Math.round(n * 2) / 2;
  const toRect = (r) => ({ x: round(r.x), y: round(r.y), width: round(r.width), height: round(r.height) });

  function boxOf(wrapper) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const child of wrapper.children) {
      const r = child.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      left = Math.min(left, r.left); top = Math.min(top, r.top);
      right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
    }
    return left === Infinity ? null : { x: left, y: top, width: right - left, height: bottom - top };
  }

  // Per-frame caches for ancestor walks (cleared at the start of each measure): several hit
  // tests per slot keep landing on the same elements and ancestors.
  const layerCache = new Map();
  const opacityCache = new Map();

  function fixedLayerOf(el) {
    const path = [];
    let found = null;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (layerCache.has(n)) { found = layerCache.get(n); break; }
      path.push(n);
      if (getComputedStyle(n).position === "fixed") { found = n; break; }
    }
    for (const n of path) layerCache.set(n, found);
    return found;
  }

  // Canvas-normalized RGBA for any CSS color (oklch, color-mix, ...).
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = colorCanvas.height = 1;
  const colorCtx = colorCanvas.getContext("2d", { willReadFrequently: true });
  const colorCache = new Map();
  function rgba(color) {
    let c = colorCache.get(color);
    if (!c) {
      colorCtx.clearRect(0, 0, 1, 1);
      colorCtx.fillStyle = "#000";
      colorCtx.fillStyle = color;
      colorCtx.fillRect(0, 0, 1, 1);
      c = Array.from(colorCtx.getImageData(0, 0, 1, 1).data);
      if (colorCache.size > 64) colorCache.clear();
      colorCache.set(color, c);
    }
    return c;
  }

  function effectiveOpacity(el) {
    if (!el || el === document.documentElement) return 1;
    let o = opacityCache.get(el);
    if (o === undefined) {
      o = parseFloat(getComputedStyle(el).opacity || "1") * effectiveOpacity(el.parentElement);
      opacityCache.set(el, o);
    }
    return o;
  }

  // Whether an opaque part of another fixed layer (a drawer or sheet panel, not its
  // translucent backdrop) is drawn over (x, y) above `host`.
  // Off-center points may miss the host (e.g. a pointer-events: none container) and fall
  // through to a layer painted *below* it, so the layer must also stack above the host's.
  function opaqueOver(x, y, host, hostLayer) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (host.contains(el) || el.contains(host)) return false;
      const layer = fixedLayerOf(el);
      if (!layer || layer.contains(host)) return false;
      const c = rgba(getComputedStyle(el).backgroundColor);
      if ((c[3] / 255) * effectiveOpacity(el) >= 0.9) return stacksAbove(layer, hostLayer);
    }
    return false;
  }

  // Approximate paint order of two fixed layers: z-index, then document order.
  function stacksAbove(layer, hostLayer) {
    if (!hostLayer) return true;
    const z = (el) => parseInt(getComputedStyle(el).zIndex, 10) || 0;
    const a = z(layer), b = z(hostLayer);
    if (a !== b) return a > b;
    return !!(hostLayer.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING);
  }

  // The placeholder itself is visibility:hidden, so judge by its host: shown,
  // on-screen, not clipped by a scroll container, not under another opaque layer.
  // Under a translucent layer from another fixed layer (a sheet's dimmed backdrop)
  // the control stays shown, and `dim` carries that layer's color so native can
  // draw the control behind it.
  // A native control is drawn above the whole page, so it can't be partly covered: it
  // hides as soon as an opaque layer reaches any corner (a drawer sliding over it), not
  // only once that layer covers its center.
  function isShown(rect, host) {
    const hidden = { visible: false };
    if (host.checkVisibility && !host.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return hidden;
    const cx = rect.x + rect.width / 2, cy = rect.y + rect.height / 2;
    if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) return hidden;
    // A fixed layer escapes the overflow of everything above it.
    for (let el = host.parentElement, below = host; el && el !== document.body && getComputedStyle(below).position !== "fixed"; below = el, el = el.parentElement) {
      const s = getComputedStyle(el);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const c = el.getBoundingClientRect();
      if (cx < c.left || cx > c.right || cy < c.top || cy > c.bottom) return hidden;
    }
    let r = 0, g = 0, b = 0, remaining = 1;
    let foreignLayer = false;
    for (const el of document.elementsFromPoint(cx, cy)) {
      if (host.contains(el) || el.contains(host)) break;
      const layer = fixedLayerOf(el);
      if (!layer || layer.contains(host)) break;
      foreignLayer = true;
      const c = rgba(getComputedStyle(el).backgroundColor);
      const a = (c[3] / 255) * effectiveOpacity(el);
      if (a <= 0.01) continue;
      if (a >= 0.9) return hidden;
      r += remaining * a * c[0]; g += remaining * a * c[1]; b += remaining * a * c[2];
      remaining *= 1 - a;
      if (remaining < 0.1) return hidden;
    }
    // Corners are only worth hit testing while another layer is over the control (a drawer's
    // backdrop always is): four extra hit tests per slot per frame otherwise.
    if (foreignLayer) {
      const left = Math.max(rect.x + 1, 0), right = Math.min(rect.x + rect.width - 1, window.innerWidth - 1);
      const top = Math.max(rect.y + 1, 0), bottom = Math.min(rect.y + rect.height - 1, window.innerHeight - 1);
      const hostLayer = fixedLayerOf(host);
      if (opaqueOver(left, bottom, host, hostLayer) || opaqueOver(right, bottom, host, hostLayer)
        || opaqueOver(left, top, host, hostLayer) || opaqueOver(right, top, host, hostLayer)) return hidden;
    }
    if (remaining > 0.99) return { visible: true };
    const k = 1 / (1 - remaining);
    return { visible: true, dim: { r: Math.round(r * k), g: Math.round(g * k), b: Math.round(b * k), a: Math.round((1 - remaining) * 100) / 100 } };
  }

  function hasSurface(el) {
    const s = getComputedStyle(el);
    const bg = s.backgroundColor;
    const transparentBg = bg === "transparent" || /rgba\(.*,\s*0\)$/.test(bg);
    return !transparentBg || parseFloat(s.borderTopWidth) > 0;
  }

  // A group whose members share a parent that draws a capsule becomes one
  // native capsule of that size; the web capsule is made transparent.
  // An input group's container is the web card wrapping all its members (the chat composer).
  function containerFor(slot, wrapper, chosen) {
    let parent = wrapper.parentElement;
    if (!parent) return null;
    const peers = slots.filter((s) => s.group === slot.group && s.id !== slot.id && chosen.get(s.id));
    const inputGroup = slots.some((s) => s.group === slot.group && s.input);
    if (inputGroup && peers.length) {
      while (parent && !peers.every((s) => parent.contains(chosen.get(s.id)))) parent = parent.parentElement;
      while (parent && parent !== document.body && !hasSurface(parent)) parent = parent.parentElement;
      if (!parent || parent === document.body) return null;
      // Only a card hugging its members, never a whole panel behind them.
      const own = wrapper.parentElement.getBoundingClientRect(), card = parent.getBoundingClientRect();
      if (card.width > own.width + 32 || card.height > 400) return null;
    } else if (!peers.some((s) => chosen.get(s.id).parentElement === parent)) return null;
    if (!surfaces.has(parent)) {
      if (!hasSurface(parent)) return null;
      surfaces.add(parent);
      parent.style.setProperty("background-color", "transparent", "important");
      parent.style.setProperty("border-color", "transparent", "important");
      parent.style.setProperty("box-shadow", "none", "important");
    }
    return parent;
  }

  let lastChosen = new Map(); // slot id -> wrapper measured last (the visible one when there are several)

  // ---- Motion: a fixed layer sliding by a CSS transition / animation (assistant panel, drawers).
  // Following it frame by frame always lags a frame or two behind the page, so instead native is
  // told where the layer comes to rest and how it gets there, and replays the same slide with Core
  // Animation on the same curve and clock. Frames are then reported at rest and stay constant, so
  // nothing is posted while it moves.

  const EASINGS = {
    "linear": [0, 0, 1, 1], "ease": [0.25, 0.1, 0.25, 1], "ease-in": [0.42, 0, 1, 1],
    "ease-out": [0, 0, 0.58, 1], "ease-in-out": [0.42, 0, 0.58, 1],
  };
  function bezier(easing) {
    if (!easing) return null;
    if (EASINGS[easing]) return EASINGS[easing];
    const m = /^cubic-bezier\(([^)]+)\)$/.exec(easing.trim());
    if (!m) return null; // steps() etc.: keep following frame by frame
    const p = m[1].split(",").map(Number);
    return p.length === 4 && p.every(Number.isFinite) ? p : null;
  }

  function translationOf(el) {
    const s = getComputedStyle(el);
    let x = 0, y = 0;
    if (s.transform && s.transform !== "none") { const m = new DOMMatrix(s.transform); x += m.m41; y += m.m42; }
    if (s.translate && s.translate !== "none") {
      const parts = s.translate.split(/\s+/).map(parseFloat);
      x += parts[0] || 0; y += parts[1] || 0;
    }
    return { x, y };
  }

  const motionInfo = new WeakMap(); // Animation -> { id, from, to, delay, duration, curve }
  let motionSeq = 0;
  const layerMotion = new Map(); // per frame: layer -> motion | null

  function movesLayer(anim) {
    // A pending animation isn't applied yet (its first frame reads inconsistent positions).
    if (anim.playState !== "running" || anim.pending || anim.startTime == null || !anim.effect) return false;
    if (anim.transitionProperty) return anim.transitionProperty === "transform" || anim.transitionProperty === "translate";
    try { return anim.effect.getKeyframes().some((k) => "transform" in k || "translate" in k); } catch (e) { return false; }
  }

  // Start / end translation, read by briefly seeking the animation (once per animation).
  function infoFor(anim, layer) {
    let info = motionInfo.get(anim);
    if (info !== undefined) return info;
    info = null;
    try {
      const timing = anim.effect.getComputedTiming();
      const easing = anim.effect.getTiming().easing;
      const curve = bezier(easing !== "linear" || anim.transitionProperty ? easing : (anim.effect.getKeyframes()[0] || {}).easing);
      const delay = timing.delay || 0, duration = Number(timing.activeDuration);
      if (curve && duration > 0 && (timing.iterations || 1) === 1 && anim.currentTime != null) {
        const saved = anim.currentTime;
        anim.currentTime = delay;
        const from = translationOf(layer);
        anim.currentTime = delay + duration - 0.01;
        const to = translationOf(layer);
        anim.currentTime = saved;
        info = { id: ++motionSeq, from, to, delay, duration, curve };
      }
    } catch (e) { info = null; }
    motionInfo.set(anim, info);
    return info;
  }

  function motionOf(wrapper) {
    const layer = fixedLayerOf(wrapper);
    if (!layer) return null;
    if (layerMotion.has(layer)) return layerMotion.get(layer);
    let motion = null;
    // Later animations win (a CSS animation overrides a transition on the same property).
    for (const anim of layer.getAnimations().reverse()) {
      if (!movesLayer(anim)) continue;
      const info = infoFor(anim, layer);
      if (!info || anim.currentTime == null) continue;
      const now = translationOf(layer);
      motion = {
        // current position -> rest
        shift: { x: info.to.x - now.x, y: info.to.y - now.y },
        // sent to native: start offset from rest, timing
        native: {
          id: info.id, dx: info.from.x - info.to.x, dy: info.from.y - info.to.y,
          elapsed: Math.max(0, anim.currentTime - info.delay) / 1000,
          delay: Math.max(0, info.delay - anim.currentTime) / 1000,
          duration: info.duration / 1000, curve: info.curve,
        },
      };
      break;
    }
    layerMotion.set(layer, motion);
    return motion;
  }

  // Rest frame per slot for the slide in progress: a sliding layer's content often settles by a
  // few px mid-slide (a drawer's height); keeping the first rest avoids nudging native every frame.
  const slideRests = new Map(); // slot id -> { id, rect }
  function steadyRest(slotId, motion, rect) {
    const prev = slideRests.get(slotId);
    if (prev && prev.id === motion.native.id && Math.abs(prev.rect.x - rect.x) <= 8 && Math.abs(prev.rect.y - rect.y) <= 8
      && prev.rect.width === rect.width && prev.rect.height === rect.height) return prev.rect;
    slideRests.set(slotId, { id: motion.native.id, rect });
    return rect;
  }

  const shifted = (r, shift) => ({ x: r.x + shift.x, y: r.y + shift.y, width: r.width, height: r.height });
  const onScreen = (r) => {
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    return cx >= 0 && cy >= 0 && cx <= window.innerWidth && cy <= window.innerHeight;
  };

  function measure() {
    layerCache.clear();
    opacityCache.clear();
    layerMotion.clear();
    const chosen = new Map();
    const boxes = new Map();
    for (const s of slots) {
      const list = (assignment.get(s.id) || []).filter((w) => w.isConnected);
      let pick = null;
      for (const w of list) {
        let box = boxOf(w);
        if (!box) continue;
        const motion = motionOf(w);
        let shown;
        if (motion) {
          // Sliding: reported at rest; shown while on screen now or at rest (sliding out still shows).
          const host = w.parentElement;
          const rendered = !!host && (!host.checkVisibility || host.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
          const rest = steadyRest(s.id, motion, shifted(box, motion.shift));
          shown = { visible: rendered && (onScreen(box) || onScreen(rest)) };
          box = rest;
        } else {
          shown = w.parentElement ? isShown(box, w.parentElement) : { visible: false };
        }
        const visible = shown.visible;
        if (!pick || (visible && !pick.visible)) pick = { w, box, visible, dim: shown.dim, motion };
        if (visible) break;
      }
      if (pick) { chosen.set(s.id, pick.w); boxes.set(s.id, pick); }
    }
    lastChosen = chosen;
    const items = [];
    for (const s of slots) {
      const pick = boxes.get(s.id);
      if (!pick) continue;
      const container = containerFor(s, pick.w, chosen);
      const containerRect = container && (pick.motion
        ? shifted(container.getBoundingClientRect(), pick.motion.shift) : container.getBoundingClientRect());
      items.push({
        id: s.id,
        visible: pick.visible,
        dim: pick.dim,
        frame: toRect(pick.box),
        container: containerRect ? toRect(containerRect) : undefined,
        motion: pick.motion && pick.visible ? pick.motion.native : undefined,
        // The web control shows a spinning loader (e.g. Deep Search running): native shows one too.
        busy: !!pick.w.querySelector(".animate-spin") || undefined,
      });
    }
    return items;
  }

  // Direct WebKit message handler (delivered straight to the main thread, no promise sent
  // back); the Capacitor plugin call is only a fallback.
  function post(payload) {
    const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.\#(layoutMessage);
    if (handler) handler.postMessage(payload);
    else if (window.Capacitor && window.Capacitor.nativePromise) window.Capacitor.nativePromise("NativeChrome", "layout", payload).catch(() => {});
  }

  // Measures once; true when something moved, appeared, or disappeared.
  function report() {
    if (!slots.length) return false;
    if (dirty) { dirty = false; match(); }
    const items = measure();
    // Progress through a slide isn't a change: native already runs the whole slide.
    const snapshot = JSON.stringify(items, (key, value) => (key === "elapsed" || key === "delay" ? undefined : value));
    if (snapshot === last) return false;
    last = snapshot;
    post({ items, scrollX: window.scrollX, scrollY: window.scrollY });
    return true;
  }

  // Measuring forces style + layout, so it runs every frame only while the page is changing
  // (DOM / style updates, transitions, scrolling, touches), then idles until woken again.
  const IDLE_FRAMES = 30;
  let running = false;
  let still = 0;

  function tick() {
    let changed = false;
    try { changed = report(); } catch (e) { console.warn("[NativeChrome] tracker: " + e); }
    still = changed ? 0 : still + 1;
    if (still < IDLE_FRAMES) requestAnimationFrame(tick);
    else running = false;
  }

  function wake() {
    still = 0;
    if (!running) { running = true; requestAnimationFrame(tick); }
  }

  // Only these change which placeholder belongs to which slot; anything else just moves things.
  const MATCH_ATTRIBUTES = new Set(["inert", "class", "aria-label", "title", "placeholder"]);

  function start() {
    new MutationObserver((records) => {
      if (records.some((r) => r.type === "childList" || MATCH_ATTRIBUTES.has(r.attributeName))) dirty = true;
      wake();
    }).observe(document.documentElement, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: [...MATCH_ATTRIBUTES, "style", "data-state", "open", "hidden"],
    });
    ["transitionrun", "transitionstart", "transitionend", "animationstart", "animationend", "scroll", "resize",
     "pointerdown", "pointerup", "touchmove", "focusin", "focusout", "load"].forEach((type) =>
      window.addEventListener(type, wake, { capture: true, passive: true }));
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", wake, { passive: true });
      window.visualViewport.addEventListener("scroll", wake, { passive: true });
    }
    document.addEventListener("visibilitychange", wake);
    if (document.fonts) document.fonts.addEventListener("loadingdone", wake);
    // Safety net for changes no event announces: one measurement now and then while idle.
    setInterval(() => {
      if (running) return;
      try { if (report()) wake(); } catch (e) {}
    }, 500);
    wake();
  }

  window.__nativeChrome = {
    setSlots(next) { slots = next; dirty = true; last = ""; wake(); },
    // Files picked from a native menu go to the <input type=file> next to the slot's placeholder,
    // as if the user had picked them there.
    // The web placeholder drawn under a slot's native control (null if none).
    wrapperFor(id) {
      const last = lastChosen.get(id);
      if (last && last.isConnected) return last;
      return (assignment.get(id) || []).find((w) => w.isConnected) || null;
    },
    deliverFiles(id, files) {
      const wrapper = (assignment.get(id) || []).find((w) => w.isConnected);
      let input = null;
      for (let n = wrapper; n && !input; n = n.parentElement) input = n.querySelector('input[type="file"]');
      if (!input) return;
      const transfer = new DataTransfer();
      for (const f of files) {
        const bin = atob(f.data), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        transfer.items.add(new File([bytes], f.name, { type: f.type }));
      }
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    },
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
"""#
}
