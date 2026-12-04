import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { PwaUpdater } from './pwaUpdateCoordinator';
import { PwaUpdates } from './PwaUpdates';
import { initZoomLock } from './disableZoom';
import { initErrorReporting } from './errorReporting';
import '../app/globals.css';
import '../app/forms.css';
import '../app/interactions.css';
import '../app/movements.css';
import './styles.css';
import './ui.css';
import './summary.css';

// ACC-01: el zoom queda bloqueado por decisión del propietario (sensación de app nativa).
initZoomLock();
// OPS-06: errores no atrapados de la app, sin datos personales.
initErrorReporting();

declare const __BUILD_HASH__: string;
const updater = new PwaUpdater({
  window, document, serviceWorker: import.meta.env.PROD ? navigator.serviceWorker : undefined,
  fetch: window.fetch.bind(window), base: import.meta.env.BASE_URL,
  version: typeof __BUILD_HASH__ !== 'undefined' ? __BUILD_HASH__ : 'dev',
  reload: () => window.location.reload(),
  // Busca versión nueva cada 2 minutos (y al volver a la app) y la aplica sola sin interrumpir:
  // al abrirla o volver a ella, o tras 1 minuto sin tocarla. El aviso con botón queda como
  // respaldo si en 30 minutos no hubo un momento seguro.
  checkIntervalMs: 120_000,
  autoApply: { idleMs: 60_000, promptAfterMs: 30 * 60_000 },
});
createRoot(document.getElementById('root')!).render(
  <StrictMode><PwaUpdates updater={updater}><App /></PwaUpdates></StrictMode>,
);
