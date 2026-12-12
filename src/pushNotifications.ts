// FE-25: notificaciones push en este dispositivo (permiso, suscripción y baja).
import { supabase } from './supabase';
import type { resolveEnvironment } from './environment';

declare const __APP_CONFIG__: ReturnType<typeof resolveEnvironment>;

export type PushState =
  | 'unsupported' // el navegador no admite push (o falta configuración)
  | 'needs-install' // iPhone/iPad: solo funciona con la app instalada
  | 'denied' // el permiso fue bloqueado
  | 'off'
  | 'on';

type PushEnvironment = {
  window: Window & typeof globalThis;
  navigator: Navigator;
  vapidPublicKey: string;
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ error: unknown }>;
};

function defaultEnvironment(): PushEnvironment {
  return {
    window,
    navigator,
    vapidPublicKey: typeof __APP_CONFIG__ !== 'undefined' ? __APP_CONFIG__.vapidPublicKey ?? '' : '',
    rpc: (name, args) => supabase.rpc(name, args),
  };
}

export function isIos(nav: Navigator): boolean {
  return /iPhone|iPad|iPod/i.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
}

export function isStandalone(win: Window): boolean {
  return win.matchMedia?.('(display-mode: standalone)').matches === true
    || (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function supported(env: PushEnvironment): boolean {
  return Boolean(env.vapidPublicKey) && 'serviceWorker' in env.navigator
    && 'PushManager' in env.window && 'Notification' in env.window;
}

async function registration(env: PushEnvironment): Promise<ServiceWorkerRegistration | null> {
  try {
    return (await env.navigator.serviceWorker.getRegistration()) ?? null;
  } catch {
    return null;
  }
}

export async function getPushState(env: PushEnvironment = defaultEnvironment()): Promise<PushState> {
  if (!supported(env)) return isIos(env.navigator) && !isStandalone(env.window) && env.vapidPublicKey ? 'needs-install' : 'unsupported';
  if (env.window.Notification.permission === 'denied') return 'denied';
  const reg = await registration(env);
  if (!reg) return 'unsupported';
  const subscription = await reg.pushManager.getSubscription();
  return subscription && env.window.Notification.permission === 'granted' ? 'on' : 'off';
}

function applicationServerKey(key: string): Uint8Array<ArrayBuffer> {
  const base64 = key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - key.length % 4) % 4);
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Pide permiso, suscribe este dispositivo y lo guarda en la cuenta. */
export async function enablePush(env: PushEnvironment = defaultEnvironment()): Promise<PushState> {
  if (!supported(env)) return getPushState(env);
  const permission = await env.window.Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
  const reg = await registration(env);
  if (!reg) return 'unsupported';
  const subscription = await reg.pushManager.getSubscription()
    ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(env.vapidPublicKey) });
  const json = subscription.toJSON();
  const { error } = await env.rpc('save_push_subscription', {
    p_endpoint: json.endpoint,
    p_p256dh: json.keys?.p256dh,
    p_auth: json.keys?.auth,
  });
  if (error) {
    await subscription.unsubscribe().catch(() => undefined);
    throw new Error('PUSH_SAVE_FAILED');
  }
  return 'on';
}

/** Quita la suscripción de este dispositivo. */
export async function disablePush(env: PushEnvironment = defaultEnvironment()): Promise<PushState> {
  const reg = await registration(env);
  const subscription = await reg?.pushManager.getSubscription();
  if (subscription) {
    const { error } = await env.rpc('delete_push_subscription', { p_endpoint: subscription.endpoint });
    if (error) throw new Error('PUSH_DELETE_FAILED');
    await subscription.unsubscribe();
  }
  return 'off';
}

/**
 * SEC-07: al cerrar sesión, da de baja las notificaciones de este dispositivo para
 * que no le lleguen a quien entre después. Borra la suscripción en la cuenta (antes
 * del signOut, porque exige sesión) y desuscribe el navegador aunque eso falle; una
 * fila que quede se limpia sola en el próximo envío (404/410). Nunca lanza ni traba
 * el cierre: con errores o sin conexión resuelve al vencer el tope.
 */
export async function releasePushOnSignOut(env: PushEnvironment = defaultEnvironment(), timeoutMs = 3000): Promise<void> {
  const release = (async () => {
    const reg = await registration(env);
    const subscription = await reg?.pushManager.getSubscription();
    if (!subscription) return;
    await Promise.allSettled([
      // Si la llamada fallara en el acto, el navegador igual se desuscribe.
      Promise.resolve().then(() => env.rpc('delete_push_subscription', { p_endpoint: subscription.endpoint })),
      subscription.unsubscribe(),
    ]);
  })().catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => { timer = setTimeout(resolve, timeoutMs); });
  try {
    await Promise.race([release, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * SEC-07: la sesión se cerró sin pasar por el botón (cierre global desde otro
 * dispositivo, token revocado o vencido). Ya no hay sesión para borrar la fila en
 * la cuenta: se desuscribe solo el navegador y la fila se limpia sola en el próximo
 * envío (404/410). Nunca lanza.
 */
export async function unsubscribeBrowserPush(env: PushEnvironment = defaultEnvironment()): Promise<void> {
  try {
    const reg = await registration(env);
    await (await reg?.pushManager.getSubscription())?.unsubscribe();
  } catch {
    // Sin soporte de push o sin conexión: no hay nada más que hacer.
  }
}

type LocalSignOutEnvironment = {
  storage: () => Pick<Storage, 'length' | 'key' | 'removeItem'>;
  reload: () => void;
  /** Avisa a las otras pestañas, por el canal de Supabase de esa clave, que la sesión se cerró. */
  notify: (storageKey: string) => void;
};

const browserLocalSignOut: LocalSignOutEnvironment = {
  storage: () => window.localStorage,
  reload: () => window.location.reload(),
  notify: (storageKey) => {
    const channel = new BroadcastChannel(storageKey);
    channel.postMessage({ event: 'SIGNED_OUT', session: null });
    channel.close();
  },
};

/**
 * SEC-07, punto 2: sale en este dispositivo sin depender del servidor. Borra la
 * sesión que Supabase guarda (`sb-…-auth-token` y su verificador), avisa a las otras
 * pestañas y recarga la app, que arranca sin sesión. No se llama a la librería porque
 * el cierre colgado retiene su candado. Nunca lanza y siempre intenta recargar.
 */
export function forceLocalSignOut(env: LocalSignOutEnvironment = browserLocalSignOut): void {
  try {
    const storage = env.storage();
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && /^sb-.+-auth-token(-code-verifier)?$/.test(key)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
    for (const key of keys) {
      if (key.endsWith('-auth-token')) {
        try { env.notify(key); } catch { /* Sin BroadcastChannel: las otras pestañas lo ven al recargar. */ }
      }
    }
  } catch {
    // Almacenamiento bloqueado: la sesión vive en memoria y la recarga la borra.
  }
  try {
    env.reload();
  } catch {
    // Sin ventana (entorno raro): no hay nada más que hacer.
  }
}

/** Un cierre de Supabase que no lanzó pero devolvió `{ error }` (por ejemplo, sin conexión). */
function returnedError(outcome: unknown): boolean {
  return typeof outcome === 'object' && outcome !== null && 'error' in outcome
    && (outcome as { error: unknown }).error != null;
}

/**
 * Cierra la sesión después de dar de baja las notificaciones de este dispositivo.
 * Si el servidor no contesta en `limitMs`, o el cierre lanza o devuelve un error,
 * sale igual en el dispositivo. El token de renovación puede seguir válido en el
 * servidor hasta que se use o se revoque, pero ya no queda en este dispositivo.
 */
export async function signOutDevice(
  signOut: () => PromiseLike<unknown>,
  env?: PushEnvironment,
  timeoutMs?: number,
  options: { limitMs?: number; forceLocal?: () => void } = {},
): Promise<void> {
  await releasePushOnSignOut(env, timeoutMs);
  const { limitMs = 5000, forceLocal = forceLocalSignOut } = options;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), limitMs); });
  let outcome: unknown;
  try {
    outcome = await Promise.race([Promise.resolve().then(signOut), limit]);
  } catch {
    outcome = 'failed';
  } finally {
    clearTimeout(timer);
  }
  if (outcome === 'timeout' || outcome === 'failed' || returnedError(outcome)) forceLocal();
}
