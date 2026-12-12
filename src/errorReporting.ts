// OPS-06 (Fase 4, app): reporte mínimo de errores de la PWA a la propia base (migración 059).
// Sin datos personales: tipo, mensaje corto limpiado, pantalla y versión. Nunca lanza ni bloquea la app.
import { supabase } from './supabase';

export type ClientErrorKind = 'error' | 'unhandledrejection' | 'render';

type Rpc = (name: string, args: Record<string, unknown>) => PromiseLike<{ error: unknown }>;

/** Misma limpieza que la base: correos, URLs y números de 4 o más cifras se reemplazan por "…". */
export function redactClientError(text: string, max = 200): string {
  return text
    .replace(/[\p{L}\p{N}_.%+-]+@[\p{L}\p{N}_.-]+/gu, '…')
    .replace(/https?:\/\/\S+/g, '…')
    .replace(/\d[\d.,]{3,}/g, '…')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function describe(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  if (typeof error === 'string') return error;
  return 'Error sin descripción';
}

const MAX_PER_SESSION = 5;

// Ruido del navegador y cortes de red: no son fallas de HormiGuita y no deben gastar el tope de la sesión.
const NOISE = [
  /ResizeObserver loop/i,
  /^Script error\.?$/i,
  /Failed to fetch/i,
  /NetworkError when attempting to fetch/i,
  /^TypeError: Load failed$/i,
  /^Load failed$/i,
];

export function createErrorReporter(deps: {
  rpc: Rpc;
  hasSession: () => Promise<boolean>;
  version: string;
  screen: () => string;
}) {
  const seen = new Set<string>();
  return {
    async report(kind: ClientErrorKind, error: unknown): Promise<void> {
      try {
        const message = redactClientError(describe(error)) || 'Sin mensaje';
        if (NOISE.some((pattern) => pattern.test(message))) return;
        const key = `${kind}:${message}`;
        if (seen.has(key) || seen.size >= MAX_PER_SESSION) return;
        // Se reserva antes de esperar la sesión: errores casi simultáneos no se repiten ni pasan el tope.
        seen.add(key);
        if (!(await deps.hasSession())) {
          seen.delete(key);
          return;
        }
        await deps.rpc('report_client_error', {
          p_kind: kind,
          p_message: message,
          p_screen: redactClientError(deps.screen(), 40),
          p_version: deps.version,
        });
      } catch {
        // Reportar un error nunca puede generar otro.
      }
    },
  };
}

declare const __BUILD_HASH__: string;
let shared: ReturnType<typeof createErrorReporter> | null = null;

function reporter() {
  shared ??= createErrorReporter({
    rpc: (name, args) => supabase.rpc(name, args),
    hasSession: async () => Boolean((await supabase.auth.getSession()).data.session),
    version: typeof __BUILD_HASH__ !== 'undefined' ? __BUILD_HASH__ : 'dev',
    screen: () => (typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '') || 'inicio' : 'inicio'),
  });
  return shared;
}

/** Errores de una pantalla atrapados por ScreenErrorBoundary. */
export function reportRenderError(error: unknown): void {
  void reporter().report('render', error);
}

/** Escucha errores no atrapados de la página. */
export function initErrorReporting(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('error', (event) => { void reporter().report('error', event.error ?? event.message); });
  window.addEventListener('unhandledrejection', (event) => { void reporter().report('unhandledrejection', event.reason); });
}
