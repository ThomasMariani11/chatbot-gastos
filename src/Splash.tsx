import { useState } from 'react';

// Pantalla de inicio. El CSS vive en index.html (se pinta antes de que cargue el bundle);
// este marcado debe coincidir con el de #root allí (lo verifica tests/splash-component.test.ts).
export function Splash({ leaving = false }: { leaving?: boolean }) {
  // Continúa la barra desde donde iba la de index.html en lugar de volver a cero.
  const [barDelay] = useState(() => `-${Math.round(performance.now())}ms`);
  return (
    <div className={leaving ? 'hormiguita-splash hormiguita-splash--leaving' : 'hormiguita-splash'} role="status">
      <svg className="hormiguita-splash__ant" viewBox="60 60 400 380" aria-hidden="true" focusable="false">
        <g transform="translate(-16 -2)">
          <ellipse cx="262" cy="416" rx="150" ry="10" fill="#141414" opacity=".16" />
          <g fill="none" stroke="#141414" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round">
            <path d="M236,330 L180,360 L160,404" />
            <path d="M246,340 L214,372 L200,410" />
            <path d="M262,346 L262,380 L254,412" />
            <path d="M280,340 L312,370 L330,410" />
            <path d="M290,300 Q302,252 262,226" />
            <path d="M250,300 Q228,262 200,224" />
            <path d="M330,230 Q318,172 360,150" />
            <path d="M354,226 Q372,178 420,170" />
          </g>
          <circle cx="360" cy="150" r="9" fill="#141414" />
          <circle cx="420" cy="170" r="9" fill="#141414" />
          <ellipse cx="170" cy="330" rx="76" ry="62" fill="#141414" />
          <ellipse cx="264" cy="318" rx="42" ry="31" fill="#141414" />
          <circle cx="342" cy="276" r="55" fill="#141414" />
          <circle cx="364" cy="264" r="21" fill="#fbf8f1" stroke="#141414" strokeWidth="5" />
          <circle cx="370" cy="268" r="10" fill="#141414" />
          <circle cx="374" cy="264" r="3.5" fill="#fbf8f1" />
          <path d="M354,304 Q372,316 390,300" fill="none" stroke="#f3efe6" strokeWidth="7" strokeLinecap="round" />
          <g className="hormiguita-splash__coin">
            <g transform="rotate(-10 222 148)">
              <ellipse cx="230" cy="154" rx="80" ry="76" fill="#141414" />
              <ellipse cx="222" cy="148" rx="80" ry="76" fill="#ee5a24" stroke="#141414" strokeWidth="8" />
              <ellipse cx="222" cy="148" rx="68" ry="64" fill="none" stroke="#141414" strokeWidth="10" strokeDasharray="2 6" />
              <ellipse cx="222" cy="148" rx="54" ry="51" fill="none" stroke="#141414" strokeWidth="3" />
              <path d="M243,126 A31,31 0 1 0 253,148 L236,148" fill="none" stroke="#141414" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          </g>
        </g>
      </svg>
      <span className="hormiguita-splash__name"><span className="hormiguita-splash__hormi">Hormi</span>Guita</span>
      <span className="hormiguita-splash__track">
        <span className="hormiguita-splash__bar" style={{ animationDelay: barDelay }} />
      </span>
      <span className="hormiguita-splash__label">Abriendo HormiGuita…</span>
    </div>
  );
}
