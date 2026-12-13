import { describe, expect, it } from "vitest";
import {
  checkDirectSave,
  parseDraftMovements,
} from "../supabase/functions/whatsapp-webhook/local-movements";

// Guardado directo (13/12/2026): lo que el parser local guarda sin lista ni CONFIRMAR.
// Frases ficticias. Cada caso fija si se guarda directo, va a la lista (con motivo) o lo
// interpreta la IA (el parser local no lo entiende). Hoy es 13/12/2026.
const TODAY = "2026-12-13";
const check = (text: string) => checkDirectSave(text, TODAY);

type Direct = [text: string, kind: "expense" | "income", amount: number, currency: "ARS" | "USD", description: string, category: string, date?: string];

const DIRECT: Direct[] = [
  ["café 2500", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["cafe 2.500", "expense", 2500, "ARS", "Cafe", "Restaurantes y delivery"],
  ["2500 cafe", "expense", 2500, "ARS", "Cafe", "Restaurantes y delivery"],
  ["$2500 café", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["café $ 2500", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["café 2500!!", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["café 2500 pesos", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["café 2500 ars", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["café 2.5 mil", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["café 2,5k", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["super 15k", "expense", 15000, "ARS", "Super", "Alimentación"],
  ["super 1.5k", "expense", 1500, "ARS", "Super", "Alimentación"],
  ["super 2 lucas", "expense", 2000, "ARS", "Super", "Alimentación"],
  ["super 2 mil", "expense", 2000, "ARS", "Super", "Alimentación"],
  ["nafta 1.500.000", "expense", 1500000, "ARS", "Nafta", "Transporte"],
  ["luz 15000", "expense", 15000, "ARS", "Luz", "Servicios"],
  ["pagué la luz 15000", "expense", 15000, "ARS", "Luz", "Servicios"],
  ["pagué alquiler 350000", "expense", 350000, "ARS", "Alquiler", "Vivienda"],
  ["café 2500 ayer", "expense", 2500, "ARS", "Café", "Restaurantes y delivery", "2026-12-12"],
  ["ayer café 2500", "expense", 2500, "ARS", "Café", "Restaurantes y delivery", "2026-12-12"],
  ["café 2500 el 5/12", "expense", 2500, "ARS", "Café", "Restaurantes y delivery", "2026-12-05"],
  ["netflix 10 usd", "expense", 10, "USD", "Netflix", "Suscripciones"],
  ["netflix usd 10", "expense", 10, "USD", "Netflix", "Suscripciones"],
  ["netflix 10 dólares", "expense", 10, "USD", "Netflix", "Suscripciones"],
  ["netflix u$s 10", "expense", 10, "USD", "Netflix", "Suscripciones"],
  ["spotify 4.99 usd", "expense", 4.99, "USD", "Spotify", "Suscripciones"],
  ["sueldo 900000", "income", 900000, "ARS", "Sueldo", "Sueldo"],
  ["cobré 50000 diseño", "income", 50000, "ARS", "Diseño", "Freelance"],
  ["venta 5000", "income", 5000, "ARS", "Venta", "Ventas"],
  ["vendí bici 80000", "income", 80000, "ARS", "Bici", "Ventas"],
  ["uber 3500", "expense", 3500, "ARS", "Uber", "Transporte"],
  ["sube 5000", "expense", 5000, "ARS", "Sube", "Transporte"],
  ["kiosco 800", "expense", 800, "ARS", "Kiosco", "Alimentación"],
  ["farmacia 4500", "expense", 4500, "ARS", "Farmacia", "Salud"],
  ["café y medialunas 4000", "expense", 4000, "ARS", "Café y medialunas", "Restaurantes y delivery"],
  // El medio de pago no es parte del concepto.
  ["café 2500 con tarjeta", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["café 2500 con débito", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["café 2500 con tarjeta de crédito", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["café 2500 en efectivo", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["café 2500 visa", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["café 2500 mp", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  ["café 2500 con mercado pago", "expense", 2500, "ARS", "Café", "Restaurantes y delivery"],
  // "tarjeta" solo, sin "con", es el pago de la tarjeta.
  ["pago tarjeta 150000", "expense", 150000, "ARS", "Pago tarjeta", "Deudas"],
  // Palabras clave ampliadas: ya no caen en "Otros".
  ["propina 1000", "expense", 1000, "ARS", "Propina", "Restaurantes y delivery"],
  ["abl 8000", "expense", 8000, "ARS", "Abl", "Impuestos"],
  ["multa 20000", "expense", 20000, "ARS", "Multa", "Impuestos"],
  ["prepaga 90000", "expense", 90000, "ARS", "Prepaga", "Salud"],
  ["empanadas 12000", "expense", 12000, "ARS", "Empanadas", "Restaurantes y delivery"],
  ["verduras 6000", "expense", 6000, "ARS", "Verduras", "Alimentación"],
  ["remis 7000", "expense", 7000, "ARS", "Remis", "Transporte"],
  ["gimnasio 25000", "expense", 25000, "ARS", "Gimnasio", "Deporte"],
  ["entradas 30000", "expense", 30000, "ARS", "Entradas", "Ocio"],
  ["útiles 15000", "expense", 15000, "ARS", "Útiles", "Educación"],
];

type ToList = [text: string, reason: string];

const TO_LIST: ToList[] = [
  // Importes raros: centavos, muy chicos o muy grandes.
  ["café 2.50", "amount_low"],
  ["café 2,50", "amount_low"],
  ["super 12.5", "amount_low"],
  ["café 0,5", "amount_low"],
  ["café 99", "amount_low"],
  ["super 1500,50", "amount_cents"],
  ["super 1.500,50", "amount_cents"],
  ["café 99999999", "amount_high"],
  ["auto 5.000.001", "amount_high"],
  ["netflix 0.5 usd", "amount_low"],
  ["notebook 6000 usd", "amount_high"],
  // Fecha futura.
  ["15/12 café 2500", "future_date"],
  // Concepto genérico o faltante.
  ["gaste 2500", "generic"],
  ["me pagaron 20000", "generic"],
  ["gasté en el super", "missing"],
  // Puede ser gasto o ingreso.
  ["alquiler 350000", "ambiguous_kind"],
  ["devolución 3000", "ambiguous_kind"],
  ["cashback 300", "ambiguous_kind"],
  ["regalo para juan 5000", "ambiguous_kind"],
  ["almuerzo con cliente 20000", "ambiguous_kind"],
  // Ahorro, inversión y préstamos.
  ["ahorro 10000", "savings_or_loan"],
  ["inversión 50000", "savings_or_loan"],
  ["plazo fijo 100000", "savings_or_loan"],
  ["presté 5000", "savings_or_loan"],
  ["préstamo 5000", "savings_or_loan"],
  // Más de un movimiento o en cuotas.
  ["gasté 2500 en café y 8000 en super", "several"],
  ["heladera 600000 en 12 cuotas total", "installments"],
];

// El parser local no los entiende: los interpreta la IA (como hoy).
const TO_AI = [
  "café 25OO",
  "café dos mil quinientos",
  "transferí 10000 a mamá",
  "le presté 5000 a juan",
  "café 2500 x2",
  "café 2500 - 300 descuento",
  "¿cuánto gasté?",
  "café 2500 y super 8000",
];

describe("guardado directo: se guarda sin lista", () => {
  it.each(DIRECT)("%s", (text, kind, amount, currency, description, category, date = TODAY) => {
    const result = check(text);
    expect(result).toEqual({
      ok: true,
      movement: expect.objectContaining({
        kind,
        totalAmountArs: amount,
        currency,
        description,
        category,
        occurredOn: date,
        installments: 1,
        missingFields: [],
      }),
    });
  });
});

describe("guardado directo: va a la lista, con motivo", () => {
  it.each(TO_LIST)("%s → %s", (text, reason) => {
    expect(check(text)).toEqual({ ok: false, reason });
  });
});

describe("guardado directo: lo interpreta la IA", () => {
  it.each(TO_AI)("%s", (text) => {
    expect(check(text)).toEqual({ ok: false, reason: "not_local" });
  });
});

describe("la limpieza del concepto vale también para la lista", () => {
  it("quita el medio de pago y el artículo en un lote", () => {
    expect(parseDraftMovements("café 2500 con tarjeta y pagué la luz 15000", TODAY)).toEqual([
      expect.objectContaining({ description: "Café", totalAmountArs: 2500 }),
      expect.objectContaining({ description: "Luz", totalAmountArs: 15000 }),
    ]);
  });

  it("no deja un concepto vacío: si solo había medio de pago, no lo entiende", () => {
    expect(parseDraftMovements("2500 visa", TODAY)).toBeNull();
  });
});
