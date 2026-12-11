/**
 * Injected by the Tab Up iOS shell on iOS 26+ only.
 * Hides the website mobile launcher controls and reports their intended
 * visibility to the native Liquid Glass plugin. Lives in apps/mobile only.
 */
;(function () {
  if (window.__tabUpLauncherInject) return
  window.__tabUpLauncherInject = true

  var FIXED_LABELS = {
    camera: 'Open camera',
    search: 'Search',
    ask: 'Ask AI assistant',
  }

  var STYLE_ID = 'tabup-native-glass-hide'
  var lastPayload = ''
  var started = false

  function ensureHideStyle() {
    if (document.getElementById(STYLE_ID)) return
    var style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent =
      'html[data-tabup-glass] .tabup-glass-target{' +
      'opacity:0!important;' +
      'pointer-events:none!important;' +
      '}'
    ;(document.head || document.documentElement).appendChild(style)
  }

  function websiteWantsVisible(el) {
    if (!el || !el.isConnected) return false
    var node = el
    while (node && node.nodeType === 1) {
      if (node.classList && node.classList.contains('hidden')) return false
      if (node.hasAttribute && node.hasAttribute('hidden')) return false
      if (node.getAttribute && node.getAttribute('aria-hidden') === 'true') return false
      var isOurHiddenTarget = node.classList && node.classList.contains('tabup-glass-target')
      if (!isOurHiddenTarget) {
        var cs = window.getComputedStyle(node)
        if (cs.display === 'none' || cs.visibility === 'hidden') {
          return false
        }
        if (node === el && cs.pointerEvents === 'none') {
          return false
        }
      }
      node = node.parentElement
    }
    return true
  }

  function fixedContainer(el) {
    var node = el
    while (node && node !== document.body) {
      if (node.nodeType === 1) {
        var pos = window.getComputedStyle(node).position
        if (pos === 'fixed') return node
      }
      node = node.parentElement
    }
    return el
  }

  function buttonsWithLabel(label) {
    return Array.prototype.slice.call(
      document.querySelectorAll('button[aria-label="' + label + '"]'),
    )
  }

  function firstWanted(label) {
    var list = buttonsWithLabel(label)
    for (var i = 0; i < list.length; i++) {
      if (websiteWantsVisible(list[i])) return list[i]
    }
    return null
  }

  // Mobile launcher chrome is a short strip pinned to the bottom edge.
  // Bottom sheets (the sign-in drawer) are position:fixed too. Treating a
  // control inside one of those as the add button hides the whole sheet
  // and leaves only the native plus button on a black page.
  function launcherBar(el) {
    if (!el) return null
    var container = fixedContainer(el)
    if (!container || container === el) return null
    if (container.classList && container.classList.contains('md:flex')) return null
    var bar = container.getBoundingClientRect()
    if (bar.height < 40 || bar.height > 200) return null
    if (bar.bottom < window.innerHeight - 24) return null
    return container
  }

  function findAddButton(cameraBtn, searchBtn) {
    var fixed = {}
    fixed[FIXED_LABELS.camera] = true
    fixed[FIXED_LABELS.search] = true
    fixed[FIXED_LABELS.ask] = true

    var pill = null
    if (cameraBtn && cameraBtn.parentElement) pill = cameraBtn.parentElement
    else if (searchBtn && searchBtn.parentElement) pill = searchBtn.parentElement

    if (pill) {
      var inPill = pill.querySelectorAll('button[aria-label]')
      for (var i = 0; i < inPill.length; i++) {
        var label = inPill[i].getAttribute('aria-label') || ''
        if (!fixed[label] && websiteWantsVisible(inPill[i])) return inPill[i]
      }
    }

    var all = document.querySelectorAll('button[aria-label]')
    for (var j = 0; j < all.length; j++) {
      var aria = all[j].getAttribute('aria-label') || ''
      if (fixed[aria]) continue
      if (!websiteWantsVisible(all[j])) continue
      if (!launcherBar(all[j])) continue
      var rect = all[j].getBoundingClientRect()
      if (rect.width >= 44 && rect.width <= 56 && rect.height >= 44 && rect.height <= 64) {
        return all[j]
      }
    }
    return null
  }

  function plugin() {
    try {
      return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LiquidGlass
    } catch (e) {
      return null
    }
  }

  function publish(state) {
    var payload = JSON.stringify(state)
    if (payload === lastPayload) return
    lastPayload = payload
    var p = plugin()
    if (p && typeof p.setVisibility === 'function') {
      p.setVisibility(state)
    }
  }

  // Only touch the class list when membership changes. Removing and re-adding
  // the same class notifies the observer, which calls scan again, which
  // mutates again. After sign-in that loop never yields, so the page stays
  // on "Signing in..." and the web process is killed.
  function syncTargets(next) {
    var stale = document.querySelectorAll('.tabup-glass-target')
    for (var i = 0; i < stale.length; i++) {
      if (next.indexOf(stale[i]) === -1) stale[i].classList.remove('tabup-glass-target')
    }
    for (var j = 0; j < next.length; j++) {
      if (!next[j].classList.contains('tabup-glass-target')) {
        next[j].classList.add('tabup-glass-target')
      }
    }
  }

  function scan() {
    ensureHideStyle()
    if (!document.documentElement.hasAttribute('data-tabup-glass')) {
      document.documentElement.setAttribute('data-tabup-glass', '')
    }

    var cameraBtn = firstWanted(FIXED_LABELS.camera)
    var searchBtn = firstWanted(FIXED_LABELS.search)
    var askBtn = firstWanted(FIXED_LABELS.ask)
    var addBtn = findAddButton(cameraBtn, searchBtn)

    var next = []
    var leftBar = launcherBar(cameraBtn || addBtn || searchBtn)
    if (leftBar) next.push(leftBar)
    var askBar = launcherBar(askBtn)
    if (askBar && next.indexOf(askBar) === -1) next.push(askBar)
    syncTargets(next)

    publish({
      camera: !!cameraBtn,
      add: !!addBtn,
      addLabel: addBtn ? addBtn.getAttribute('aria-label') || 'Add' : null,
      search: !!searchBtn,
      ask: !!askBtn,
    })
  }

  function clickLabel(label) {
    if (!label) return false
    var matches = buttonsWithLabel(label)
    for (var i = 0; i < matches.length; i++) {
      if (websiteWantsVisible(matches[i]) || matches[i].classList.contains('tabup-glass-target') ||
          (fixedContainer(matches[i]) && fixedContainer(matches[i]).classList.contains('tabup-glass-target'))) {
        matches[i].click()
        return true
      }
    }
    // Fallback: any matching button still in the DOM (opacity-hidden by us).
    if (matches[0]) {
      matches[0].click()
      return true
    }
    return false
  }

  window.__tabUpClickLauncher = function (action, addLabel) {
    if (action === 'camera') return clickLabel(FIXED_LABELS.camera)
    if (action === 'search') return clickLabel(FIXED_LABELS.search)
    if (action === 'ask') return clickLabel(FIXED_LABELS.ask)
    if (action === 'add') return clickLabel(addLabel || 'Add expense')
    return false
  }

  window.__tabUpHasFocusedInput = function () {
    var el = document.activeElement
    if (!el) return false
    var tag = (el.tagName || '').toLowerCase()
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
    if (el.isContentEditable) return true
    return false
  }

  function start() {
    if (started) return
    if (!plugin()) return
    started = true
    ensureHideStyle()
    scan()

    var scanScheduled = false
    var observer = new MutationObserver(function () {
      if (scanScheduled) return
      scanScheduled = true
      requestAnimationFrame(function () {
        scanScheduled = false
        scan()
      })
    })
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'aria-label', 'style', 'hidden'],
    })

    window.addEventListener(
      'resize',
      function () {
        scan()
      },
      { passive: true },
    )
  }

  function waitForBridge() {
    if (plugin()) {
      start()
      return
    }
    var tries = 0
    var timer = setInterval(function () {
      tries += 1
      if (plugin()) {
        clearInterval(timer)
        start()
      } else if (tries > 80) {
        clearInterval(timer)
      }
    }, 100)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', waitForBridge)
  } else {
    waitForBridge()
  }
})()
