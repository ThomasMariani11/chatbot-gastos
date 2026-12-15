# Guardado directo por WhatsApp + DESHACER

> Diseño aprobado por el propietario el 13/12/2026. Estado: **publicado el 14/12/2026** (PR #169, SQL 064, webhook v89), activo para todas las cuentas.

## Contexto

El 02/12/2026 el propietario decidió reemplazar la confirmación explícita por **guardado directo** en los casos simples (`docs/operaciones/PLANES_Y_PRECIOS.md` → "Decisión asociada"). Es condición del precio: hoy cada carga cuesta dos mensajes del bot (resumen + "¡Listo!") y con uno solo el plan Personal se sostiene a ARS 10.000. Es el paso 1 de "antes de cobrar".

Hoy todo movimiento, aunque lo entienda el parser local, va a la lista (`draft_items`), espera la ventana de silencio, se muestra el resumen y se guarda recién con CONFIRMAR (`confirm_draft_group`).

## Decisiones del propietario (13/12/2026)

- **Qué es simple:** el parser local (sin IA) entiende **un solo movimiento**, con importe, con concepto real (no "Gasto general"/"Ingreso general") y **sin cuotas**. Solo texto. Todo lo demás (IA, audio, foto, varios importes, cuotas, datos faltantes) sigue con lista y CONFIRMAR.
- **Con una lista abierta:** el simple se guarda directo igual, y la respuesta **avisa que hay una lista sin confirmar**. La lista no se toca.
- **DESHACER:** anula **solo el último guardado directo**, si fue hace **menos de 24 h**. Uno por vez: un segundo DESHACER no anula el anterior.
- **Corregir:** no hay corrección de un guardado directo; se hace DESHACER y se vuelve a mandar.
- **Enfoque:** acción nueva dentro de `apply_whatsapp_job`, con **interruptor apagado por defecto** que se prende con autorización.
- **Parser sin confusiones (pedido explícito):** como lo guardado directo no pasa por revisión, el parser tiene que ser más estricto y limpio en ese camino (ver "Parser para guardado directo").
- **Importes raros van a la lista:** ARS menor a $100, con centavos o mayor a $5.000.000; USD menor a US$1 o mayor a US$5.000.
- **Categorías:** ampliar las palabras clave para que los conceptos comunes se reconozcan y no caigan en "Otros".

## Enfoques considerados

1. **Acción `direct` en `apply_whatsapp_job` (elegido):** guarda el movimiento en el mismo paso que marca `effect_applied`; hereda la idempotencia de la cola (reintentos y reenvíos de Meta no duplican).
2. Lista de un ítem autoconfirmada: descartado, solo puede haber una lista abierta por usuario y el propietario quiere guardar aunque haya una.
3. RPC aparte desde el webhook: descartado, queda fuera del checkpoint y un reintento podría guardar dos veces.

## Diseño

### SQL — migración nueva `063_whatsapp_direct_save.sql`
- Tabla `public.whatsapp_direct_saves(id, user_id → auth.users on delete cascade, transaction_id → transactions on delete cascade unique, wa_message_id, saved_at, undone_at)`. RLS activado sin políticas, `revoke all` a `anon`/`authenticated`; índice `(user_id, saved_at desc)`. El borrado de cuenta (057) la limpia por cascada.
- Interruptor: `system_config` clave `whatsapp_direct_save`, con valor `off` (por defecto), `admin` (solo cuentas administradoras, para que el propietario lo pruebe sin afectar a la beta) u `on` (todos). Cualquier otro valor equivale a `off`.
- `apply_whatsapp_job` parcheado por reemplazo de texto sobre la definición vigente (patrón de 061/062, abortando si el ancla no aparece una vez), conservando dueño, `SECURITY DEFINER`, `search_path` y permisos. Dos ramas nuevas **antes** del control de lista vieja (>24 h), para que DESHACER no quede retenido:
  - `direct`: si el interruptor está apagado, se comporta exactamente como `add` con ese ítem (va a la lista). Si está prendido: resuelve categoría como `add` (fallback "Otros"), inserta en `transactions` con `status='confirmed'`, `installment_count=1`, `wa_message_id = <wamid>:1`, `confirmed_at`, `source` del payload; inserta en `whatsapp_direct_saves`; `reply := p_action->>'reply_text'` y, si hay lista abierta, agrega el aviso de lista sin confirmar. No toca `draft_groups` ni `summary_pending`. Valida cuenta activa igual que el resto de las ramas.
  - `undo`: toma la última fila de `whatsapp_direct_saves` del usuario (`for update`). Sin fila, >24 h o transacción ya no confirmada → mensaje "nada para deshacer"; ya deshecha → "ese ya lo deshice"; si no, `transactions.status='cancelled'` (la PWA, el resumen y el presupuesto ya filtran por `confirmed`) y `undone_at`.
- Verificación al final de la migración (como 062): funciones con `prosecdef`, `search_path`, sin `execute` para `anon`/`authenticated`.

### Webhook (`supabase/functions/whatsapp-webhook/`)
- `processor.ts`: marcar en el resultado del parser local un campo `localParse: true` (queda en el checkpoint, así un reintento decide igual). En `case "add_movements"`, si `localParse`, sin foto/audio, 1 movimiento, `installments === 1`, `missingFields` vacío, importe y fecha presentes y concepto no genérico → `{ kind: "direct", items: [m], reply_text }`. Si no, `{ kind: "add", ... }` como hoy. La lista vieja (`is_stale`) sigue cortando antes, como hoy.
- `local-commands.ts`: `deshacer|deshacelo|deshace` → `{ kind: "undo" }`.
- Texto de la respuesta: helper nuevo en `draft-summary.ts` que reutiliza el formato de línea de `formatDraftList` (importe ARS/US$, `friendlyDate`, categoría). Ejemplo: `✅ Guardé *Gasto* Café — $ 2.500 · Alimentación · hoy` + `¿Está mal? Respondé *DESHACER*.` El aviso de lista lo agrega SQL: `📋 Ojo: tenés una lista sin confirmar. Escribí RESUMEN para verla.`
- `bot-messages.ts`: `help` menciona que los gastos simples se guardan al toque y DESHACER. Textos de DESHACER en SQL con paridad verificada como 049/050.

### Parser para guardado directo
Sondeo de 90 frases ficticias contra `parseDraftMovements` (13/12/2026) encontró confusiones que hoy se corrigen en la lista. Cambios:
- **Limpieza del concepto** (aplica a todo el parser local, también a la lista): quitar medio de pago (`con tarjeta`, `con débito/crédito`, `en efectivo`, `visa`, `mastercard`, `amex`, `mp`, `mercado pago`, `naranja`) y artículos iniciales (`el/la/los/las/un/una`). "pagué la luz 15000" → "Luz"; "café 2500 con tarjeta" → "Café".
- **Filtro `isSafeForDirectSave(m, today)`** nuevo en `local-movements.ts`, usado solo para decidir `direct` vs `add`. Va a la lista si:
  - importe fuera de rango (ARS < 100, con centavos o > 5.000.000; USD < 1 o > 5.000);
  - fecha futura;
  - dirección dudosa: sin verbo explícito (gasté/pagué/cobré/…) y el concepto coincide con palabras clave del tipo contrario o de ambos tipos (cashback, devolución, reintegro, regalo, alquiler, plazo fijo, préstamo/presté);
  - ahorro, inversión, plazo fijo, préstamo, deuda entre personas;
  - concepto genérico ("Gasto general"/"Ingreso general") o "Concepto pendiente".
- **Palabras clave ampliadas** en `category-rules.ts` (por ejemplo: abl, multa, propina, bici, veterinaria ya está, etc.), revisadas una por una para no generar choques entre categorías, con pruebas por palabra. La migración 063 actualiza `category_reclass_rules` para mantener la paridad byte a byte que exige `tests/category-reclassification-sql.test.ts` (ajustar ese test para aplicar 001–063). `LEGACY_KEYWORDS` no cambia.
- **Batería de pruebas** en `tests/deterministic-parser.test.ts` con todas las frases del sondeo y su resultado esperado (directo, lista o IA), incluidas las que hoy ya funcionan, para que no cambien sin querer.

### Llamadas de criterio (mías, corregibles)
- Si después de ampliar las palabras clave un concepto igual queda en "Otros", se guarda directo y la respuesta muestra "Otros" (se cambia desde la app).
- "alquiler 350000" sin verbo va a la lista (puede ser gasto o ingreso); "pagué alquiler 350000" se guarda directo.
- Con una lista de más de 24 h sigue mandando RETOMAR/DESCARTAR antes de guardar nada (comportamiento actual).
- DESHACER marca `cancelled`, no borra filas.
- La ayuda se actualiza en el mismo release; el interruptor pasa a `on` apenas el propietario lo prueba, para que no quede desfasada.
- Interruptor de tres valores (`off`/`admin`/`on`) para que el propietario lo pruebe solo en su cuenta.

## Archivos críticos
- Nuevo: `supabase/migrations/063_whatsapp_direct_save.sql`, `tests/direct-save-sql.test.ts`.
- Modificados: `processor.ts`, `local-movements.ts`, `category-rules.ts`, `tests/deterministic-parser.test.ts`, `tests/category-reclassification-sql.test.ts`, `local-commands.ts`, `draft-summary.ts`, `bot-messages.ts`, `helpers.ts` (tipo `GeminiParsedOutput`), `routing_test.ts`, `config/environments.json` (mínimo 063), `docs/operaciones/DEPLOY_Y_ROLLBACK.md` ("Contrato 063"), `docs/operaciones/PLANES_Y_PRECIOS.md`, `docs/contexto/CONTEXTO_PESITO_PARA_CLAUDE.md`, `CLAUDE.md` (regla de confirmación: excepción del guardado directo simple con DESHACER 24 h).
- Spec en `docs/superpowers/specs/2026-12-13-guardado-directo-design.md`.

## Pasos
1. Rama `feat/guardado-directo` desde `main`; guardar el spec.
2. Pruebas primero (TDD): PGlite `tests/direct-save-sql.test.ts` (base 001–062 como `atomic-bulk-edits-sql.test.ts`): interruptor apagado = lista; prendido = transacción confirmada + fila + respuesta; reaplicar no duplica; con lista abierta agrega aviso y no la toca; undo <24 h anula; segundo undo; >24 h; sin guardados; permisos y propiedades de la función; borrado en cascada. Deno en `routing_test.ts`: casos simples → `direct`; cuotas, dos importes, genérico, corrección, IA, caption de foto → `add`; reintento con checkpoint; DESHACER → `undo`.
3. Parser: batería de frases primero, después limpieza del concepto, `isSafeForDirectSave` y palabras clave ampliadas (la lista nueva de palabras se le muestra al propietario antes de cerrar).
4. Migración 063 (incluye `category_reclass_rules`), luego webhook, luego textos y documentación.
5. Probador de frases (`scripts/probar-frases.mjs` + script en `package.json`) y escenario nuevo del ensayo local.
6. Contrato de release (mínimo 063, rollback a la PWA vigente con mínimo 062) siguiendo "Contrato 062".

## Pruebas antes de producción (pedido del propietario)
Cuatro capas, todas sin tocar producción ni datos reales:
1. **Automáticas** (Vitest, PGlite, Deno en CI): batería de frases del parser, SQL de `direct`/`undo` y del interruptor, ruteo del webhook.
2. **Probador de frases para el propietario:** script nuevo `scripts/probar-frases.mjs` (`npm run probar:frases`), sin red ni base. Se escriben frases y muestra qué haría el bot con cada una: "se guarda directo" con la respuesta exacta, "va a la lista" con el motivo, o "lo interpreta la IA". Sirve para que el propietario pruebe sus propias formas de escribir antes de publicar; las que salgan mal se agregan a la batería.
3. **Ensayo local completo** (Supabase local con Docker + webhook servido localmente, `npm run test:release`): escenario nuevo en `scripts/rehearse-release.mjs` que manda "café 2500" con el interruptor en `on`, comprueba movimiento confirmado, respuesta única y DESHACER; con el interruptor en `off`, comprueba que va a la lista. Requiere Docker Desktop prendido.
4. **En producción, solo la cuenta del propietario:** tras publicar con el interruptor en `off`, pasarlo a `admin` para probar en WhatsApp real sin afectar a la beta; recién después `on`.

## Verificación
- `npm run lint`, `npm test`, `npm run build`, `npm run test:sql`, `npm run test:release:guards`, `npm run test:concurrency`.
- Si Docker está disponible: `npm run local:prepare` y `npm run test:release` con datos ficticios.
- El chequeo de tipos Deno corre en CI (Deno no está instalado localmente).
- Publicación (solo con autorización del propietario, cada paso): SQL 063 → webhook → PWA, con el interruptor en `off`; después `admin` para la prueba del propietario en WhatsApp; después `on`. Rollback: volver el interruptor a `off`; el webhook anterior es compatible con 063 (no envía `direct` ni `undo`).
