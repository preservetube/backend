export function trackAdvertising(props, served) {
  window.plausible = window.plausible || function() {
    (window.plausible.q = window.plausible.q || []).push(arguments)
  }
  const options = {
    props,
    interactive: false,
    u: typeof window.prepareUrl === 'function'
      ? window.prepareUrl(['v']) + window.location.search
      : window.location.href
  }
  window.plausible('Ad Assigned', options)
  if (!served) return
  window.plausible('Ad Served', options)

  let interacted = false
  let clicks = 0
  try {
    clicks = Number(localStorage.getItem('preservetube_sponsor_clicks')) || 0
  } catch {}

  function sponsorClicked(event) {
    if (!event.isTrusted) return
    if (!interacted) {
      interacted = true
      window.plausible('Ad Interaction', options)
    }
    if (clicks < 2) {
      clicks++
      try {
        localStorage.setItem('preservetube_sponsor_clicks', String(clicks))
      } catch {}
    }
    if (clicks >= 2) {
      document.getElementById('sponsor-notice')?.remove()
      document.removeEventListener('click', sponsorClicked, true)
    }
  }
  document.addEventListener('click', sponsorClicked, true)

  function check() {
    if (clicks >= 2) {
      document.getElementById('sponsor-notice')?.remove()
    }
    const bait = document.createElement('div')
    bait.className = 'adsbox ad-banner ad-unit'
    bait.style.cssText = 'position:absolute;left:-10000px;top:0;width:1px;height:1px;pointer-events:none'
    bait.setAttribute('aria-hidden', 'true')
    document.body.append(bait)

    const probe = document.createElement('script')
    const control = document.createElement('img')
    let probeResult = 'pending'
    let controlResult = 'pending'
    let cosmetic = false
    let checked = false
    let completed = false

    function finish(timedOut = false) {
      if (completed || (!checked && !timedOut)) return
      let result
      if (cosmetic || (probeResult === 'error' && controlResult === 'loaded')) {
        result = 'detected'
      } else if (checked && probeResult === 'loaded') {
        result = 'not_detected'
      } else if (!timedOut && (probeResult === 'pending' || controlResult === 'pending')) {
        return
      } else {
        result = 'unknown'
      }

      completed = true
      clearTimeout(checkTimer)
      clearTimeout(timeout)
      probe.onload = probe.onerror = control.onload = control.onerror = null
      bait.remove()
      probe.remove()
      control.removeAttribute('src')
      window.plausible('Adblock Check', {
        ...options,
        props: { ...props, result }
      })
    }

    const checkTimer = setTimeout(() => {
      const style = window.getComputedStyle(bait)
      cosmetic = !bait.isConnected || bait.offsetWidth === 0 || bait.offsetHeight === 0
        || style.display === 'none' || style.visibility === 'hidden'
      checked = true
      finish()
    }, 250)
    const timeout = setTimeout(() => finish(true), 5000)
    probe.onload = () => { probeResult = 'loaded'; finish() }
    probe.onerror = () => { probeResult = 'error'; finish() }
    control.onload = () => { controlResult = 'loaded'; finish() }
    control.onerror = () => { controlResult = 'error'; finish() }
    probe.src = '/ads.bundle.js'
    probe.async = true
    control.src = '/favicon.svg'
    document.head.append(probe)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', check, { once: true })
  } else {
    check()
  }
}
