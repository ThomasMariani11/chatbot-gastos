import { BOT_MESSAGES } from "./bot-messages.ts";
const normalize = (text: string) =>
  text.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

// Cambio de tipo sin número ("es un ingreso", "pasalo a gasto"): solo vale si la lista tiene un único pendiente.
export const UNNUMBERED_KIND_CHANGE =
  /^(?:(?:es|era|fue)\s+(?:un\s+)?|(?:cambia|pasa|pone)l[oa]\s+(?:a|como)\s+(?:un\s+)?)(ingreso|gasto|egreso)\s*[.!]?$/;

// "el número 15", "el nro 15", "el n° 15", "el #15" → "el 15", para que todas las reglas
// que buscan "el N" las reconozcan (sin esto se podían cargar como un movimiento nuevo).
export function normalizeItemReferences(text: string): string {
  return text.replace(
    /(^|[\s,;])(el|la|al)\s+(?:n[uú]mero|nro\.?|n[°º]\.?|#)\s*(?=\d)/gi,
    "$1$2 ",
  );
}

export function looksLikeDraftCorrection(text: string): boolean {
  const normalized = normalize(normalizeItemReferences(text));
  return /^(?:(?:el|la)\s+(?:(?:movimiento|operacion|gasto|ingreso)\s+)?\d+\b|(?:cambia|corregi|corrige|modifica|edita)\b|(?:pasa|pone)\s+(?:el|la)\s+(?:(?:movimiento|operacion|gasto|ingreso)\s+)?\d+\b)/
    .test(normalized) || UNNUMBERED_KIND_CHANGE.test(normalized);
}

type Correction = {
  kind: "edit";
  position: number;
  amount: number;
  description: null;
} | { kind: "reply"; text: string };
export function parseDraftCorrection(text: string): Correction | null {
  const match = normalize(normalizeItemReferences(text)).match(
    /^(?:el\s+(?:movimiento\s+)?(\d+)\s+(?:(?:fue|era|es|son|sale|salio)(?:\s+de)?|de)|(?:cambia|corregi|modifica)\s+(?:el\s+)?(?:movimiento\s+)?(\d+)\s+(?:a|por))\s+(.+)$/,
  );
  if (!match && !looksLikeDraftCorrection(text)) return null;
  const clarify: Correction = {
    kind: "reply",
    text:
      BOT_MESSAGES.amountUnclear,
  };
  if (!match) return clarify;
  const position = Number(match[1] ?? match[2]);
  const money = match[3].match(
    /^\$?\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(k|mil|lucas?)?\s*$/,
  );
  if (
    !Number.isSafeInteger(position) || position < 1 || position > 2147483647 ||
    !money
  ) return clarify;
  let number = money[1];
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(number)) {
    number = number.replaceAll(".", "");
  }
  const amount = Number(number.replace(",", ".")) * (money[2] ? 1000 : 1);
  if (!Number.isFinite(amount) || amount <= 0 || amount >= 1000000000000) {
    return clarify;
  }
  return { kind: "edit", position, amount, description: null };
}
