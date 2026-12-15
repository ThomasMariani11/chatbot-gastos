import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from './Icons';

const SHORT_MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function keyFor(year: number, monthIndex: number) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

type MonthPickerProps = {
  value: string;
  onChange: (month: string) => void;
  /** Meses con movimientos o cuotas (YYYY-MM), más el actual y el elegido. */
  monthsWithData: string[];
  currentMonth: string;
  labelForMonth: (month: string) => string;
};

// Selector de mes en grilla por año (14/12/2026): reemplaza la lista desplegable.
// Meses futuros sin datos quedan deshabilitados; los pasados sin datos se ven en gris pero se pueden elegir.
export function MonthPicker({ value, onChange, monthsWithData, currentMonth, labelForMonth }: MonthPickerProps) {
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(() => Number(value.slice(0, 4)));
  const [focusIndex, setFocusIndex] = useState(() => Number(value.slice(5, 7)) - 1);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const monthRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const withData = useMemo(() => new Set(monthsWithData), [monthsWithData]);
  const currentYear = Number(currentMonth.slice(0, 4));
  const { minYear, maxYear } = useMemo(() => {
    const years = monthsWithData.map((m) => Number(m.slice(0, 4))).filter(Number.isFinite);
    years.push(currentYear, Number(value.slice(0, 4)));
    return { minYear: Math.min(...years), maxYear: Math.max(...years) };
  }, [monthsWithData, currentYear, value]);

  const isDisabled = (key: string) => key > currentMonth && !withData.has(key);

  function openPicker() {
    setViewYear(Number(value.slice(0, 4)));
    setFocusIndex(Number(value.slice(5, 7)) - 1);
    setOpen(true);
  }

  function closePicker(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }

  // Al abrir o cambiar de año, el foco va al mes activo de la grilla.
  useEffect(() => {
    if (!open) return;
    monthRefs.current[focusIndex]?.focus();
  }, [open, focusIndex, viewYear]);

  // Clic o toque afuera cierra el panel sin mover el foco.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  function choose(key: string) {
    if (isDisabled(key)) return;
    onChange(key);
    closePicker(true);
  }

  function onGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 };
    if (event.key in moves) {
      event.preventDefault();
      const next = focusIndex + moves[event.key];
      if (next < 0 && viewYear > minYear) {
        setViewYear(viewYear - 1);
        setFocusIndex(next + 12);
      } else if (next > 11 && viewYear < maxYear) {
        setViewYear(viewYear + 1);
        setFocusIndex(next - 12);
      } else {
        setFocusIndex(Math.min(11, Math.max(0, next)));
      }
    } else if (event.key === 'Home') {
      event.preventDefault();
      setFocusIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setFocusIndex(11);
    }
  }

  return (
    <div
      className="month-picker"
      ref={rootRef}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          closePicker(true);
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="month-picker-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Mes: ${labelForMonth(value)}. Cambiar mes`}
        onClick={() => (open ? closePicker(false) : openPicker())}
      >
        <span>{labelForMonth(value)}</span>
        <Icon name="chevronDown" size={16} />
      </button>
      {open && (
        <div className="month-picker-panel" role="dialog" aria-label="Elegir mes">
          <div className="month-picker-year">
            <button
              type="button"
              className="month-picker-year-nav"
              aria-label={`Año anterior (${viewYear - 1})`}
              disabled={viewYear <= minYear}
              onClick={() => setViewYear(viewYear - 1)}
            >
              ‹
            </button>
            <strong aria-live="polite">{viewYear}</strong>
            <button
              type="button"
              className="month-picker-year-nav"
              aria-label={`Año siguiente (${viewYear + 1})`}
              disabled={viewYear >= maxYear}
              onClick={() => setViewYear(viewYear + 1)}
            >
              ›
            </button>
          </div>
          <div className="month-picker-grid" role="group" aria-label={`Meses de ${viewYear}`} onKeyDown={onGridKeyDown}>
            {SHORT_MONTHS.map((short, index) => {
              const key = keyFor(viewYear, index);
              const selected = key === value;
              const disabled = isDisabled(key);
              const classes = ['month-picker-month'];
              if (selected) classes.push('is-selected');
              if (!withData.has(key)) classes.push('is-empty');
              if (key === currentMonth) classes.push('is-current');
              return (
                <button
                  key={key}
                  ref={(el) => { monthRefs.current[index] = el; }}
                  type="button"
                  className={classes.join(' ')}
                  aria-label={labelForMonth(key)}
                  aria-pressed={selected}
                  aria-current={key === currentMonth ? 'date' : undefined}
                  aria-disabled={disabled || undefined}
                  tabIndex={index === focusIndex ? 0 : -1}
                  onFocus={() => setFocusIndex(index)}
                  onClick={() => choose(key)}
                >
                  {short}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
