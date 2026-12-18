# Emisor aprobado con número propio — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que los códigos de renovación y las alertas al administrador salgan con un número propio de WhatsApp.
**Architecture:** migración 067 que amplía el formato del emisor aprobado; el webhook verifica el mismo formato contra Meta antes de enviar.
**Tech Stack:** PostgreSQL (PGlite en pruebas), Deno, React.
**Spec:** `docs/superpowers/specs/2026-12-18-emisor-numero-propio-design.md`

## Global Constraints

- Formato aceptado: `^[1-9][0-9]{7,14}$`, solo dígitos.
- No renombrar la columna `verified_test_sender_digits` ni el campo `test_sender_digits` del contrato SQL ↔ webhook.
- Funciones con SECURITY DEFINER, `search_path=pg_catalog, public` y los mismos permisos que en 044.
- Contrato de release: mínimo 067, rollback `36448ddeed7c15efe1340f7f83839503484e86d9` (mínimo 066).

## Review Focus

1. El administrador borra el número del bot: no debe quedar el emisor anterior habilitado.
2. Número con espacios, guiones o `+`: se toman solo los dígitos.
3. Número argentino válido pero distinto del que informa Meta: no se envía.
4. Valor con letras o demasiado corto: no habilita envíos ni consulta a Meta.
5. Base con la 067 y webhook anterior: con un número propio no envía; con el de prueba sigue igual.

---

### Task 1: SQL 067

**Files:** Create `supabase/migrations/067_operational_sender_any_number.sql`; Modify `tests/subscription-payment-codes.test.ts`.

- [ ] **Step 1:** en el test "resuelve emisor desde system_config…", cambiar los casos: `'+54 9 11 5555-0000'` sincroniza `5491155550000`; `'15551234567'` sigue funcionando; con `'invalid'` la columna queda `null` y `claim()` devuelve `null`; un número cargado y después borrado deja `null`.
- [ ] **Step 2:** correr `npx vitest run tests/subscription-payment-codes.test.ts`: falla.
- [ ] **Step 3:** escribir la 067: reemplazar el check, redefinir `sync_whatsapp_bot_phone_ops()` y `claim_subscription_renewal_notice(uuid)` (copia de 044 con la regla nueva), sincronizar una vez y verificar permisos al final.
- [ ] **Step 4:** el test pasa.

### Task 2: Webhook y panel

**Files:** Modify `supabase/functions/whatsapp-webhook/meta-client.ts`, `helpers.ts`, `index.ts`, `routing_test.ts`, `src/AdminPanel.tsx`, `src/BotOperations.tsx`.

- [ ] **Step 1:** en `routing_test.ts`, `isVerifiedOperationalSender("5491100000000")` con Meta informando `+54 9 11 0000-0000` → `true`; `"5491100000001"` → `false`; `"abc"` → `false` sin consultar a Meta.
- [ ] **Step 2:** renombrar `isVerifiedOperationalTestSender` a `isVerifiedOperationalSender` y usar la regla nueva.
- [ ] **Step 3:** panel: ejemplo `Ej. 5491112345678`; el texto "verificación del número de prueba" pasa a "verificación del número del bot".

### Task 3: Contrato, documentación y verificación

- [ ] `config/environments.json` y `scripts/release-tools.test.mjs`: mínimo 067, rollback `36448dd…` (066).
- [ ] Contexto, runbook (contrato 067) e `INCIDENTES.md`.
- [ ] `npm test`, `npm run test:sql`, `npm run test:release:guards`, lint y build; Deno en el CI del PR.
