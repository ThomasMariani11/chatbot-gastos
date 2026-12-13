// Textos que el bot envía al cliente al cargar, corregir y cuando no entiende un mensaje.
// Los marcados como "también en SQL" se repiten en 049_friendlier_bot_messages.sql;
// tests/durable-queue.test.ts verifica que ambos coincidan (049 aplicada sobre PGlite).

const EXAMPLE = '👉 "Gasté 1500 en súper"';

export const BOT_MESSAGES = {
  emptyList: "No tenés nada pendiente 👌\nMandame un gasto o ingreso cuando quieras.",
  abbreviated: "(Algunos nombres están recortados con …)",
  editUnclear:
    'Uy, no me quedó claro qué cambiar 🤔\nDecime el número y el dato nuevo, por ejemplo:\n👉 "el 2 fue de 250"\n👉 "el 2 categoría Salud"',
  completionUnclear:
    'Decime qué movimiento completar y el dato que falta, por ejemplo:\n👉 "el 2 fue de 5000"\n👉 "el 2 concepto farmacia"',
  amountUnclear:
    'Para cambiar el monto, decime el número y el importe nuevo:\n👉 "el 2 fue de 250"',
  // También en SQL.
  itemNotFound: "No encontré ese número en tu lista 🤔\nEscribí RESUMEN para verla.",
  removeWithoutNumber: '¿Cuál querés sacar? Decime el número:\n👉 "quitá el 2"',
  kindWithoutNumber: '¿Cuál querés cambiar? Decime el número:\n👉 "el 2 es ingreso"\n👉 "el 2 es gasto"',
  // También en SQL.
  listChanged: "Tu lista cambió mientras tanto.\nMirala con RESUMEN y repetí el cambio.",
  // También en SQL.
  changeFailed: "No pude aplicar ese cambio 😕\nMirá tu lista con RESUMEN y probá de nuevo.",
  // También en SQL.
  listCapacityWaiting:
    "Con este mensaje tu lista pasaría de 20 movimientos 😅\nGuardé el mensaje para después.\n\nConfirmá o sacá algunos movimientos y lo proceso solo.",
  unsupportedType: "Ese tipo de mensaje no lo puedo leer 🤔\nMandame texto, un audio o una foto.",
  fileTooLarge:
    "El archivo es muy pesado 📎\nMandame una foto de hasta 5 MB, un audio de hasta 10 MB o escribime el gasto.",
  fileFormat: `No puedo abrir ese archivo 📎\nMandame una foto JPG o PNG, o escribime el gasto:\n${EXAMPLE}`,
  audioUnclear: `No logré entender el audio 🎧\n¿Me lo escribís? Por ejemplo:\n${EXAMPLE}`,
  // SEC-06: el número pasó el límite de mensajes por minuto (se avisa una vez por hora).
  rateLimited:
    `Recibí muchos mensajes seguidos 🙏\nEsperá un minuto y mandame de nuevo los que falten.`,
  // SEC-05: una foto no puede confirmar, cancelar ni cambiar el borrador.
  imageControlBlocked:
    `No cargué esa foto 📷\nMandala sola para cargar el gasto, y para confirmar, cancelar o cambiar algo escribímelo.`,
  imageUnclear: `No logré leer la foto 📷\n¿Me escribís el gasto? Por ejemplo:\n${EXAMPLE}`,
  textUnclear: `No terminé de entender el mensaje 🤔\nEscribime el concepto y el monto, por ejemplo:\n${EXAMPLE}`,
  aiQuota:
    `Por hoy llegué a mi límite para leer audios, fotos y mensajes largos 🙏\nEscribime el gasto simple, por ejemplo:\n${EXAMPLE}\n\nTus pendientes siguen ahí.`,
  aiUserQuotaAudio:
    `Por hoy llegaste al límite de audios 🎧
Escribime el gasto, por ejemplo:
${EXAMPLE}

Mañana se renueva.`,
  aiUserQuotaText:
    `Por hoy llegaste al límite para interpretar fotos, audios largos y mensajes largos 📷
Escribime el gasto, por ejemplo:
${EXAMPLE}

Mañana se renueva.`,
  // También en SQL.
  manualReview:
    "No pude procesar este mensaje 😕 Lo guardé para revisarlo.\nMientras tanto, escribime el gasto con el concepto y el monto.\n\nTu lista sigue igual.",
  mixedQuery: "Mandame la consulta y el gasto por separado, así no me confundo 🙂\nTu lista sigue igual.",
  // Estado de la cuenta y vínculo (aprobados el 10/11/2026).
  maintenance: "El bot está en mantenimiento por un rato 🛠️\nProbá de nuevo más tarde.",
  notLinked:
    "Tu número todavía no está vinculado a HormiGuita.\nGenerá un código desde la app, en Ajustes, y mandámelo por acá.",
  linkChanged:
    "El vínculo de tu cuenta cambió y no registré este mensaje.\nRevisá la cuenta vinculada en la app y mandalo de nuevo.",
  help:
    'Así me podés usar 👇\n\n📝 Mandame gastos e ingresos:\n👉 "Café 2500" lo guardo al toque\n↩️ *DESHACER* si me equivoqué con el último\n\n📋 Si mandás varios, un audio o una foto, te armo una lista:\n✅ *CONFIRMAR* para guardarla\n📋 *RESUMEN* para verla\n✏️ "el 2 fue de 250" para corregir\n🔁 "el 2 es ingreso" para cambiar el tipo\n🗑️ "quitá el 2" para sacar uno\n❌ *CANCELAR* para descartar todo',
  // Guardado directo (064): pie de la respuesta. El resto de los textos de DESHACER está en SQL.
  directSaveUndoHint: "¿Está mal? Respondé *DESHACER*.",
  thanks: "¡De nada! 🙌\nCuando quieras, seguí cargando tus movimientos.",
} as const;

// `support` es el bloque de contacto de soporte (puede venir vacío).
export function accountPausedMessage(support: string): string {
  return `Tu cuenta de HormiGuita está en pausa ⏸️\nEscribile a soporte para reactivarla.${support}`;
}
export function subscriptionEndedMessage(support: string): string {
  return `Tu suscripción de HormiGuita terminó ⏳\nEscribile a soporte para renovarla.${support}`;
}
export function commercialQueryMessage(support: string): string {
  return `¡Hola! 👋 Para renovar o consultar planes y medios de pago, escribile a soporte.${support}`;
}

export function renewalReceiptMessage(code: string, days: number | null): string {
  return "✅ ¡Pago confirmado!\n\n" +
    (days === null ? "Recibimos tu pago por acceso sin vencimiento." : `Recibimos tu pago por ${days} días.`) +
    // Sin negrita: al copiar el código de WhatsApp los asteriscos podrían colarse.
    `\nTu código de renovación es: ${code}\n\n` +
    "Canjealo en la app: Ajustes → ¿Tenés un código de renovación?\n" +
    "El nuevo vencimiento aparece apenas lo canjeás.";
}

// `example` es un número que existe en la lista (el primer incompleto, o el primero).
export function listFooter(count: number, incomplete: boolean, example = 2): string {
  if (incomplete) {
    return `Me faltan algunos datos 🤔\nCompletalos con el número del movimiento:\n👉 "el ${example} fue de 5000"\n👉 "el ${example} concepto farmacia"\n\nSi alguno no va, sacalo con "quitá el ${example}".\nCuando esté todo, respondé *CONFIRMAR*.`;
  }
  return `¿Está todo bien? Respondé *CONFIRMAR* para ${count === 1 ? "guardarlo" : "guardarlos"} ✅\n\n✏️ Para corregir: "el ${example} fue de 5000"\n🗑️ Para sacar uno: "quitá el ${example}"`;
}

// También en SQL (whatsapp_over_limit_reply).
export function overLimitMessage(count: number): string {
  return `¡Son muchos! 😅 Me mandaste ${count} y puedo anotar hasta 20 por lista.\n\nMandámelos en mensajes más cortos.\nSi ya tenés pendientes, confirmalos primero para hacer lugar.`;
}
