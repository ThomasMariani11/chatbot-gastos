import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/supabase', () => ({ supabase: {} }));
import { forceLocalSignOut, signOutDevice } from '../src/pushNotifications';

// SEC-07, punto 2: si el servidor no contesta el cierre de sesión, el dispositivo
// igual sale. Sin push (no hay service worker en el entorno de prueba). Datos ficticios.
const noPush = { navigator: {}, window: {}, rpc: vi.fn() } as never;

afterEach(() => { vi.useRealTimers(); });

describe('signOutDevice con el servidor colgado', () => {
  it('si signOut no responde a tiempo, cierra la sesión en el dispositivo', async () => {
    vi.useFakeTimers();
    const force = vi.fn();
    const done = signOutDevice(() => new Promise(() => {}), noPush, 3000, { limitMs: 5000, forceLocal: force });
    await vi.advanceTimersByTimeAsync(4999);
    expect(force).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(force).toHaveBeenCalledTimes(1);
  });

  it('si signOut responde a tiempo, no fuerza nada', async () => {
    const force = vi.fn();
    await signOutDevice(async () => ({ error: null }), noPush, 3000, { limitMs: 5000, forceLocal: force });
    expect(force).not.toHaveBeenCalled();
  });

  it('si signOut falla, también cierra en el dispositivo', async () => {
    const force = vi.fn();
    await signOutDevice(async () => { throw new Error('red'); }, noPush, 3000, { limitMs: 5000, forceLocal: force });
    expect(force).toHaveBeenCalledTimes(1);
  });

  it('si signOut devuelve un error sin lanzar (sin conexión), también cierra en el dispositivo', async () => {
    const force = vi.fn();
    await signOutDevice(async () => ({ error: new Error('sin red') }), noPush, 3000, { limitMs: 5000, forceLocal: force });
    expect(force).toHaveBeenCalledTimes(1);
  });
});

describe('forceLocalSignOut', () => {
  it('borra solo la sesión guardada de Supabase y recarga', () => {
    const data = new Map<string, string>([
      ['sb-ficticio-auth-token', '{}'],
      ['sb-ficticio-auth-token-code-verifier', 'x'],
      ['pesito-preferencia', 'se queda'],
    ]);
    const storage = {
      get length() { return data.size; },
      key: (i: number) => [...data.keys()][i] ?? null,
      removeItem: (k: string) => { data.delete(k); },
    };
    const reload = vi.fn();
    const notify = vi.fn();
    forceLocalSignOut({ storage: () => storage, reload, notify });
    expect([...data.keys()]).toEqual(['pesito-preferencia']);
    // Avisa a las otras pestañas por el mismo canal que usa Supabase.
    expect(notify).toHaveBeenCalledExactlyOnceWith('sb-ficticio-auth-token');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('si leer el almacenamiento falla, igual recarga', () => {
    const reload = vi.fn();
    forceLocalSignOut({ storage: () => { throw new Error('SecurityError'); }, reload, notify: vi.fn() });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('nunca lanza, aunque el almacenamiento falle', () => {
    const reload = vi.fn();
    expect(() => forceLocalSignOut({ storage: () => ({ get length(): number { throw new Error('bloqueado'); }, key: () => null, removeItem: () => {} }), reload, notify: vi.fn() })).not.toThrow();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
