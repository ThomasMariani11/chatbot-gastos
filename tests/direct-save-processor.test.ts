import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareMessage } from '../supabase/functions/whatsapp-webhook/processor';
import { parseLocalCommand } from '../supabase/functions/whatsapp-webhook/local-commands';
import { BOT_MESSAGES } from '../supabase/functions/whatsapp-webhook/bot-messages';
import type { Job } from '../supabase/functions/whatsapp-webhook/queue';

// Guardado directo (13/12/2026): el procesador real decide 'direct' o 'add' sin red ni IA.
// Datos ficticios.
type Draft = { group_id?: string; version?: number; items?: unknown[]; is_stale?: boolean } | null;

function database(draft: Draft = null) {
  return {
    from(table: string) {
      const data = table === 'whatsapp_links' ? { user_id: 'synthetic-user' }
        : table === 'profiles' ? { role: 'client', subscription_status: 'active', subscription_until: null }
        : table === 'app_settings' ? { whatsapp_responses_enabled: true } : null;
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data, error: null }), in: async () => ({ data: [{ key: 'bot_active', value: 'true' }], error: null }) };
      return chain;
    },
    rpc: async () => ({ data: draft, error: null }),
  } as unknown as Parameters<typeof prepareMessage>[0];
}

const job = (body: string, parsed: unknown = null) => ({
  id: 'synthetic-job', wa_id: 'synthetic-sender', user_id: 'synthetic-user',
  payload: { id: 'synthetic-message', from: 'synthetic-sender', type: 'text', text: { body } },
  attempts: 1, effect_applied: false, parsed_result: parsed, reply_text: null,
}) as Job;

async function prepare(body: string, options: { draft?: Draft; parsed?: unknown } = {}) {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => { throw Error('El guardado directo no usa red'); });
  const beforeAiRequest = vi.fn(async () => {});
  try {
    const action = await prepareMessage(database(options.draft ?? null), job(body, options.parsed ?? null), vi.fn(async () => {}), undefined, beforeAiRequest);
    expect(beforeAiRequest).not.toHaveBeenCalled();
    return action;
  } finally {
    fetchSpy.mockRestore();
  }
}

afterEach(() => { vi.useRealTimers(); });

describe('procesador: guardado directo', () => {
  it('un gasto simple sale como direct, con la respuesta única', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-13T15:00:00Z'));
    const action = await prepare('café 2500 con tarjeta');
    expect(action).toEqual({
      kind: 'direct',
      items: [expect.objectContaining({ kind: 'expense', description: 'Café', totalAmountArs: 2500, currency: 'ARS', category: 'Restaurantes y delivery', occurredOn: '2026-12-13', installments: 1, missingFields: [] })],
      // Formato es-AR (separador de miles y espacio duro después de $), igual que la lista.
      reply_text: '✅ Guardé *Gasto* Café — $\u00a02.500 · Restaurantes y delivery · hoy\n\n¿Está mal? Respondé *DESHACER*.',
    });
  });

  it('con una lista abierta también sale como direct (SQL agrega el aviso)', async () => {
    const action = await prepare('uber 3500', { draft: { group_id: 'g', version: 2, items: [], is_stale: false } });
    expect(action.kind).toBe('direct');
  });

  it.each([
    ['heladera 600000 en 12 cuotas total', 'cuotas'],
    ['gasté 2500 en café y 8000 en super', 'varios'],
    ['café 2.50', 'importe chico'],
    ['alquiler 350000', 'gasto o ingreso'],
    ['gaste 2500', 'genérico'],
  ])('%s va a la lista (%s)', async (body) => {
    const action = await prepare(body);
    expect(action.kind).toBe('add');
  });

  it('una respuesta de IA nunca dispara un guardado directo, aunque traiga marcas inventadas', async () => {
    const parsed = {
      intent: 'add_movements', localParse: true, direct: true,
      movements: [{ kind: 'expense', description: 'Café', totalAmountArs: 2500, currency: 'ARS', occurredOn: '2026-12-13', category: 'Restaurantes y delivery', installments: 1, firstInstallmentMonth: null, confidence: 1, missingFields: [] }],
    };
    const action = await prepare('café dos mil quinientos', { parsed });
    expect(action.kind).toBe('add');
  });

  it('con una lista de más de un día no guarda: pide RETOMAR/DESCARTAR como hoy', async () => {
    const action = await prepare('café 2500', { draft: { group_id: 'g', version: 1, items: [], is_stale: true } });
    expect(action).toEqual({ kind: 'summary' });
  });
});

describe('DESHACER', () => {
  it.each(['DESHACER', 'deshacer', 'Deshacelo', 'deshacé!', '↩️'])('%s es el comando undo', (text) => {
    expect(parseLocalCommand(text)).toEqual({ kind: 'undo' });
  });

  it('no se confunde con DESCARTAR ni con un gasto', () => {
    expect(parseLocalCommand('descartar')).toEqual({ kind: 'discard' });
    expect(parseLocalCommand('deshacer el 2')).toBeNull();
  });

  it('el procesador lo resuelve sin leer la lista ni usar IA', async () => {
    expect(await prepare('deshacer')).toEqual({ kind: 'undo' });
  });

  it('la ayuda explica el guardado al toque y DESHACER', () => {
    expect(BOT_MESSAGES.help).toContain('DESHACER');
    expect(BOT_MESSAGES.help).toContain('CONFIRMAR');
  });
});
