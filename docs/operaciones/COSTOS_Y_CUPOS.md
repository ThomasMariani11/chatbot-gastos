# Costos y cupos de la beta — INF-15

Revisión de cuentas: 26/10/2026; publicación/aceptación: 27/10/2026 (Argentina). Actualización de precios de Meta y comisiones de Mercado Pago: 30/11/2026, sin cambios en cuentas, planes ni código. Objetivo del propietario: costo adicional USD 0 para cuatro usuarios. 035 y webhook v59/PR #46 publicados con autorización; sin cambios de plan, facturación o secretos. La gratuidad depende de las cuentas y del emisor efectivos, no del número de usuarios ni de un flag del cliente.

Los planes comerciales propuestos y su cálculo de costos están en [PLANES_Y_PRECIOS.md](PLANES_Y_PRECIOS.md); los planes y el cobro todavía no están implementados. El guardado directo, que baja a un mensaje del bot las cargas simples, está activo desde el 14/12/2026.

## Cupo diario compartido publicado

El propietario aprobó 100 solicitudes complejas/fotos y 200 transcripciones por día, compartidas, con avisos 75%/90% en el panel. La implementación 035 + gate de backend + contador de administrador está publicada y aceptada el 27/10/2026. Reinicia a medianoche de Argentina. Reserva antes de HTTP y cuenta fallos de forma conservadora; reglas locales y confirmaciones siguen disponibles al agotarse. Gemini queda denegado por política en esta beta. No cuenta tokens/dólares ni garantiza disponibilidad del proveedor.

La descripción de enfriamiento en memoria que sigue corresponde al control del proveedor. v59 añade además el gate SQL global 035 antes de cada solicitud, sin modificar los límites de la cuenta. Para contrato, pruebas, publicación ordenada y rollback que mantiene el corte, ver [validación actual](../planes/VALIDACION_INF_15.md). El contador propio quedó verificado con las pruebas reales del propietario.

## Límite por cliente (SEC-04)

Además del cupo global, cada cliente tiene un límite diario propio por carril: Qwen (fotos y mensajes largos) **15** y Whisper (audios) **25** por día. El administrador está exento. Reinicia a medianoche de Argentina, igual que el global. Un cliente puede agotar un carril y seguir usando el otro, y las reglas locales siguen disponibles.

**Editarlos:** desde el panel de administración (requiere MFA), un envío por carril con el límite global y el de cada cliente. Ambos deben estar entre 1 y 10000 y el de cada cliente no puede superar el global.

**Recalcular al pasar a IA paga:**
1. Tomar el costo promedio por uso de cada carril según el panel y el precio vigente del proveedor en su consola (no copiar precios de este documento).
2. Límite por cliente = presupuesto mensual por cliente ÷ días del mes ÷ costo promedio por uso.
3. Mantener el global como techo de gasto diario total.
4. Antes de cambiar proveedor o plan, seguir el punto 6 de "Operación con costo objetivo cero".

## Estado comprobado

| Servicio | Comprobación | Alcance |
| --- | --- | --- |
| Groq | Consola autenticada: organización Personal, Default Project, Free / Current Plan / $0. Global Zero Data Retention activado el 17/12/2026 por el propietario. | No se creó ni revocó una clave. Límites base de la organización leídos sin llamadas de inferencia. |
| Supabase | Organización del proyecto productivo: FREE, compute NANO; Usage informa sin facturar excedentes en ese plan | Valores del ciclo visible, con refresco diferido; no representan una garantía de capacidad futura. |
| Meta | App en desarrollo, emisor marcado como número de prueba; coincide con el aprobado para avisos | Paso 2 ofrece registrar número propio y agregar pagos; no se ejecutó ninguna acción. No se revisó un libro de facturas ni se certificó la tarifa de un número real. |
| Gemini | Credencial presente; gate 035 deniega Google en la beta | No es respaldo automático de Groq. Nivel de facturación de Google sin verificar; no usarlo como alternativa gratuita garantizada. |
| GitHub Pages/Actions | Sitio estático público y workflow del repositorio; cuatro controles de CI | No se contrató un runner, hosting o monitor nuevo; no se promete un costo contractual por inferencia del código. |

### Groq: límites observados

| Modelo | Solicitudes/min | Solicitudes/día | Tokens/min | Tokens/día | Audio/hora | Audio/día |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| qwen/qwen3.8-27b | 30 | 1.000 | 8.000 | 200.000 | — | — |
| whisper-large-v3-turbo | 20 | 2.000 | — | — | 7.200 s | 28.800 s |

Los cuatro usuarios comparten los límites de organización: no se multiplican por cuatro ni por cantidad de claves. Fotos, contexto y respuestas largas cambian el consumo. La referencia antigua de unas 20–25 extracciones por persona/día es una estimación de fixtures, no una cuota impuesta ni una promesa. Qwen permite hasta 4096 tokens de salida por intento en el código actual, lo cual tampoco equivale a su consumo real.

La fuente para revisar límites futuros es la consola de la organización/proyecto, no una tabla pública tomada como garantía. Groq devuelve 429 al superar sus límites; pasar a Developer requiere una acción de facturación. [Límites oficiales](https://console.groq.com/docs/rate-limits), [facturación](https://console.groq.com/docs/billing-faqs) y [límites de gasto](https://console.groq.com/docs/spend-limits). Los límites monetarios del panel de planes pagos no son un presupuesto local de esta app Free.

### Supabase: muestra del ciclo observado

| Recurso | Uso visible | Incluido visible |
| --- | ---: | ---: |
| Egress | 0,16 GB | 5 GB |
| Base | 35 MB | 500 MB |
| Almacenamiento | 0 GB | 1 GB |
| Usuarios activos mensuales | 6 | 50.000 |
| Invocaciones Edge | 683 | 500.000 |
| Mensajes Realtime | 189 | 2.000.000 |
| Pico de conexiones Realtime | 4 | 200 |
| Ingesta de logs | 0,33 GB | 1 GB |
| Consulta de logs | 4,15 GB | 100 GB |

El panel cuenta usuarios de prueba además de las cuatro personas de la beta. La muestra no es un pronóstico ni una comprobación de facturas. En Free pueden restringirse servicios al alcanzar cupos; Spend Cap es una función de Pro y no se debe confundir con un bloqueo universal a todos sus extras. [Control de costos de Supabase](https://supabase.com/docs/guides/platform/cost-control). No activar Pro, PITR, IPv4, réplicas, dominios, log drains o recursos pagos para resolver un límite sin autorización específica.

## Controles que sí ejecuta el código

- Autorización/suscripción y bot activo antes de interpretar; comandos, consultas, correcciones y textos comprendidos por reglas locales evitan IA.
- Con GROQ_API_KEY no vacía se selecciona Groq. Un 429/503 termina con diagnóstico y pedido de texto persistido; no salta a Gemini. El checkpoint permite reintentar la aplicación/envío sin volver a interpretar ese mensaje.
- Whisper transcribe una vez por intento; si reglas/completado locales bastan, evita Qwen. Una imagen o un texto complejo puede requerir Qwen. No se invoca IA por cada movimiento de una lista.
- Qwen tiene timeout de 6 s para texto y 10 s para imagen; Whisper 10 s; existe presupuesto global de interpretación y límites de bytes. El estado de enfriamiento atiende headers de solicitudes/tokens y permite esperar hasta 3,5 s antes de rechazar. Está **en memoria por instancia**: no es un contador diario compartido ni reserva atómica de cuota entre workers. Los límites organizacionales los impone el proveedor; 035 reserva además las 100/200 solicitudes propias en la base.
- Los logs admiten códigos y números controlados; algunos intentos exponen remaining/retry_after técnicos. No hay un contador durable de tokens facturados ni una alerta de gasto monetario configurada por esta revisión. Las métricas de operaciones, retrasos y pedidos de texto de INF-14 no equivalen a consumo facturado de Groq.
- El transporte WhatsApp construye únicamente mensajes type=text. Ante un rechazo mantiene ese tipo; no habilita plantillas, otra cuenta o un proveedor pago. La variante argentina puede generar hasta dos peticiones, con el mismo timeout; petición, envío aceptado y entrega facturada son conceptos distintos.
- Los avisos administrativos automáticos usan el emisor de prueba aprobado y comparación con Meta antes de enviar, con ventana de 23 h 55 min, frecuencia y bandeja durable. Esta restricción **es propia de los avisos**: no afirmar que exista una comprobación global del emisor en todas las respuestas normales.

## Campos históricos sin efecto de corte

app_settings.paid_service_messages_authorized y cost_guard_date provienen de 001. Ninguna ruta activa del webhook los consulta. La lectura agregada encontró cuatro fechas vencidas y una bandera paid verdadera; no demuestra un cargo, una autorización actual de pagos ni que la cuenta de Meta tenga facturación activa. No se cambiaron filas ni se borraron columnas.

Se declaran **heredados y sin efecto de bloqueo**. No usarlos en una guía o interfaz como interruptor de facturación. Una retirada futura requiere revisar consumidores y una migración nueva; no reescribir 001 ni aplicar retroactivamente el corte de septiembre. Toda política de corte nueva exige fecha vigente, ámbito, comportamiento de mensajes en cola, aviso seguro y aprobación concreta antes de producción.

## Operación con costo objetivo cero

1. Antes de cada cambio de proveedor, emisor o plan, verificar en sus consolas el plan y los cupos efectivos. Registrar fecha y metadatos saneados; nunca copiar claves o medios de pago al repo.
2. Mantener Groq/Supabase en Free, conservar el emisor de prueba confirmado y no activar plantillas, paid tiers ni complementos. El gate 035 deniega Gemini si falta Groq; no habilitar otra política/proveedor sin revisar facturación y autorización.
3. Revisar Usage/Rate Limits de Groq y Usage de Supabase durante la beta. Para los cupos reales de los proveedores, investigar manualmente al 75% y antes del 90%. Los avisos del contador propio están publicados en el panel; no leen el consumo facturado del proveedor. No cortar confirmaciones pendientes ni eliminar mensajes para maquillar consumo.
4. Ante 429, no crear claves nuevas para evadir cupos ni habilitar un plan pago. Conservar el checkpoint/cola y pedir texto para la vía local. Con imagen/audio ambiguo, el pedido de texto no significa que se haya cargado el comprobante. El panel muestra degradación si se acumulan pedidos de texto según INF-14.
5. Antes de aumentar usuarios, tamaño de medios o reintentos, medir volumen de peticiones/tokens, duración de audios, tamaño de base/egress/logs e invocaciones Edge. Los cron activos se ejecutan cada minuto para recuperación/observación; la limpieza horaria está activa desde el 26/11/2026 y retira contenido de mensajes de más de 30 días (`MONITOREO_Y_RETENCION.md`). No equivalen necesariamente a una invocación Edge por tick.
6. Cualquier paso a número propio o plan pago necesita revisar precios, facturación, límites y mecanismos de corte. Un presupuesto de alerta no es garantía de ausencia de cargos. Los backups siguen pendientes.

## Meta: cobro de mensajes de servicio

**Discrepancia resuelta el 30/11/2026.** El 26/10/2026 se había registrado una contradicción: la [FAQ oficial](https://whatsappbusiness.com/resources/faq/) anunciaba cobro de mensajes de servicio desde el 01/10/2026, y la [página comercial de precios](https://business.whatsapp.com/products/platform-pricing) los describía como gratuitos dentro de 24 horas. La [documentación de precios para desarrolladores](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing), leída el 30/11/2026, confirma el cobro:

- **Mensajes de servicio** (respuestas de texto libre dentro de la ventana de 24 h, que es todo lo que envía el bot): fueron gratuitos hasta el 30/09/2026. **Desde el 01/10/2026 se cobran por mensaje.**
- **Cupo gratuito:** 1.000 mensajes de servicio *entregados* por mes **por número emisor**. No se acumulan y se reinician cada mes. La gratuidad de ese cupo exige que la cuenta tenga un medio de pago cargado.
- **Plantillas utility dentro de una ventana abierta:** dejaron de ser gratuitas desde el 01/10/2026.
- La tarifa depende del país del **destinatario**, no del emisor. Meta solo cambia precios el primer día de cada trimestre, con al menos un mes de aviso.

**Tarifas para destinatarios de Argentina (USD por mensaje, desde el 01/10/2026).** Provienen de proveedores que reproducen la tabla de Meta ([ManyChat](https://help.manychat.com/hc/en-us/articles/14281380243740-WhatsApp-pricing-guide), [SleekFlow](https://help.sleekflow.io/en_US/whatsapp/pricing), [360dialog](https://360dialog.com/blog/whatsapp-service-message-charging-october-2026/)). La tabla oficial en PDF/CSV no se descargó en esta revisión.

| Categoría | USD por mensaje | Observación |
| --- | ---: | --- |
| Servicio | 0,0260 | Las fuentes coinciden. |
| Utility | 0,0299 | |
| Autenticación | 0,0299 | |
| Marketing | 0,0710 | Una fuente indica 0,0618. |

**Impacto estimado (solo para planificar, no es una factura).** El uso real de la beta (ver la tabla siguiente) muestra casi una respuesta del bot por cada mensaje recibido y unos 60 mensajes de servicio por usuario al mes. Con ese uso, el cupo gratuito de 1.000 mensajes alcanza para unos 15 usuarios. Superado el cupo, cada usuario cuesta unos USD 1,6 al mes (60 × 0,026). Un usuario intensivo, de unos 180 mensajes por mes, costaría unos USD 4,7. Reducir respuestas por movimiento es la palanca principal de costo.

**Efecto sobre la beta (verificado por el propietario el 30/11/2026, sin cambios en la cuenta).**

- El emisor del webhook es el **número de prueba** de Meta. Se comparó la huella SHA-256 del ID que muestra la consola de Meta con el digest del secreto `WHATSAPP_PHONE_NUMBER_ID`, sin exponer el valor.
- La lista de destinatarios verificados del número de prueba tiene **4 de 5** lugares ocupados. Hay lugar para una sola persona más; a partir de la sexta hace falta un número propio.
- **No hay medio de pago cargado.** No se agregó ninguno.
- **Actualización 03/12/2026:** el número de prueba se perdió el 02/12/2026 y se reemplazó por otro número de prueba ([incidente](INCIDENTE_2026-12-02_NUMERO_DE_PRUEBA.md)). Siguen 4 de 5 destinatarios y sin medio de pago. Las estadísticas de arriba corresponden al número anterior.
- Estadísticas de WhatsApp Manager desde el 01/10/2026 (aproximadas según la propia consola; período informado por el propietario):

| Métrica | Valor |
| --- | ---: |
| Mensajes enviados / entregados | 506 / 506 |
| Mensajes recibidos | 504 |
| Servicio entregado como "Atención al cliente gratuita" | 503 |
| Utility entregados, contados como pagos | 3 |
| Cargos totales aproximados | USD 0,00 |

Conclusión: los envíos **siguen funcionando** después del 01/10/2026 sin medio de pago, y los mensajes de servicio entran en el cupo gratuito. Los 3 mensajes utility figuran como pagos pero con cargo USD 0; el transporte del bot solo construye `type=text`, así que probablemente sean envíos de prueba de la consola de Meta (sin verificar). Que no haya cargos con el número de prueba no garantiza lo mismo con un número propio. Pasar a un número propio sigue requiriendo la autorización y la revisión del punto 6 de "Operación con costo objetivo cero".

Esta revisión no da por comprobada una factura ni la gratuidad de Gemini. [Facturación de Google](https://ai.google.dev/gemini-api/docs/billing/).

## Mercado Pago: comisiones de cobro

Fuente: [Comisiones y cargos](https://www.mercadopago.com.ar/ayuda/26748), vigente desde el 19/10/2026 y leída el 30/11/2026. Es la referencia para cobrar suscripciones; **HormiGuita todavía no tiene una integración de cobro en el código.**

Link de pago y Checkouts (todos los medios de pago: tarjetas, efectivo, transferencia, dinero en cuenta, Mercado Crédito):

| Dinero disponible | Comisión | Con IVA 21% |
| --- | ---: | ---: |
| En el momento | 6,29% + IVA | 7,61% |
| 10 días | 4,39% + IVA | 5,31% |
| 18 días | 3,39% + IVA | 4,10% |
| 35 días | 1,49% + IVA | 1,80% |

- La comisión puede variar por la retención de **Ingresos Brutos (IIBB)**, según la empresa de Mercado Libre en la que esté registrado el vendedor. La página no informa el porcentaje.
- Para una suscripción mensual, elegir el plazo de **35 días** minimiza la comisión.
- Monotributo, IIBB y facturación quedan fuera de este documento y deben confirmarse con un contador.
- Antes de integrar cobros, volver a leer la página de comisiones: no copiar estos porcentajes como contrato.

## Evidencia y pendientes

[Snapshot saneado](../planes/evidencias/INF_15_2026-10-26.json) y [validación INF-15](../planes/VALIDACION_INF_15.md). Sin claves, teléfonos de clientes, contenido financiero ni facturas privadas. La revisión original de PR #45 fue documental; la implementación 035/v59/PR #46 está publicada y aceptada. La revisión del emisor de prueba y de las cuentas Free quedó completada. INF-15 quedó cerrado en el alcance de la beta; garantías universales de costos y cualquier retirada futura de campos heredados quedan fuera de ese cierre; no se promete un bloqueo universal de USD 0 desde el código actual. Pasar a un emisor real o habilitar Gemini requiere otra comprobación y autorización.
