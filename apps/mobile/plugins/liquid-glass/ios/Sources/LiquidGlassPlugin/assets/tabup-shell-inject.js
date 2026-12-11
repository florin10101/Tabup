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

  observeThemeAndRoute()
  if (document.readyState === 'complete') {
    waitAndHide()
  } else {
    window.addEventListener('load', waitAndHide)
  }
})()
