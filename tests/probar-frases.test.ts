import { describe, expect, it } from 'vitest';
// @ts-expect-error: script de Node sin tipos.
import { describePhrase } from '../scripts/probar-frases.mjs';

// Probador de frases (npm run probar:frases): mismo parser que el webhook, sin red ni base.
describe('probador de frases', () => {
  const today = '2026-12-13';
  it.each([
    ['café 2500', 'direct'],
    ['alquiler 350000', 'list'],
    ['café dos mil quinientos', 'ai'],
    ['DESHACER', 'command'],
    ['hola', 'command'],
  ])('%s → %s', (text, outcome) => {
    expect(describePhrase(text, today).outcome).toBe(outcome);
  });

  it('muestra la respuesta exacta del guardado directo y el motivo de la lista', () => {
    expect(describePhrase('café 2500', today).text).toContain('✅ Guardé *Gasto* Café');
    expect(describePhrase('café 2500', today).text).toContain('DESHACER');
    expect(describePhrase('15/12 café 2500', today).text).toContain('la fecha es futura');
  });
});
