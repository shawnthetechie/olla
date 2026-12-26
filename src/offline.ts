import { createSignal } from 'solid-js'
export const [offlineStatus, setOfflineStatus] = createSignal('Preparing the editor for offline use…')

// The server-backed app always reads its access policy from the Rust server.
export async function installOffline() {
  try {
    if (!('serviceWorker' in navigator)) throw Error()
    const registration = await navigator.serviceWorker.register('./sw.js', { scope: './' })
    const ready = await navigator.serviceWorker.ready
    if (ready.scope !== registration.scope) throw Error()
    setOfflineStatus('Ready to work offline. You can add Olla to your home screen from your browser menu.')
  } catch {
    setOfflineStatus('This browser couldn’t prepare the offline editor. Keep this tab open while offline.')
  }
}
