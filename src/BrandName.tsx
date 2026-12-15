import { Fragment, type ReactNode } from 'react';

// Nombre de la marca con "Hormi" en naranja y "Guita" en negro (decisión del propietario, 14/12/2026):
// el naranja identifica a Hormi. Sobre fondos oscuros o de color usar `onDark`, que hereda el color del texto.
export function BrandName({ upper = false, onDark = false }: { upper?: boolean; onDark?: boolean }) {
  return (
    <span className={onDark ? 'brand-name brand-name-inherit' : 'brand-name'}>
      <span className="brand-name-hormi">{upper ? 'HORMI' : 'Hormi'}</span>
      <span className="brand-name-guita">{upper ? 'GUITA' : 'Guita'}</span>
    </span>
  );
}

// Para textos que vienen de constantes: reemplaza cada "HormiGuita" por <BrandName />.
export function withBrand(text: string): ReactNode {
  const parts = text.split('HormiGuita');
  if (parts.length === 1) return text;
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <BrandName />}
      {part}
    </Fragment>
  ));
}
