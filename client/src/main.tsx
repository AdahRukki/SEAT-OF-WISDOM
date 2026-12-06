import { createRoot } from "react-dom/client";
import App from "./App";
import { useEffect } from "react";
import "./index.css";

// Mount immediately. Route bundles and optional Firebase services initialize in
// the background; the public website must not wait for the management portal.
const rootElement = document.getElementById("root")!;

// Render app function
function BootReady() {
  useEffect(() => {
    (window as any).__APP_BOOTED__ = true;
    try { sessionStorage.removeItem('sowa-cache-recovery-attempted'); } catch { /* storage unavailable */ }
  }, []);
  return <App />;
}
function renderApp() { createRoot(rootElement).render(<BootReady />); }

renderApp();

// Register service worker and wire up update detection
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js')
    .then((registration) => {
      console.log('✓ Service worker registered');
      let lastUpdateCheck = 0;
      const checkUpdate = () => {
        if (!navigator.onLine || Date.now() - lastUpdateCheck < 60000) return;
        lastUpdateCheck = Date.now();
        void registration.update().catch(() => {});
      };
      window.addEventListener('online', checkUpdate);
      window.addEventListener('focus', checkUpdate);

      const notifyUpdate = () => {
        window.dispatchEvent(new Event('sw-update-ready'));
      };

      // If there is already a waiting SW on page load, notify immediately
      if (registration.waiting && navigator.serviceWorker.controller) {
        notifyUpdate();
      }

      // Watch for a new SW that finishes installing while this page is open
      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing;
        if (!newWorker) return;

        newWorker.addEventListener('statechange', () => {
          // 'installed' + an existing controller means a new version is waiting
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            notifyUpdate();
          }
        });
      });
    })
    .catch((err) => console.warn('Service worker registration failed:', err));
}
