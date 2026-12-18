# Emisor aprobado con número propio de WhatsApp (diseño corto)

Fecha: 18/12/2026. Aprobado por el propietario en la conversación ("armalo").

## Intención

El bot va a dejar el número de prueba de Meta por una eSIM propia de Claro. Hoy los códigos de renovación (BE-19) y las alertas técnicas al administrador solo salen si el número del bot tiene el formato de prueba `1555XXXXXXX`; con un número argentino dejarían de enviarse sin error visible.

## Objetivo y límites

- **Objetivo:** que esos dos envíos funcionen con cualquier número que el administrador cargue como número del bot.
- **Se conserva:** antes de cada envío, el número cargado tiene que coincidir con el que Meta informa para `WHATSAPP_PHONE_NUMBER_ID`. Si no coincide, no se envía.
- **No incluye:** la mudanza en Meta (verificación de la eSIM, nombre visible, medio de pago, publicación de la app), que es un procedimiento aparte.
- **No debe pasar:** que un número cargado por error habilite envíos desde otro número, ni que una respuesta normal del bot cambie.

## Enfoques considerados

1. **Aceptar cualquier número válido y seguir verificándolo contra Meta (elegido).** Mantiene la protección contra un número distinto del aprobado.
2. **Quitar la verificación.** Más simple, pero un error de configuración podría enviar desde otro número. Descartado.
3. **Lista de números permitidos.** Agrega configuración sin beneficio para un solo número. Descartado.

## Diseño

- **SQL 067:**
  - La columna `whatsapp_ops_config.verified_test_sender_digits` (nombre heredado, no se renombra) acepta números E.164 de 8 a 15 dígitos (`^[1-9][0-9]{7,14}$`).
  - `sync_whatsapp_bot_phone_ops` copia cualquier número válido. Con un valor inválido o vacío deja la columna en `null`, para que no quede un emisor viejo.
  - `claim_subscription_renewal_notice` usa la misma regla en su respaldo desde `system_config`.
  - Sincronización inicial desde el número cargado.
- **Webhook:** `isVerifiedOperationalSender(expected)` (antes `isVerifiedOperationalTestSender`) con la misma regla; consulta a Meta solo si el número es válido.
- **Panel:** ejemplo de número argentino y textos sin "número de prueba".
- **Costo:** son mensajes de servicio dentro de la ventana de 24 h que abre el cliente; entran en los 1.000 gratuitos por mes.
- **Orden de publicación:** SQL 067 → webhook → PWA, antes de la mudanza. Con el número de prueba no cambia el comportamiento.
