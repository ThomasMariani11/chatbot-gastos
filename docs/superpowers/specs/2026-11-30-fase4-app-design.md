# Fase 4, grupo de la app — diseño

Fecha: 30/11/2026. Hallazgos SEC-26, OPS-06 y ACC-01 (P3) del plan de remediación.

## Decisiones del propietario (30/11/2026)

- **ACC-01 / FE-14 (zoom):** queda **bloqueado** a propósito: el propietario piensa la PWA como una app nativa, con miras a publicarla en las tiendas. Se documenta como decisión aceptada; si se publica en las tiendas, la accesibilidad se revisa respetando el tamaño de letra del sistema.
- **OPS-06 (errores de la app):** opción A, un registro mínimo en la propia base, sin servicios externos ni costo.

## SEC-26 (ventanas)

Los `<a target="_blank">` ya tienen `rel="noopener noreferrer"`. Faltan los dos `window.open(waUrl, '_blank')` de "Conectar WhatsApp" en escritorio (`Dashboard.tsx`, `Settings.tsx`). Con la opción `noopener`, `window.open` devuelve `null` y se perdería la detección de ventana bloqueada (la app saldría de Pesito). Se corta el vínculo después de abrir: `if (win) win.opener = null;`.

## OPS-06 (errores de la app)

### Migración 059

- Tabla `client_error_reports(id, user_id → auth.users on delete cascade, at, kind, message, screen, app_version)`: `kind` ∈ `error`, `unhandledrejection`, `render`; `message` ≤ 200 caracteres, `screen` y `app_version` ≤ 40. RLS, sin privilegios directos para ningún rol.
- RPC `report_client_error(p_kind, p_message, p_screen, p_version) returns boolean` (solo `authenticated`): vuelve a limpiar el mensaje (correos, URLs y números de 4 o más dígitos → `…`), recorta, guarda como máximo **20 por cuenta por hora** (lo demás se descarta y devuelve `false`) y borra los de más de **30 días** de todas las cuentas (con el índice por fecha). *(Tras la revisión final: antes borraba solo los de la cuenta que reportaba.)*
- RPC `client_error_summary() returns jsonb` (solo admin con MFA): cantidad de las últimas 24 h y los 5 más recientes (tipo, mensaje, pantalla, versión, fecha), sin identificar al cliente.
- Al borrar una cuenta, sus reportes caen en cascada.

### PWA

- `src/errorReporting.ts`: escucha `error` y `unhandledrejection` de `window` y los errores de `ScreenErrorBoundary`. Limpia el mensaje igual que la base, no repite el mismo mensaje en la sesión y manda como máximo 5 por sesión. Sin sesión no manda nada. Nunca lanza.
- Panel de administración → Bot: "Errores de la app (24 h): N" y los últimos mensajes.

### Publicación

Contrato: mínimo 059; rollback a la PWA publicada (mínimo 058). Orden: merge (la PWA nueva sin la 059 no reporta: la llamada falla en silencio) → `db push` de la 059.

## Pruebas

PGlite: el cliente reporta y no puede leer; límite de 20 por hora; limpieza de correos, URLs y números; recorte; borrado de más de 30 días; resumen solo para admin con MFA; `anon` y `service_role` sin EXECUTE; cascada al borrar la cuenta. Vitest: limpieza en la app, sin repetidos, tope por sesión, nada sin sesión, nunca lanza; el panel muestra la cantidad; `win.opener = null` en los dos lugares.
