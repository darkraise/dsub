// Capture the browser's one-shot prompt before the settings screen mounts.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  window.dsubInstallPrompt = event
  window.dispatchEvent(new Event('dsub:install'))
})
window.addEventListener('appinstalled', () => {
  delete window.dsubInstallPrompt
  window.dispatchEvent(new Event('dsub:install'))
})
if (window.isSecureContext && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
