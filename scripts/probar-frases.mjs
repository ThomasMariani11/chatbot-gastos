#!/usr/bin/env node
// Probador de frases del bot (guardado directo, 13/12/2026).
// Muestra qué haría el bot con cada frase: si la guarda directo (y con qué respuesta), si va a
// la lista (y por qué) o si la interpreta la IA. No usa red, base de datos ni IA: corre el mismo
// parser local del webhook. Supone el guardado directo prendido (en producción depende del
// interruptor system_config.whatsapp_direct_save).
//
// Uso:
//   npm run probar:frases -- "café 2500" "alquiler 350000"
//   npm run probar:frases            (modo interactivo: una frase por línea, Ctrl+C para salir)
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { checkDirectSave } from "../supabase/functions/whatsapp-webhook/local-movements.ts";
import { formatAmount, formatDirectSaveReply } from "../supabase/functions/whatsapp-webhook/draft-summary.ts";
import { parseLocalCommand } from "../supabase/functions/whatsapp-webhook/local-commands.ts";

const REASONS = {
  several: "tiene más de un movimiento",
  installments: "es en cuotas",
  missing: "le falta un dato (importe o concepto)",
  generic: "no dice en qué fue (concepto genérico)",
  savings_or_loan: "es ahorro, inversión o un préstamo",
  ambiguous_kind: "puede ser gasto o ingreso (usá un verbo: \"pagué…\" o \"cobré…\")",
  amount_low: "el importe es muy chico o tiene centavos raros",
  amount_cents: "el importe tiene centavos",
  amount_high: "el importe es muy grande",
  future_date: "la fecha es futura",
};

const COMMANDS = {
  confirm: "CONFIRMAR: guarda la lista pendiente",
  cancel: "CANCELAR: descarta la lista pendiente",
  summary: "RESUMEN: muestra la lista pendiente",
  resume: "RETOMAR: sigue con una lista vieja",
  discard: "DESCARTAR: descarta una lista vieja",
  undo: "DESHACER: anula el último guardado directo (menos de 24 h)",
  remove: "Quita movimientos de la lista pendiente",
};

export function argentinaToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
}

export function describePhrase(text, today = argentinaToday()) {
  const command = parseLocalCommand(text);
  if (command && command.kind !== "reply") {
    return { outcome: "command", text: `⚙️  Comando — ${COMMANDS[command.kind] ?? command.kind}` };
  }
  if (command?.kind === "reply") {
    return { outcome: "command", text: "💬 Respuesta fija del bot (saludo, ayuda o gracias)" };
  }
  const check = checkDirectSave(text, today);
  if (check.ok) {
    return { outcome: "direct", text: `✅ Se guarda directo. El bot responde:\n${indent(formatDirectSaveReply(check.movement, today))}` };
  }
  if (check.reason === "not_local") {
    return { outcome: "ai", text: "🤖 No lo entiende el parser local: lo interpreta la IA y va a la lista para CONFIRMAR" };
  }
  return { outcome: "list", text: `📋 Va a la lista para CONFIRMAR: ${REASONS[check.reason] ?? check.reason}` };
}

const indent = (text) => text.split("\n").map((line) => `     ${line}`).join("\n");

function show(text) {
  const phrase = text.trim();
  if (!phrase) return;
  console.log(`\n» ${phrase}\n  ${describePhrase(phrase).text}`);
}

const isMain = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;
if (isMain) {
  const phrases = process.argv.slice(2);
  console.log(`Probador de frases de HormiGuita — hoy ${argentinaToday()} (sin red ni base de datos)`);
  console.log(`Límites del guardado directo: ${formatAmount(100, "ARS")} a ${formatAmount(5_000_000, "ARS")} sin centavos; ${formatAmount(1, "USD")} a ${formatAmount(5_000, "USD")}.`);
  if (phrases.length) {
    phrases.forEach(show);
  } else {
    console.log("Escribí una frase por línea (Ctrl+C para salir).");
    const lines = createInterface({ input: process.stdin });
    lines.on("line", show);
  }
}
