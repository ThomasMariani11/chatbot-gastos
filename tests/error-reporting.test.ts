// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/supabase', () => ({ supabase: {} }));
import { createErrorReporter, redactClientError } from '../src/errorReporting';
import { ClientErrorsSummary } from '../src/ClientErrorsSummary';

// OPS-06 (Fase 4, app): reporte mínimo de errores de la PWA. Datos ficticios.
function reporter(over: { session?: boolean; rpcError?: boolean; rpcThrows?: boolean } = {}) {
  const rpc = vi.fn(async () => {
    if (over.rpcThrows) throw new Error('red');
    return { data: !over.rpcError, error: over.rpcError ? { message: 'x' } : null };
  });
  const r = createErrorReporter({ rpc, hasSession: async () => over.session ?? true, version: 'abc1234', screen: () => 'dashboard' });
  return { r, rpc };
}

describe('redactClientError', () => {
  it('quita correos, URLs y números de 4 o más cifras, y recorta', () => {
    const out = redactClientError('Falló para ana@example.com en https://example.test/x?y=1 con 5491100000000 y 1234 pesos ' + 'z'.repeat(300));
    expect(out).not.toMatch(/ana@example\.com|https:\/\/|5491100000000|1234/);
    expect(out.length).toBeLessThanOrEqual(200);
    expect(redactClientError('TypeError: x is undefined')).toBe('TypeError: x is undefined');
  });
});

describe('createErrorReporter', () => {
  it('manda tipo, mensaje limpio, pantalla y versión', async () => {
    const { r, rpc } = reporter();
    await r.report('error', new TypeError('x is undefined'));
    expect(rpc).toHaveBeenCalledWith('report_client_error', { p_kind: 'error', p_message: 'TypeError: x is undefined', p_screen: 'dashboard', p_version: 'abc1234' });
  });

  it('no repite el mismo mensaje y manda como máximo 5 por sesión', async () => {
    const { r, rpc } = reporter();
    await r.report('error', new Error('mismo'));
    await r.report('error', new Error('mismo'));
    for (let i = 0; i < 10; i++) await r.report('unhandledrejection', `distinto ${'abcdefghij'.at(i)}`);
    expect(rpc).toHaveBeenCalledTimes(5);
  });

  it('con errores casi simultáneos tampoco repite ni pasa de 5', async () => {
    const rpc = vi.fn(async () => ({ error: null }));
    const slow = createErrorReporter({ rpc, hasSession: () => new Promise((r) => setTimeout(() => r(true), 20)), version: 'v', screen: () => 's' });
    await Promise.all(Array.from({ length: 10 }, () => slow.report('error', new Error('mismo'))));
    expect(rpc).toHaveBeenCalledTimes(1);
    await Promise.all(Array.from({ length: 10 }, (_, i) => slow.report('error', new Error(`otro ${'abcdefghij'.at(i)}`))));
    expect(rpc).toHaveBeenCalledTimes(5);
  });

  it('también limpia correos con letras con acento', () => {
    expect(redactClientError('Falló para josé.núñez@ejemplo.com.ar')).not.toMatch(/josé|núñez|ejemplo/);
  });

  it('ignora el ruido del navegador y de la red sin gastar el tope de la sesión', async () => {
    const { r, rpc } = reporter();
    for (const noise of ['ResizeObserver loop completed with undelivered notifications.', 'ResizeObserver loop limit exceeded',
      'Script error.', new TypeError('Failed to fetch'), new TypeError('NetworkError when attempting to fetch resource.'), new TypeError('Load failed')]) {
      await r.report('error', noise);
    }
    expect(rpc).not.toHaveBeenCalled();
    for (let i = 0; i < 5; i++) await r.report('error', new Error(`real ${'abcde'.at(i)}`));
    expect(rpc).toHaveBeenCalledTimes(5);
  });

  it('sin sesión no manda nada', async () => {
    const { r, rpc } = reporter({ session: false });
    await r.report('error', new Error('x'));
    expect(rpc).not.toHaveBeenCalled();
  });

  it('nunca lanza, aunque falle el envío', async () => {
    await expect(reporter({ rpcThrows: true }).r.report('render', new Error('x'))).resolves.toBeUndefined();
    await expect(reporter({ rpcError: true }).r.report('render', new Error('y'))).resolves.toBeUndefined();
    await expect(reporter().r.report('error', undefined)).resolves.toBeUndefined();
  });
});

describe('Panel: errores de la app', () => {
  it('muestra la cantidad de las últimas 24 h y los mensajes recientes', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const node = document.createElement('div');
    const root = createRoot(node);
    const load = vi.fn(async () => ({ last_24h: 2, recent: [{ at: '2026-11-30T12:00:00Z', kind: 'error', message: 'TypeError: x', screen: 'dashboard', version: 'abc1234' }] }));
    await act(async () => root.render(h(ClientErrorsSummary, { load })));
    expect(node.textContent).toContain('Errores de la app (24 h): 2');
    expect(node.textContent).toContain('TypeError: x');
    // La fecha de cada error, en hora argentina (12:00 UTC = 09:00).
    expect(node.textContent).toContain('30/11 09:00');
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });

  it('si no se puede leer, lo dice sin romper el panel', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const node = document.createElement('div');
    const root = createRoot(node);
    await act(async () => root.render(h(ClientErrorsSummary, { load: async () => { throw new Error('PRIVATE_DETAIL'); } })));
    expect(node.textContent).toContain('No pude leer los errores de la app');
    expect(node.textContent).not.toContain('PRIVATE_DETAIL');
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });
});

describe('SEC-26 y conexión', () => {
  it('las ventanas de WhatsApp en escritorio cortan el vínculo con Pesito', () => {
    for (const file of ['src/Dashboard.tsx', 'src/Settings.tsx']) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).toMatch(/window\.open\(waUrl, '_blank'\);[\s\S]{0,120}try \{ if \(win\) win\.opener = null; \} catch/);
    }
  });

  it('el arranque y los errores de pantalla reportan', () => {
    expect(readFileSync('src/main.tsx', 'utf8')).toMatch(/initErrorReporting\(\)/);
    expect(readFileSync('src/lazyWithRetry.tsx', 'utf8')).toMatch(/reportRenderError\(/);
  });
});
