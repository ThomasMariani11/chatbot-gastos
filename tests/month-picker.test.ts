// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MonthPicker } from '../src/MonthPicker';
import { BrandName, withBrand } from '../src/BrandName';

const label = (key: string) => `Mes ${key}`;

describe('MonthPicker: grilla por año', () => {
  let container: HTMLDivElement;
  let root: Root;
  let onChange: ReturnType<typeof vi.fn<(month: string) => void>>;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    onChange = vi.fn<(month: string) => void>();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function render(value = '2026-12', months = ['2025-11', '2026-10', '2026-12', '2027-02']) {
    await act(async () => {
      root.render(h(MonthPicker, { value, onChange, monthsWithData: months, currentMonth: '2026-12', labelForMonth: label }));
    });
  }

  const trigger = () => container.querySelector<HTMLButtonElement>('.month-picker-trigger')!;
  const month = (key: string) => container.querySelector<HTMLButtonElement>(`[aria-label="Mes ${key}"]`)!;
  const yearNav = (text: string) =>
    Array.from(container.querySelectorAll<HTMLButtonElement>('.month-picker-year-nav')).find((b) => b.getAttribute('aria-label')?.startsWith(text))!;

  it('muestra el mes elegido y abre la grilla de 12 meses del año', async () => {
    await render();
    expect(trigger().textContent).toContain('Mes 2026-12');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    await act(async () => trigger().click());
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.querySelectorAll('.month-picker-month')).toHaveLength(12);
    expect(month('2026-12').getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(month('2026-12'));
  });

  it('elige un mes, cierra el panel y devuelve el foco al botón', async () => {
    await render();
    await act(async () => trigger().click());
    await act(async () => month('2026-10').click());
    expect(onChange).toHaveBeenCalledWith('2026-10');
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('marca en gris los meses sin datos y no deja elegir meses futuros sin datos', async () => {
    await render();
    await act(async () => trigger().click());
    expect(month('2026-03').classList.contains('is-empty')).toBe(true);
    await act(async () => month('2026-03').click());
    expect(onChange).toHaveBeenCalledWith('2026-03');

    await act(async () => trigger().click());
    await act(async () => yearNav('Año siguiente').click());
    expect(month('2027-01').getAttribute('aria-disabled')).toBe('true');
    await act(async () => month('2027-01').click());
    expect(onChange).not.toHaveBeenCalledWith('2027-01');
    // Un mes futuro con cuotas cargadas sí se puede elegir.
    expect(month('2027-02').getAttribute('aria-disabled')).toBeNull();
  });

  it('limita la navegación de años al rango con datos', async () => {
    await render();
    await act(async () => trigger().click());
    await act(async () => yearNav('Año anterior').click());
    expect(container.querySelector('.month-picker-year strong')?.textContent).toBe('2025');
    expect(yearNav('Año anterior').disabled).toBe(true);
    await act(async () => yearNav('Año siguiente').click());
    await act(async () => yearNav('Año siguiente').click());
    expect(container.querySelector('.month-picker-year strong')?.textContent).toBe('2027');
    expect(yearNav('Año siguiente').disabled).toBe(true);
  });

  it('Escape cierra sin elegir y las flechas mueven el foco', async () => {
    await render('2026-10');
    await act(async () => trigger().click());
    const grid = container.querySelector('.month-picker-grid')!;
    await act(async () => { grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
    expect(document.activeElement).toBe(month('2026-11'));
    await act(async () => { grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); });
    expect(document.activeElement).toBe(month('2026-07'));
    await act(async () => { grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger());
  });
});

describe('BrandName: "Hormi" naranja y "Guita" negro', () => {
  it('separa el nombre en dos partes con sus clases de color', () => {
    const html = renderToStaticMarkup(h(BrandName));
    expect(html).toContain('<span class="brand-name-hormi">Hormi</span><span class="brand-name-guita">Guita</span>');
  });

  it('withBrand reemplaza cada aparición en un texto y deja igual el resto', () => {
    const html = renderToStaticMarkup(h('p', null, withBrand('Instalá HormiGuita y abrí HormiGuita.')));
    expect(html.match(/brand-name-hormi/g)).toHaveLength(2);
    expect(html.replace(/<[^>]+>/g, '')).toBe('Instalá HormiGuita y abrí HormiGuita.');
    expect(withBrand('Sin marca')).toBe('Sin marca');
  });
});
