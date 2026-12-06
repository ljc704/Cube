// PWA Service Worker update detector & one-click updater

type UpdateListener = (hasUpdate: boolean) => void;

const listeners = new Set<UpdateListener>();
let waitingWorker: ServiceWorker | null = null;
let initialized = false;
let refreshing = false;

function notify() {
  const hasUpdate = Boolean(waitingWorker);
  listeners.forEach((fn) => fn(hasUpdate));
}

export function initPwaUpdater() {
  if (initialized) return;
  initialized = true;

  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) {
          waitingWorker = reg.waiting;
          notify();
        }

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              waitingWorker = reg.waiting ?? installing;
              notify();
            }
          });
        });

        // Re-check for updates whenever user returns to the app
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {
        // Ignore registration errors in unsupported environments
      });
  });
}

export function subscribePwaUpdate(listener: UpdateListener): () => void {
  listeners.add(listener);
  listener(Boolean(waitingWorker));
  return () => {
    listeners.delete(listener);
  };
}

export function applyPwaUpdate() {
  if (!waitingWorker) {
    window.location.reload();
    return;
  }
  waitingWorker.postMessage({ type: 'SKIP_WAITING' });
}
