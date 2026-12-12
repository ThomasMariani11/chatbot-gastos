import { BOT_MESSAGES } from "./bot-messages.ts";
import {
  looksLikeDraftCorrection,
  normalizeItemReferences,
  parseDraftCorrection,
  UNNUMBERED_KIND_CHANGE,
} from "./draft-corrections.ts";
import { validDraftDate } from "./draft-normalization.ts";
import type { DraftListItem } from "./draft-summary.ts";
export type EditContext = {
  group_id?: string;
  version?: number;
  items?: DraftListItem[];
};
export type DraftPatch = {
  amount?: number;
  description?: string;
  category?: string;
  currency?: "ARS" | "USD";
  occurred_on?: string;
  installments?: number;
  first_installment_month?: string;
  kind?: "expense" | "income";
};
export type PendingEdit = {
  kind: "edit";
  position: number;
  group_id: string;
  version: number;
  patch: DraftPatch;
  edits?: Array<{ position: number; patch: DraftPatch }>;
};
const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const clarify = () => ({
  kind: "reply" as const,
  text:
    BOT_MESSAGES.editUnclear,
});
export function buildPendingEdit(
  position: number,
  patch: DraftPatch,
  context: EditContext,
): PendingEdit | { kind: "reply"; text: string } {
  if (
    !Number.isSafeInteger(position) || position < 1 || position > 2147483647 ||
    !context.group_id || !Number.isSafeInteger(context.version) ||
    context.version! < 1 ||
    !(context.items ?? []).some((i) =>
      i.position === position && i.status === "pending"
    )
  ) {
    return {
      kind: "reply",
      text:
        BOT_MESSAGES.itemNotFound,
    };
  }
  const keys = Object.keys(patch),
    allowed = [
      "amount",
      "description",
      "category",
      "currency",
      "occurred_on",
      "installments",
      "first_installment_month",
      "kind",
    ];
  if (
    !keys.length || keys.some((k) => !allowed.includes(k)) ||
    ("amount" in patch &&
      (typeof patch.amount !== "number" || !Number.isFinite(patch.amount) ||
        patch.amount <= 0 || patch.amount >= 1e12 ||
        Number(patch.amount.toFixed(2)) !== patch.amount)) ||
    ("description" in patch &&
      (typeof patch.description !== "string" || !patch.description.trim() ||
        patch.description.length > 160)) ||
    ("category" in patch &&
      (typeof patch.category !== "string" || !patch.category.trim() ||
        patch.category.length > 40)) ||
    ("currency" in patch && !["ARS", "USD"].includes(patch.currency!)) ||
    ("kind" in patch && !["expense", "income"].includes(patch.kind!)) ||
    ("occurred_on" in patch && !validDraftDate(patch.occurred_on)) ||
    ("installments" in patch &&
      (!Number.isInteger(patch.installments) || patch.installments! < 1 ||
        patch.installments! > 60)) ||
    ("first_installment_month" in patch &&
      (typeof patch.first_installment_month !== "string" ||
        !/^\d{4}-(0[1-9]|1[0-2])$/.test(patch.first_installment_month) ||
        !validDraftDate(patch.first_installment_month + "-01") ||
        patch.installments === 1))
  ) return clarify();
  return {
    kind: "edit",
    position,
    group_id: context.group_id,
    version: context.version!,
    patch,
  };
}
function field(raw: string): DraftPatch | null {
  const m = raw.trim().match(
    /^(importe|monto|concepto|descripci[oó]n|categor[ií]a|moneda|fecha|cuotas|tipo)\s+(.+)$/i,
  );
  if (!m) return null;
  const name = norm(m[1]), value = m[2].trim(), normalized = norm(value);
  if (name === "importe" || name === "monto") {
    const money = parseDraftCorrection("El 1 fue de " + value);
    return money?.kind === "edit" ? { amount: money.amount } : null;
  }
  if (name === "concepto" || name === "descripcion") {
    return value.length <= 160 && !/[\r\n;]/.test(value)
      ? { description: value }
      : null;
  }
  if (name === "categoria") {
    return value.length <= 40 && !/[\r\n;]/.test(value)
      ? { category: value }
      : null;
  }
  if (name === "moneda") {
    return /^(ars|pesos?)$/.test(normalized)
      ? { currency: "ARS" }
      : /^(usd|dolares?)$/.test(normalized)
      ? { currency: "USD" }
      : null;
  }
  if (name === "fecha") {
    return validDraftDate(value) ? { occurred_on: value } : null;
  }
  if (name === "tipo") {
    return /^(gasto|egreso)$/.test(normalized)
      ? { kind: "expense" }
      : /^ingreso$/.test(normalized)
      ? { kind: "income" }
      : null;
  }
  const installments = normalized.match(
    /^(\d{1,2})(?:\s+desde\s+(\d{4}-(?:0[1-9]|1[0-2])))?$/,
  );
  if (!installments) return null;
  const n = Number(installments[1]), month = installments[2];
  if (
    n < 1 || n > 60 || (n === 1 && month) ||
    (month && !validDraftDate(month + "-01"))
  ) return null;
  return {
    installments: n,
    ...(month ? { first_installment_month: month } : {}),
  };
}
function parseMultipleEdits(
  raw: string,
  context: EditContext,
): ReturnType<typeof buildPendingEdit> | null {
  // Split only before another explicit numbered target; decimal commas stay intact.
  const parts = raw.trim().split(
    /\s*(?:\by\b|,|;|[\r\n]+)\s*(?=(?:el|la)\s+(?:(?:movimiento|operaci[oó]n|gasto|ingreso)\s+)?\d+\b)/i,
  );
  if (parts.length < 2) return null;
  if (parts.length > 20) return clarify();
  const edits: Array<{ position: number; patch: DraftPatch }> = [];
  const positions = new Set<number>();
  let first: PendingEdit | undefined;
  for (const part of parts) {
    // Each clause must be a complete, explicit numbered edit (monto, tipo o campo).
    // Unsupported clauses invalidate the whole message, never a partial edit.
    if (/[\r\n]/.test(part.trim())) return clarify();
    const action = parseSingleEdit(part, context, false);
    if (action.kind !== "edit") return action;
    if (positions.has(action.position)) return clarify();
    first ??= action;
    positions.add(action.position);
    edits.push({ position: action.position, patch: action.patch });
  }
  return first ? { ...first, edits } : clarify();
}

const kindOf = (word: string): "expense" | "income" =>
  word === "ingreso" ? "income" : "expense";

// "el 2 es ingreso", "el 2 era un gasto", "cambiá el 2 a ingreso", "pasá el 2 a gasto",
// "el 2: ingreso" y, con un único pendiente, "es un ingreso" o "pasalo a gasto".
function parseKindChange(
  raw: string,
  context: EditContext,
  allowUnnumbered: boolean,
): ReturnType<typeof buildPendingEdit> | null {
  const text = norm(raw).trim();
  const numbered = text.match(
    /^(?:(?:cambia|pasa|pone|corregi|corrige|modifica|edita)\s+)?(?:el|la)\s+(?:(?:movimiento|operacion|gasto|ingreso)\s+)?(\d+)\s*(?::\s*|\s+)(?:(?:es|era|fue|a|como|por)\s+)?(?:un\s+)?(ingreso|gasto|egreso)\s*[.!]?$/,
  );
  if (numbered) {
    return buildPendingEdit(Number(numbered[1]), { kind: kindOf(numbered[2]) }, context);
  }
  const single = allowUnnumbered ? text.match(UNNUMBERED_KIND_CHANGE) : null;
  if (!single) return null;
  const pending = (context.items ?? []).filter((i) => i.status === "pending");
  if (pending.length > 1) {
    return { kind: "reply", text: BOT_MESSAGES.kindWithoutNumber };
  }
  return buildPendingEdit(pending[0]?.position ?? 0, { kind: kindOf(single[1]) }, context);
}

function parseSingleEdit(
  raw: string,
  context: EditContext,
  allowUnnumbered: boolean,
): ReturnType<typeof buildPendingEdit> {
  const kindChange = parseKindChange(raw, context, allowUnnumbered);
  if (kindChange) return kindChange;
  const amount = parseDraftCorrection(raw);
  if (amount?.kind === "edit") {
    return buildPendingEdit(
      amount.position,
      { amount: amount.amount },
      context,
    );
  }
  const m = raw.trim().match(
    /^(?:(?:cambi[aá]|correg[ií]|corrige|modific[aá]|edit[aá])\s+)?(?:el|la)\s+(?:(?:movimiento|operaci[oó]n|gasto|ingreso)\s+)?(\d+)\s*(?::\s*|\s+)(.+)$/i,
  );
  if (!m) return clarify();
  const patch: DraftPatch = {};
  for (const part of m[2].split(";")) {
    const parsed = field(part);
    if (!parsed || Object.keys(parsed).some((k) => k in patch)) {
      return clarify();
    }
    Object.assign(patch, parsed);
  }
  if (!Object.keys(patch).length) return clarify();
  return buildPendingEdit(Number(m[1]), patch, context);
}

export function parsePendingEdit(
  raw: string,
  context: EditContext,
): ReturnType<typeof buildPendingEdit> | null {
  raw = normalizeItemReferences(raw);
  if (!looksLikeDraftCorrection(raw)) return null;
  const multiple = parseMultipleEdits(raw, context);
  if (multiple) return multiple;
  if (/[\r\n]/.test(raw)) return null;
  if (/\b(?:y|,)\s*(?:el|la)\s+\d+\b/i.test(raw)) {
    return clarify();
  }
  return parseSingleEdit(raw, context, true);
}
