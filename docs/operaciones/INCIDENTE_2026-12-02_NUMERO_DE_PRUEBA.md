# Incidente 02/12/2026: el número de prueba del bot dejó de existir

Registro según la plantilla de [INCIDENTES.md](INCIDENTES.md) (sección 5). Sin datos de clientes, teléfonos, identificadores de Meta, tokens ni PIN.

```text
Fecha y hora: inicio el 02/12/2026 (hora no determinada; el propietario lo notó
  ese día); servicio restablecido el 03/12/2026 por la tarde (Argentina).
Detectado por: propietario, en su propio chat con el bot.
Componente: proveedor (Meta, WhatsApp Cloud API). PWA, base y Edge Function sin fallas.
Impacto: el bot no recibió ni respondió mensajes durante ~1 día para los
  4 usuarios de la beta. WhatsApp mostraba "Invita a … a volver a WhatsApp".
Contención: ninguna; no hubo interruptores ni cambios en la cola.
Causa: no determinada. La app de Meta perdió su número de prueba
  ("No hay números de teléfono disponibles para esta app") sin restricciones
  en la cuenta ni avisos por correo. Coincide con el nuevo diseño de la consola
  de Meta ("Paso 1. Pruébalo"). Sin confirmación de Meta.
Corrección: número de prueba nuevo, registrado y conectado (detalle abajo).
  Sin cambios de código, SQL ni versión del bot.
Verificación: el propietario mandó mensajes al número nuevo y el bot respondió (03/12/2026).
Pendientes: ver la sección "Pendientes".
```

## Diagnóstico

1. **WhatsApp:** el chat con el bot mostraba que el número ya no estaba en WhatsApp y el aviso de cifrado de extremo a extremo, que aparece cuando el número deja de usar la API de Meta.
2. **Meta for Developers → app → WhatsApp → "Paso 1. Pruébalo":** "No hay números de teléfono disponibles para esta app".
3. **Estado de la cuenta (Business Support Home):** sin restricciones. Sin correos de Meta.
4. **Portfolio → Cuentas de WhatsApp:** vacío. En la consola nueva, la cuenta del número de prueba figura como **"Cuenta de mensajes"** y no como "Cuenta de WhatsApp".

## Recuperación, en orden

| # | Paso | Resultado |
| --- | --- | --- |
| 1 | "Solicitar número de prueba" en la consola | Número nuevo creado. La consola pidió un token temporal para cargar destinatarios. |
| 2 | Volver a cargar y verificar los destinatarios | 4 de 5 lugares ocupados, igual que antes. |
| 3 | Revisar la configuración del webhook en la app | URL correcta y campo `messages` suscrito, sin cambios. |
| 4 | Cargar el identificador del número nuevo en `WHATSAPP_PHONE_NUMBER_ID` (Supabase, panel) | Lo hizo el propietario. **Quedó un valor incorrecto** (ver paso 10). |
| 5 | Panel Admin → número del bot | Actualizado; sincroniza el emisor de prueba aprobado para los avisos administrativos. |
| 6 | Prueba | WhatsApp decía que el número no existía. La consola fallaba con `GraphMethodException` código 100, subcódigo 33 ("el objeto no existe o faltan permisos"). |
| 7 | Token del Explorador de la API Graph con la **cuenta de mensajes nueva elegida** en la ventana de permisos | El token vio la cuenta. `GET <cuenta>/phone_numbers` devolvió el número con `status: PENDING`, `platform_type: NOT_APPLICABLE`, `code_verification_status: VERIFIED`. |
| 8 | `POST <número>/register` con `messaging_product=whatsapp` y un PIN de 6 dígitos elegido por el propietario | `status: CONNECTED`, `platform_type: CLOUD_API`. El PIN queda en poder del propietario. |
| 9 | `GET <cuenta>/subscribed_apps` | Solo estaba suscrita una app interna de Meta (la de la consola de prueba). `POST <cuenta>/subscribed_apps` con el token de la app del bot la agregó. El bot seguía sin responder. |
| 10 | Comparar la huella SHA-256 del identificador correcto con el digest del secreto en Supabase | **Distinta.** Se volvió a cargar el valor sin espacios ni saltos de línea; la huella coincidió y el bot respondió. |

`WHATSAPP_ACCESS_TOKEN` **no se cambió**: el token del bot siguió sirviendo con el número nuevo.

## Mensajes perdidos

- Durante el corte, Meta no entregó al bot los mensajes enviados al número viejo. No hay forma de recuperarlos desde Pesito.
- Entre el paso 8 y el paso 10, el webhook descartó los mensajes de prueba del propietario porque el número de destino no coincidía con el secreto (comportamiento esperado de `queue.ts`).
- No se reprocesó ni reenvió nada.

## Lecciones

- **Un número de prueba puede desaparecer sin aviso.** El número de prueba no es una base confiable para clientes que pagan; refuerza el pase a un número propio antes de cobrar ([PLANES_Y_PRECIOS.md](PLANES_Y_PRECIOS.md), pendiente 4).
- **Un número nuevo de Meta puede quedar sin registrar y sin suscribir la app.** Hay que comprobar `status`/`platform_type` y `subscribed_apps`, no solo la consola.
- **Al cargar un secreto a mano, comparar la huella.** El webhook descarta en silencio los mensajes de otro número, y el panel no muestra nada.

El procedimiento quedó agregado a [INCIDENTES.md](INCIDENTES.md) como escenario "El número del bot dejó de existir en WhatsApp".

## Pendientes

- ~~Avisar a los usuarios de la beta el número nuevo.~~ Hecho por el propietario (registrado el 13/12/2026).
- **13/12/2026:** el panel Admin → Operaciones del bot muestra "WhatsApp: Avisos activos", es decir, el emisor de prueba aprobado está sincronizado con el número nuevo. Todavía no llegó un aviso ni un código de renovación real con este número; se confirma en el próximo uso. Antes figuraba como sin verificar: los mensajes que el bot manda por su cuenta con el número nuevo: las alertas técnicas al administrador (`whatsapp_ops_notifications`) y el código de renovación al cliente (BE-19). Los dos salen solo si el número coincide con el emisor de prueba aprobado (`whatsapp_ops_config.verified_test_sender_digits`, que se sincroniza desde el panel Admin según la migración 044).
- Los tokens temporales de la consola y del Explorador vencen solos (~24 h). No se generó un token permanente nuevo.
- Causa raíz: no se va a investigar (decisión del propietario del 13/12/2026).
