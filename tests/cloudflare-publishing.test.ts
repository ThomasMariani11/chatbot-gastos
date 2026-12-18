import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { browserContentSecurityPolicy } from '../src/browser-security';

const read = (file: string) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

describe('publicación en Cloudflare Pages', () => {
  const headers = read('public/_headers');
  const workflow = read('.github/workflows/deploy-pages.yml');

  it('envía las cabeceras de seguridad sin duplicar ni contradecir la CSP del HTML', () => {
    expect(headers).toContain("Content-Security-Policy: frame-ancestors 'none'");
    expect(headers).toContain('Strict-Transport-Security: max-age=31536000');
    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(headers).toContain('Referrer-Policy:');
    expect(headers).toContain('Permissions-Policy:');
    // frame-ancestors no se puede poner en un <meta>; la CSP del HTML no debe declararlo.
    expect(browserContentSecurityPolicy('https://abc.supabase.co')).not.toContain('frame-ancestors');
  });

  it('no guarda en caché lo que decide la versión y deja inmutables los assets con hash', () => {
    for (const path of ['/index.html', '/sw.js', '/version.json', '/manifest.webmanifest']) {
      expect(headers).toMatch(new RegExp('^' + path.replace('.', '\\.') + '\\n  Cache-Control: no-cache$', 'm'));
    }
    expect(headers).toMatch(/^\/assets\/\*\n  Cache-Control: public, max-age=31536000, immutable$/m);
  });

  it('el workflow compila las dos rutas base y publica en Cloudflare solo con secretos y versión exacta', () => {
    expect(workflow).toContain('PWA_BASE: /chatbot-gastos/');
    expect(workflow).toContain('PWA_BASE: /\n');
    expect(workflow).toMatch(/npx --yes wrangler@\d+\.\d+\.\d+ pages deploy dist --project-name hormiguita-app --branch main --commit-hash "\$GITHUB_SHA"/);
    expect(workflow).toMatch(/wrangler@\d+\.\d+\.\d+ pages project create hormiguita-app --production-branch main/);
    expect(workflow).toContain('secrets.CLOUDFLARE_API_TOKEN');
    expect(workflow).toContain('secrets.CLOUDFLARE_ACCOUNT_ID');
    expect(workflow).toContain('exit 0');
  });

  it('todas las Actions están fijadas por SHA', () => {
    const uses = [...workflow.matchAll(/^\s*-?\s*uses: (\S+)/gm)].map(m => m[1]);
    expect(uses.length).toBeGreaterThan(5);
    for (const use of uses) expect(use).toMatch(/@[a-f0-9]{40}$/);
  });
});
