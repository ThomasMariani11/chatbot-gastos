import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Política de privacidad provisoria (18/12/2026): página pública que Meta exige para publicar la app.
const html = readFileSync(new URL('../public/privacidad.html', import.meta.url), 'utf8');
const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('public/privacidad.html', () => {
  it('no se publica con datos por completar', () => {
    expect(html).not.toMatch(/\[[A-ZÁÉÍÓÚÑ ]{3,}\]/);
  });

  it('incluye las leyendas obligatorias de la Ley 25.326 y la AAIP', () => {
    expect(text).toContain('a intervalos no inferiores a seis meses');
    expect(text).toContain('artículo 14, inciso 3 de la Ley N° 25.326');
    expect(text).toContain('LA AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326');
  });

  it('declara que es provisoria y nombra a los proveedores que reciben datos', () => {
    expect(text).toContain('Versión provisoria');
    for (const provider of ['Supabase', 'Meta', 'Groq', 'Google', 'GitHub']) expect(text).toContain(provider);
    expect(text).toContain('Estados Unidos');
  });

  it('se abre sin la app: sin scripts, con política de seguridad propia y estilos locales', () => {
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain("default-src 'none'; style-src 'self'");
    expect(html).toContain('href="./legal.css"');
    expect(html).not.toMatch(/style="/);
  });
});
