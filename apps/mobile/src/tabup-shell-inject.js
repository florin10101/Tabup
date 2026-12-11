/**
 * Injected by the Tab Up iOS shell on every iOS version.
 * Hides the splash after the first page becomes ready and exposes a
 * focused-input helper used for long-background reload decisions.
 */
;(function () {
  if (window.__tabUpShellInject) return
  window.__tabUpShellInject = true

  // The WebView is edge to edge. Page bars that sit on the viewport top do not
  // include the status-bar inset, so their controls land under the clock and
  // the camera cutout. Add that inset here; screens that already set the same
  // padding keep a single value.
  var safeArea = document.createElement('style')
  safeArea.id = 'tabup-safe-top'
  safeArea.textContent = [
    'header.sticky.top-0,',
    'main.h-dvh > header.shrink-0{',
    'padding-top:env(safe-area-inset-top)',
    '}',
    '.fixed.top-\\[72px\\]{',
    'top:calc(72px + env(safe-area-inset-top))',
    '}',
    '.sticky.top-\\[69px\\]{',
    'top:calc(69px + env(safe-area-inset-top))',
    '}',
    '@media (min-width:640px){',
    '.sm\\:top-\\[61px\\]{',
    'top:calc(61px + env(safe-area-inset-top))',
    '}',
    '}',
    '.fixed.inset-0 .flex.h-full.flex-col > .shrink-0:first-child,',
    '.fixed.inset-0.z-50.flex.flex-col.bg-background{',
    'padding-top:env(safe-area-inset-top)',
    '}',
    'html.tabup-keyboard-open [data-floating-search-bar],',
    'html.tabup-keyboard-open .fixed.inset-x-0.bottom-0.z-50.flex.justify-center{',
    'bottom:var(--tabup-keyboard-height,0px)!important;',
    'padding-bottom:0.75rem!important;',
    'transition:bottom 200ms ease-out,padding-bottom 200ms ease-out',
    '}',
    'html.tabup-keyboard-open .fixed.inset-0.z-40.overflow-hidden.bg-background > .absolute.inset-x-0.bottom-0.top-0{',
    'height:calc(100% - var(--tabup-keyboard-height,0px))!important;',
    'bottom:var(--tabup-keyboard-height,0px)!important;',
    '--composer-pb:0.25rem',
    '}',
    /* Apple iOS 26 Liquid Glass segmented control for Activity | Signals */
    '[role="tablist"][aria-label="View"]{',
    'padding:3px!important;',
    'gap:0!important;',
    'border-radius:9999px!important;',
    'background:rgba(118,118,128,0.12)!important;',
    '-webkit-backdrop-filter:blur(20px) saturate(180%);',
    'backdrop-filter:blur(20px) saturate(180%);',
    'box-shadow:inset 0 0.5px 1px rgba(0,0,0,0.06)!important',
    '}',
    '.dark [role="tablist"][aria-label="View"]{',
    'background:rgba(118,118,128,0.24)!important;',
    'box-shadow:inset 0 0.5px 1px rgba(255,255,255,0.08)!important',
    '}',
    '[role="tablist"][aria-label="View"]>[role="tab"]{',
    'height:30px!important;',
    'border:none!important;',
    'border-radius:9999px!important;',
    'font-size:13px!important;',
    'font-weight:500!important;',
    'letter-spacing:-0.01em!important;',
    'color:rgba(0,0,0,0.65)!important;',
    'background:transparent!important;',
    'box-shadow:none!important;',
    'transition:background-color 220ms cubic-bezier(0.22,1,0.36,1),color 180ms ease,box-shadow 220ms ease,transform 120ms ease!important',
    '}',
    '.dark [role="tablist"][aria-label="View"]>[role="tab"]{',
    'color:rgba(255,255,255,0.65)!important',
    '}',
    '[role="tablist"][aria-label="View"]>[role="tab"]:active{',
    'transform:scale(0.97)',
    '}',
    '[role="tablist"][aria-label="View"]>[role="tab"][aria-selected="true"]{',
    'font-weight:600!important;',
    'color:#000000!important;',
    'background:rgba(255,255,255,0.96)!important;',
    'box-shadow:0 3px 8px rgba(0,0,0,0.12),0 3px 1px rgba(0,0,0,0.04),inset 0 0.5px 0 rgba(255,255,255,0.9)!important',
    '}',
    '.dark [role="tablist"][aria-label="View"]>[role="tab"][aria-selected="true"]{',
    'color:#ffffff!important;',
    'background:rgba(99,99,102,0.72)!important;',
    'box-shadow:0 3px 8px rgba(0,0,0,0.36),0 1px 1px rgba(0,0,0,0.2),inset 0 0.5px 0 rgba(255,255,255,0.22)!important',
    '}',
  ].join('')
  ;(document.head || document.documentElement).appendChild(safeArea)

  window.__tabUpHasFocusedInput = function () {
    var el = document.activeElement
    if (!el) return false
    var tag = (el.tagName || '').toLowerCase()
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
    if (el.isContentEditable) return true
    return false
  }

  function hideSplash() {
    try {
      var splash = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.SplashScreen
      if (splash && typeof splash.hide === 'function') {
        splash.hide()
        return true
      }
    } catch (e) {}
    try {
      var glass = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LiquidGlass
      if (glass && typeof glass.pageReady === 'function') {
        glass.pageReady()
        return true
      }
    } catch (e2) {}
    return false
  }

  function syncStatusBar() {
    try {
      var statusBar = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.StatusBar
      if (!statusBar || typeof statusBar.setStyle !== 'function') return false
      var path = window.location && window.location.pathname ? window.location.pathname : ''
      var isAuthBackdrop = path === '/auth' || path.indexOf('/auth/') === 0
      var isDark = document.documentElement.classList.contains('dark') || isAuthBackdrop
      // In @capacitor/status-bar:
      // 'DARK'  = light text/icons (for dark backgrounds)
      // 'LIGHT' = dark text/icons (for light backgrounds)
      statusBar.setStyle({ style: isDark ? 'DARK' : 'LIGHT' })
      return true
    } catch (e) {
      return false
    }
  }

  function observeThemeAndRoute() {
    syncStatusBar()
    try {
      var observer = new MutationObserver(syncStatusBar)
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      })
    } catch (e) {}

    window.addEventListener('popstate', syncStatusBar)
    try {
      var origPush = history.pushState
      if (typeof origPush === 'function') {
        history.pushState = function () {
          var res = origPush.apply(this, arguments)
          syncStatusBar()
          return res
        }
      }
      var origReplace = history.replaceState
      if (typeof origReplace === 'function') {
        history.replaceState = function () {
          var res = origReplace.apply(this, arguments)
          syncStatusBar()
          return res
        }
      }
    } catch (e2) {}
  }

  function waitAndHide() {
    syncStatusBar()
    if (hideSplash()) return
    var tries = 0
    var timer = setInterval(function () {
      tries += 1
      syncStatusBar()
      if (hideSplash() || tries > 60) clearInterval(timer)
    }, 200)
  }

  function observeKeyboard() {
    var registered = false
    function setKeyboardHeight(height) {
      var px = height > 0 ? Math.round(height) : 0
      document.documentElement.style.setProperty('--tabup-keyboard-height', px + 'px')
      if (px > 0) {
        document.documentElement.classList.add('tabup-keyboard-open')
      } else {
        document.documentElement.classList.remove('tabup-keyboard-open')
      }
    }

    function tryAttach() {
      if (registered) return true
      try {
        var kb = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Keyboard
        if (!kb || typeof kb.addListener !== 'function') return false
        registered = true
        var onShow = function (info) {
          setKeyboardHeight(info && typeof info.keyboardHeight === 'number' ? info.keyboardHeight : 0)
        }
        var onHide = function () {
          setKeyboardHeight(0)
        }
        kb.addListener('keyboardWillShow', onShow)
        kb.addListener('keyboardDidShow', onShow)
        kb.addListener('keyboardWillHide', onHide)
        kb.addListener('keyboardDidHide', onHide)
        return true
      } catch (e) {
        return false
      }
    }

    if (!tryAttach()) {
      var tries = 0
      var timer = setInterval(function () {
        tries += 1
        if (tryAttach() || tries > 60) clearInterval(timer)
      }, 200)
    }
  }

  observeThemeAndRoute()
  observeKeyboard()
  if (document.readyState === 'complete') {
    waitAndHide()
  } else {
    window.addEventListener('load', waitAndHide)
  }
})()
