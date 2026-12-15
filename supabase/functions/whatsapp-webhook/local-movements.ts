import { hasUnparsedNumberWords } from "./spoken-amounts.ts";
import type { ExtractedMovement } from "./movement-types.ts";
import { looksLikeDraftCorrection } from "./draft-corrections.ts";
import {
  categoryFamily,
  categoryFor,
  matchingCategories,
  hasLegacyKeyword,
} from "./category-rules.ts";

const normalize = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const expenseAction = /^(?:gaste|pague|compre|abone|cargue|gasto)\b\s*/;
const incomeAction =
  /^(?:me\s+(?:ingreso|ingresaron|pagaron|transfirieron|depositaron|acreditaron)|cobre|recibi|vendi|ingreso)\b\s*/;
const startsMovement =
  /^(?:(?:gaste|pague|compre|abone|cargue|gasto|cobre|recibi|vendi|ingreso|sueldo|salario|haberes|venta)\b|me\s+(?:ingreso|ingresaron|pagaron|transfirieron|depositaron|acreditaron)\b|(?:ars|usd|u\$s|us\$|\$)?\s*\d)/i;
const moneyPattern =
  /(?:(?:ars|usd|u\$s|us\$|\$)\s*)?(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?:\s*(?:k|mil|lucas?))?(?:\s*(?:pesos?(?:\s+argentinos?)?|ars|usd|d[oó]lar(?:es)?(?:\s+estadounidenses?)?))?/gi;

// Fuera del contrato ARS/USD: no convertir marcadores explícitos por defecto.
// Lista acotada de códigos/calificadores; no es un detector universal de monedas.
const unsupportedCurrency =
  /\b(?:cad|aud|nzd|cop|clp|uyu|mxn|chf|pen|jpy|cny|bob|pyg|vef|ves|dkk|nok|sek|inr|rub|krw|crc|gtq|hnl|nio|dop|cup)\s*\$?\s*\d|\d[\d.,]*\s*(?:cad|aud|nzd|cop|clp|uyu|mxn|chf|pen|jpy|cny|bob|pyg|vef|ves|dkk|nok|sek|inr|rub|krw|crc|gtq|hnl|nio|dop|cup|soles?|bolivianos?|coronas?|yuan(?:es)?)\b/;
const foreignCurrency =
  /\b(?:pesos?|dolares?)\s+(?:de(?:\s+los)?\s+)?(?:canadienses?|canada|australianos?|australia|neozelandeses?|nueva zelanda|colombianos?|colombia|chilenos?|chile|uruguayos?|uruguay|mexicanos?|mexico|cubanos?|cuba|dominicanos?|republica dominicana)\b|\bdolares?\s+argentinos?\b|\bpesos?\s+estadounidenses?\b/;

// El medio de pago no es parte del concepto: "café con tarjeta" → "café".
// "tarjeta" sola no se quita ("pago tarjeta" es el pago de la tarjeta).
const PAYMENT_METHOD =
  /\s*(?:\b(?:con|en|por|v[ií]a)\s+(?:(?:la|el)\s+)?(?:tarjeta(?:\s+de\s+(?:cr[eé]dito|d[eé]bito))?|d[eé]bito|cr[eé]dito|efectivo|transferencia|mercado\s*pago|mp|qr|visa|master(?:card)?|amex|naranja|cabal)|\b(?:visa|master(?:card)?|amex|naranja|cabal|mp|mercado\s*pago|efectivo|d[eé]bito|cr[eé]dito|qr))\s*$/i;
const LEADING_ARTICLE = /^(?:el|la|los|las|un|una|unos|unas)\s+/i;

export function cleanConcept(description: string): string {
  let text = description.trim();
  for (let previous = ""; previous !== text;) {
    previous = text;
    text = text.replace(PAYMENT_METHOD, "").trim();
  }
  return text.replace(LEADING_ARTICLE, "").trim();
}

function validDate(value: string): boolean {
  const date = new Date(`${value}T12:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}

function dateIn(text: string, today: string) {
  if (!validDate(today)) return null;
  const dates = [
    ...text.matchAll(
      /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{4})?|hoy|ayer|anteayer)\b/gi,
    ),
  ];
  if (dates.length > 1) return null;
  if (!dates.length) return { text, occurredOn: today };
  const match = dates[0];
  const before = text.slice(0, match.index);
  const after = text.slice(match.index! + match[0].length);
  const marker = before.match(
    /\b(?:el(?:\s+d[ií]a)?|(?:con\s+)?fecha(?:\s+del)?|d[ií]a)\s*$/i,
  );
  const relative = /^(hoy|ayer|anteayer)$/.test(normalize(match[0]));
  // DD/MM puede ser una referencia/modelo. Sin marcador, solo al inicio;
  // Una fecha completa final conserva el formato ya documentado. Lo demás se deriva.
  if (
    !relative && !marker && before.trim() &&
    !(/^(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})$/.test(match[0]) &&
      !after.trim())
  ) return null;
  let occurredOn = normalize(match[0]);
  if (/^(hoy|ayer|anteayer)$/.test(occurredOn)) {
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(
      date.getUTCDate() -
        (occurredOn === "ayer" ? 1 : occurredOn === "anteayer" ? 2 : 0),
    );
    occurredOn = date.toISOString().slice(0, 10);
  } else if (occurredOn.includes("/")) {
    const [day, month, year = today.slice(0, 4)] = occurredOn.split("/");
    occurredOn = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  if (!validDate(occurredOn)) return null;
  return {
    text: `${marker ? before.slice(0, marker.index) : before} ${after}`.trim(),
    occurredOn,
  };
}

// Gramática conservadora: si queda un número/dato sin entender, se deriva el
// mensaje completo. Nunca tomar el primer número y descartar el resto.
export function parseDeterministicMovement(
  raw: string,
  today: string,
  allowMissingAmount = false,
  allowBareAmount = false,
): ExtractedMovement | null {
  let text = raw.trim().replace(/[.!]+$/, "").trim();
  const normalized = normalize(text);
  if (
    !text || looksLikeDraftCorrection(text) || /[?¿]/.test(text) ||
    unsupportedCurrency.test(normalized) || foreignCurrency.test(normalized) ||
    /\b(no|nunca|quizas|tal vez|creo|si|cuanto|como|donde|cuando|cual|cuales|mostra|mostrame|decime|dime|pasame|ayuda|explicame|cancela|cancelar|cancelalo|cancelame|anula|anular|anulalo|anulame|confirmar|quitar|borrar|saca|sacame|quita|quitame|borra|borrame|elimina|eliminame|descartar|descartalo|cambia|corregi|modifica|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|semana|mes|eur|euros?|brl|reales|gbp|uruguayos|chilenos|mexicanos|guaranies|yenes)\b/
      .test(normalized) ||
    /\b(voy a|tengo que|debo|quiero|podria|deberia|iba a|me deben|por cobrar|por pagar|cada cuota|por cuota|de las cuales|en total entre)\b/
      .test(normalized)
  ) return null;
  const dated = dateIn(text, today);
  if (!dated) return null;
  text = dated.text;
  const start = normalize(text);
  const expense = start.match(expenseAction);
  const income = start.match(incomeAction);
  const namedIncome = /^(sueldo|salario|haberes|venta)\b/.test(start);
  const kind = income || namedIncome ? "income" : "expense";
  const action = income ?? expense;
  if (action) text = text.slice(action[0].length).trim();
  // Sin dirección, una transferencia/depósito puede ser entre cuentas propias.
  if (!action && /\b(transferencia|deposito)\b/.test(normalize(text))) {
    return null;
  }

  let installments = 1;
  if (/\bcuotas?\b/.test(normalize(text))) {
    const quota = text.match(/\b(?:en\s+)?(\d{1,2})\s+cuotas\b/i);
    if (!quota || kind === "income" || !/\btotal\b/i.test(text)) return null;
    installments = Number(quota[1]);
    if (installments < 2 || installments > 60) return null;
    text = text.replace(quota[0], " ").replace(
      /\b(?:por\s+un\s+)?total(?:\s+de)?\b/i,
      " ",
    ).trim();
    if (/\bcuotas?\b/.test(text)) return null;
  }
  const amounts = [...text.matchAll(moneyPattern)];
  const missingAmount = allowMissingAmount && amounts.length === 0 &&
    Boolean(action) && installments === 1;
  if (!missingAmount && amounts.length !== 1) return null;
  const match = amounts[0] ?? { 0: "", index: text.length },
    index = match.index!;
  // No aceptar fragmentos de números mal escritos, negativos, fechas o modelos.
  if (
    !missingAmount && (/[\p{L}\p{N}.,/+$-]/u.test(text[index - 1] ?? "") ||
      /[\p{L}\p{N}.,/]/u.test(text[index + match[0].length] ?? ""))
  ) return null;
  const token = normalize(match[0]);
  if (
    !missingAmount && /^\d[\d.,]*$/.test(token) &&
    /\b(iphone|galaxy|modelo|colectivo|ruta)\s*$/.test(
      normalize(text.slice(0, index)),
    )
  ) return null;
  const usd = /usd|u\$s|us\$|dolar(?:es)?/.test(token);
  const ars = /ars|pesos?/.test(token);
  if (usd && ars) return null;
  const number = token.match(/\d[\d.,]*/)?.[0];
  if (!number && !missingAmount) return null;
  const numeric = /^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(number ?? "")
    ? number!.replaceAll(".", "").replace(",", ".")
    : number?.replace(",", ".") ?? "";
  const amount = Math.round(
    Number(numeric) *
      (/\b(k|mil|lucas?)\b/.test(token.replace(number ?? "", " ")) ? 1000 : 1) *
      100,
  ) / 100;
  if (
    !missingAmount &&
    (!Number.isFinite(amount) || amount <= 0 || amount >= 1e12)
  ) return null;
  let description = cleanConcept(
    `${text.slice(0, index)} ${text.slice(index + match[0].length)}`
      .replace(/\s+/g, " ").trim()
      .replace(/^(?:en|de|por)\s+/i, "")
      .replace(/\s+(?:en|de|por)$/i, "").trim(),
  );
  if (
    /\d|[$€£/]/.test(description) ||
    /\b(ars|usd|pesos?|dolar(?:es)?|total|cuotas?)\b/.test(
      normalize(description),
    )
  ) return null;
  if (!action && !namedIncome) {
    if (!description && !allowBareAmount) return null;
    if (
      description &&
      (/^(?:me|se|nos|le|les)\b/.test(normalize(description)) ||
        /\b(tuve|tengo|tenia|tendre|gane|facture|encontre|perdi|devolvi|devolvieron|reintegro|sobro|faltan|falta|quedan|deben|debo|deuda|deudas|precio|precios|cuesta|vale|costaria|costara|seria|fue|eran|ejemplo|cotizacion|presupuesto|pendiente|pendientes)\b/
          .test(normalize(description)) ||
        /\b(gaste|pague|compre|cobre|ingreso|ingresaron|recibi|transferi|deposite|pagar|gastar|cobrar|gastado|pagado|gastamos|pagamos|cobramos|gastos|ingresos|cancela|cancelar|cancelame|cancelalo|anula|anular|anulame|anulalo|quita|quitar|quitame|borra|borrar|borrame|elimina|eliminar|eliminame|saca|sacar|sacame|descartar|descartalo)\b/
          .test(normalize(description)))
    ) return null;
  }
  // No absorber magnitudes/fracciones desconocidas dentro del concepto.
  if (hasUnparsedNumberWords(description)) return null;
  // Un segundo verbo sin separador puede indicar otra operación incompleta.
  if (
    /\b(gaste|pague|compre|cobre|ingreso|ingresaron|recibi|me pagaron|me transfirieron)\b/
      .test(normalize(description))
  ) return null;
  // Conceptos de la misma familia (p. ej. Alimentación y Restaurantes) se agrupan.
  // Solo cuentan las partes con una palabra clave que ya se reconocía antes de
  // BE-20; las demás se ignoran como antes "Otros", para no usar más IA que hoy.
  const knownCategories = new Set(
    description.split(/\s+y\s+/i)
      .filter((part) => hasLegacyKeyword(part, kind))
      .map((part) => categoryFor(part, kind))
      .filter((category) => category !== "Otros")
      .map((category) => categoryFamily(category, kind)),
  );
  if (knownCategories.size > 1) return null;
  const missingDescription = missingAmount && !description;
  if (missingDescription) description = "Concepto pendiente";
  if (!description) {
    description = kind === "expense" ? "Gasto general" : "Ingreso general";
  }
  description = description.charAt(0).toUpperCase() + description.slice(1);
  let category = categoryFor(description, kind);
  // "vendí bici" es una venta aunque el concepto no lo diga.
  if (category === "Otros" && /^vendi\b/.test(income?.[0] ?? "")) {
    category = "Ventas";
  }
  return {
    kind,
    description,
    totalAmountArs: missingAmount ? null : amount,
    currency: usd ? "USD" : "ARS",
    occurredOn: dated.occurredOn,
    category,
    installments,
    firstInstallmentMonth: installments > 1
      ? dated.occurredOn.slice(0, 7)
      : null,
    confidence: 0.95,
    missingFields: missingAmount
      ? (missingDescription ? ["amount", "description"] : ["amount"])
      : [],
  };
}

export function parseDeterministicMovements(
  text: string,
  today: string,
  allowMissingAmount = false,
): ExtractedMovement[] | null {
  // No separar decimales ni conceptos como "pan y leche". Las comas/y solo
  // abren otra operación cuando sigue un importe o una acción reconocida.
  const parts: string[] = [];
  let from = 0;
  for (const separator of text.matchAll(/\r?\n|;|,\s*|\s+y\s+/gi)) {
    const index = separator.index!;
    const rest = text.slice(index + separator[0].length).trimStart();
    const decimal = separator[0] === "," && /\d/.test(text[index - 1] ?? "") &&
      /^\d/.test(rest);
    if (
      decimal ||
      (!/\n|;/.test(separator[0]) && !startsMovement.test(normalize(rest)))
    ) continue;
    parts.push(text.slice(from, index));
    from = index + separator[0].length;
  }
  parts.push(text.slice(from));
  const multi = parts.length > 1;
  const results: ExtractedMovement[] = [];
  const hadBareAmount: boolean[] = [];
  for (const part of parts) {
    const cleaned = part.trim().replace(/^(?:[-•]\s+|\d+[.)]\s+)/, "");
    if (!cleaned) return null;
    const norm = normalize(cleaned);
    const hasAction = expenseAction.test(norm) || incomeAction.test(norm) ||
      /^(sueldo|salario|haberes|venta)\b/.test(norm);
    const movement = parseDeterministicMovement(
      cleaned,
      today,
      allowMissingAmount,
      multi,
    );
    if (!movement) return null;
    hadBareAmount.push(
      !hasAction &&
        (movement.description === "Gasto general" ||
          movement.description === "Ingreso general"),
    );
    // No heredar silenciosamente el tipo en una lista de ingresos abreviada.
    if (
      results.at(-1)?.kind === "income" &&
      !expenseAction.test(normalize(cleaned)) && movement.kind !== "income"
    ) return null;
    // En continuaciones sin verbo, no adivinar si una fecha/moneda aplica
    // también al resto de la frase ("ayer gasté 100 super y 200 nafta").
    const previous = results.at(-1);
    if (
      previous && !expenseAction.test(normalize(cleaned)) &&
      !incomeAction.test(normalize(cleaned)) &&
      (previous.occurredOn !== movement.occurredOn ||
        previous.currency !== movement.currency)
    ) return null;
    results.push(movement);
  }
  if (!results.length) return null;

  if (multi) {
    const isGeneric = (desc: string) =>
      desc === "Gasto general" || desc === "Ingreso general";
    const explicitMovements = results.filter((m) => !isGeneric(m.description));
    const uniqueExplicit = new Set(
      explicitMovements.map((m) => normalize(m.description)),
    );

    if (uniqueExplicit.size === 1) {
      const shared = explicitMovements[0];
      for (const m of results) {
        if (isGeneric(m.description)) {
          m.description = shared.description;
          m.category = shared.category;
          m.kind = shared.kind;
        }
      }
    } else if (uniqueExplicit.size === 0) {
      if (hadBareAmount.some(Boolean)) return null;
    } else {
      if (results.some((m) => isGeneric(m.description))) return null;
    }
  }

  return results.length ? results : null;
}

export const parseDraftMovements = (text: string, today: string) =>
  parseDeterministicMovements(text, today, true);

// Guardado directo (13/12/2026): lo que se guarda sin lista ni CONFIRMAR.
// Solo un movimiento del parser local, completo y sin dudas. Ante cualquier
// duda va a la lista, como antes. Los motivos los muestra el probador de frases.
export type DirectSaveReason =
  | "not_local"
  | "several"
  | "installments"
  | "missing"
  | "generic"
  | "savings_or_loan"
  | "ambiguous_kind"
  | "amount_low"
  | "amount_cents"
  | "amount_high"
  | "future_date";
export type DirectSaveCheck =
  | { ok: true; movement: ExtractedMovement }
  | { ok: false; reason: DirectSaveReason };

export const DIRECT_SAVE_LIMITS = {
  ARS: { min: 100, max: 5_000_000, cents: false },
  USD: { min: 1, max: 5_000, cents: true },
} as const;

const GENERIC_CONCEPTS = new Set([
  "gasto general",
  "ingreso general",
  "concepto pendiente",
]);
// Ahorro, inversión y préstamos: no son un gasto o ingreso común.
const SAVINGS_OR_LOAN =
  /\b(?:ahorro|ahorros|ahorre|inversion|inversiones|inverti|plazo fijo|fci|prestamo|prestamos|preste|prestaron|deuda con|le debo|me deben)\b/;
// Un verbo explícito deja claro si es gasto o ingreso.
const EXPLICIT_KIND =
  /\b(?:gaste|pague|compre|abone|cargue|cobre|recibi|vendi|me\s+(?:ingreso|ingresaron|pagaron|transfirieron|depositaron|acreditaron))\b/;

export function isSafeForDirectSave(
  movements: readonly ExtractedMovement[],
  text: string,
  today: string,
): DirectSaveCheck {
  if (movements.length !== 1) return { ok: false, reason: "several" };
  const m = movements[0];
  if (m.installments !== 1) return { ok: false, reason: "installments" };
  if (
    m.missingFields.length > 0 || m.totalAmountArs == null ||
    m.occurredOn == null || !m.description?.trim()
  ) return { ok: false, reason: "missing" };
  const concept = normalize(m.description).trim();
  if (GENERIC_CONCEPTS.has(concept)) return { ok: false, reason: "generic" };
  const written = normalize(text);
  if (SAVINGS_OR_LOAN.test(concept) || SAVINGS_OR_LOAN.test(written)) {
    return { ok: false, reason: "savings_or_loan" };
  }
  const opposite = m.kind === "expense" ? "income" : "expense";
  if (!EXPLICIT_KIND.test(written) && matchingCategories(m.description, opposite).length > 0) {
    return { ok: false, reason: "ambiguous_kind" };
  }
  const limits = DIRECT_SAVE_LIMITS[m.currency];
  const amount = m.totalAmountArs;
  if (amount < limits.min) return { ok: false, reason: "amount_low" };
  if (!limits.cents && Math.round(amount * 100) % 100 !== 0) {
    return { ok: false, reason: "amount_cents" };
  }
  if (amount > limits.max) return { ok: false, reason: "amount_high" };
  if (m.occurredOn > today) return { ok: false, reason: "future_date" };
  return { ok: true, movement: m };
}

export function checkDirectSave(text: string, today: string): DirectSaveCheck {
  const movements = parseDraftMovements(text, today);
  if (!movements?.length) return { ok: false, reason: "not_local" };
  return isSafeForDirectSave(movements, text, today);
}
