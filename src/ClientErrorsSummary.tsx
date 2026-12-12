// OPS-06 (Fase 4, app): resumen de errores de la PWA para el panel del bot (solo admin con MFA).
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

type Recent = { at: string; kind: string; message: string; screen: string | null; version: string | null };
export type ClientErrorSummary = { last_24h: number; recent: Recent[] };

async function realLoad(): Promise<ClientErrorSummary> {
  const { data, error } = await supabase.rpc('client_error_summary');
  if (error || !data) throw new Error('CLIENT_ERRORS_READ');
  return data as ClientErrorSummary;
}

const KIND: Record<string, string> = { error: 'Error', unhandledrejection: 'Promesa', render: 'Pantalla' };

// Día y hora en Argentina, por ejemplo "30/11 09:00".
const WHEN = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const when = (at: string) => { const d = new Date(at); return Number.isNaN(d.getTime()) ? '' : WHEN.format(d).replace(',', ''); };

export function ClientErrorsSummary({ load = realLoad }: { load?: () => Promise<ClientErrorSummary> }) {
  const [summary, setSummary] = useState<ClientErrorSummary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    load().then((s) => { if (active) setSummary(s); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [load]);

  if (failed) return <p className="bot-ops-meta" role="status">No pude leer los errores de la app.</p>;
  if (!summary) return null;
  return (
    <section className="bot-ops-quota" aria-label="Errores de la app">
      <h3>Errores de la app (24 h): {summary.last_24h}</h3>
      {summary.recent.length > 0 && (
        <ul className="bot-ops-top">
          {summary.recent.map((r, i) => (
            <li key={`${r.at}-${i}`}>
              {when(r.at)} · {KIND[r.kind] ?? r.kind} · {r.message}{r.screen ? ` · ${r.screen}` : ''}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
