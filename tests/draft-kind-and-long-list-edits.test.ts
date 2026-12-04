// Cambio de tipo (gasto ↔ ingreso) desde el chat y correcciones en listas largas. Datos ficticios.
import { describe, expect, it } from 'vitest';
import { parsePendingEdit } from '../supabase/functions/whatsapp-webhook/draft-edit';
import { parseDraftCompletion } from '../supabase/functions/whatsapp-webhook/draft-completion';
import { BOT_MESSAGES } from '../supabase/functions/whatsapp-webhook/bot-messages';
import { looksLikeDraftCorrection } from '../supabase/functions/whatsapp-webhook/draft-corrections';
import { parseDraftMovements } from '../supabase/functions/whatsapp-webhook/local-movements';
import { parseLocalCommand } from '../supabase/functions/whatsapp-webhook/local-commands';

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ position: i + 1, kind: 'expense' as const, description: `Compra ficticia ${i + 1}`, amount: 100 + i, currency: 'ARS', status: 'pending', occurred_on: '2026-12-01' }));
const long = { group_id: 'grupo-ficticio', version: 4, items: items(18) };
const one = { group_id: 'grupo-ficticio', version: 2, items: items(1) };
const edit = (position: number, patch: object, ctx = long) => ({ kind: 'edit', position, group_id: ctx.group_id, version: ctx.version, patch });

describe('cambiar gasto ↔ ingreso desde el chat', () => {
  it.each([
    ['el 15 es ingreso', { kind: 'income' }], ['El 15 es un ingreso', { kind: 'income' }], ['el 15 era un gasto', { kind: 'expense' }],
    ['Cambiá el 15 a ingreso', { kind: 'income' }], ['pasá el 15 a gasto', { kind: 'expense' }], ['el 15: ingreso', { kind: 'income' }],
    ['el 15 fue un egreso', { kind: 'expense' }], ['El 15 tipo ingreso', { kind: 'income' }],
  ])('%s', (raw, patch) => expect(parsePendingEdit(raw, long)).toEqual(edit(15, patch)));

  it('sin número cambia el único pendiente', () => {
    expect(parsePendingEdit('es un ingreso', one)).toEqual(edit(1, { kind: 'income' }, one));
    expect(parsePendingEdit('Pasalo a gasto', one)).toEqual(edit(1, { kind: 'expense' }, one));
  });
  it('sin número y con varios pendientes pide el número sin cambiar nada', () => {
    expect(parsePendingEdit('es un ingreso', long)).toEqual({ kind: 'reply', text: BOT_MESSAGES.kindWithoutNumber });
  });
  it('un número inexistente no inventa destino', () => {
    expect(parsePendingEdit('el 40 es ingreso', long)).toEqual({ kind: 'reply', text: BOT_MESSAGES.itemNotFound });
  });
  it('"el 2: ingreso" no se toma como completar faltantes aunque haya incompletos', () => {
    const ctx = { ...long, items: long.items.map(i => i.position === 3 ? { ...i, amount: null, missing_fields: ['amount'] } : i) };
    expect(parseDraftCompletion('el 15: ingreso', ctx as never, '2026-12-04')).toBeNull();
    expect(parsePendingEdit('el 15: ingreso', ctx as never)).toEqual(edit(15, { kind: 'income' }));
  });
  it('mensajes nuevos que no son correcciones siguen fuera de la ruta de edición', () => {
    expect(parsePendingEdit('pasá 500 a ahorro', one)).toBeNull();
    expect(parsePendingEdit('es un gasto de 500 en pan', one)).toBeNull();
  });
});

describe('listas largas: corregir cualquier ítem, uno o varios por mensaje', () => {
  it('cualquier posición de una lista de 18', () => {
    expect(parsePendingEdit('el 17 fue de 500', long)).toEqual(edit(17, { amount: 500 }));
    expect(parsePendingEdit('el 18 categoría Salud', long)).toEqual(edit(18, { category: 'Salud' }));
  });
  it('varios ítems con campos distintos en un mensaje', () => {
    expect(parsePendingEdit('el 15 categoría Salud y el 16 es ingreso, el 17 fue de 300', long)).toMatchObject({
      kind: 'edit', edits: [{ position: 15, patch: { category: 'Salud' } }, { position: 16, patch: { kind: 'income' } }, { position: 17, patch: { amount: 300 } }],
    });
  });
  it('acepta el monto sin verbo ("el 2 de 300"), como en la prueba del 04/12/2026', () => {
    expect(parsePendingEdit('el 2 de 300', long)).toEqual(edit(2, { amount: 300 }));
    expect(parsePendingEdit('el 2 salió 1.500', long)).toEqual(edit(2, { amount: 1500 }));
    expect(parsePendingEdit('el 1 categoria salud y el 2 de 300', long)).toMatchObject({
      kind: 'edit', edits: [{ position: 1, patch: { category: 'salud' } }, { position: 2, patch: { amount: 300 } }],
    });
    expect(parsePendingEdit('el 2 de ayer', long)?.kind).toBe('reply');
  });
  it('"el número 15", "el nro 15", "el n° 15" y "el #15" valen como "el 15"', () => {
    expect(parsePendingEdit('el número 15 fue de 300', long)).toEqual(edit(15, { amount: 300 }));
    expect(parsePendingEdit('El nro 15 es ingreso', long)).toEqual(edit(15, { kind: 'income' }));
    expect(parsePendingEdit('el n° 15 categoría Salud', long)).toEqual(edit(15, { category: 'Salud' }));
    expect(parsePendingEdit('el #15 fue de 300 y el número 16 de 200', long)).toMatchObject({
      kind: 'edit', edits: [{ position: 15, patch: { amount: 300 } }, { position: 16, patch: { amount: 200 } }],
    });
    expect(looksLikeDraftCorrection('el número 15 fue de 300')).toBe(true);
    expect(parseDraftMovements('el número 15 fue de 300', '2026-12-04')).toBeNull();
    expect(parseLocalCommand('quitá el número 2')).toEqual({ kind: 'remove', position: 2 });
  });
  it('una cláusula inválida o repetida invalida todo el mensaje', () => {
    expect(parsePendingEdit('el 15 categoría Salud y el 16 cualquier cosa', long)?.kind).toBe('reply');
    expect(parsePendingEdit('el 15 es ingreso y el 15 fue de 300', long)?.kind).toBe('reply');
  });
});
