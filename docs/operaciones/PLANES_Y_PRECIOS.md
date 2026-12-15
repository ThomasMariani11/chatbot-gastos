# Planes y precios de HormiGuita

**Estado:** propuesta comercial acordada con el propietario el 02/12/2026. **Los planes no están implementados**: la PWA, el SQL y el webhook todavía no distinguen planes ni cuentan cargas por plan. El guardado directo, que era condición del precio, está publicado y activo para todas las cuentas desde el 14/12/2026. Este documento no autoriza cambios en producción, en proveedores ni en facturación.

Costos de referencia: [COSTOS_Y_CUPOS.md](COSTOS_Y_CUPOS.md) (Meta y Mercado Pago, revisados el 30/11/2026).

## Planes

| | **Personal** | **Emprendedor** |
| --- | --- | --- |
| Para quién | Gastos e ingresos propios o del hogar. | Personas que venden o prestan servicios y registran muchas ventas y gastos por día. |
| Precio mensual | **ARS 10.000** | **ARS 20.000** |
| Precio anual (10 meses pagos) | **ARS 100.000** | **ARS 200.000** |
| Cargas por WhatsApp | **10 por día, hasta 150 por mes** | **30 por día, hasta 330 por mes** |
| Funciones | Todas | Todas |

- **Los dos planes incluyen todas las funciones:** bot con texto, audio y fotos; PWA; resumen; presupuesto; cuotas; ARS y USD; avisos push; exportación CSV. Solo cambia la cantidad de cargas.
- **Prueba gratuita:** 14 días con las condiciones del plan Personal.
- Las cargas desde la PWA **no cuentan** para el tope.
- Las consultas ("¿cuánto gasté?") y los comandos **no cuentan** como cargas.
- Un mensaje con varios movimientos cuenta como **una** carga.
- Al llegar al tope diario o mensual, el bot avisa que se puede seguir cargando desde la PWA o pasar a Emprendedor. El tope diario se reinicia a la medianoche de Argentina y el mensual el primer día de cada mes.

## Decisión asociada: guardado directo

El propietario decidió el 02/12/2026 reemplazar la confirmación explícita por **guardado directo** en los casos simples. Es condición del precio: con dos mensajes del bot por carga, el plan Personal debería costar unos ARS 15.000 para no dejar pérdida.

- **Guardado directo:** el parser local interpreta el movimiento con seguridad (por ejemplo, "café 2500"). El bot guarda y responde una sola vez, ofreciendo **DESHACER**.
- **Revisión con confirmación:** interviene la IA (audio, foto o texto complejo), hay varios importes o falta un dato. Se mantiene el flujo actual.

**Publicado el 14/12/2026 (PR #169, SQL 064, webhook v89), con el interruptor en `on` para todas las cuentas.** Criterio de "simple", DESHACER, interruptor y orden de publicación en `docs/superpowers/specs/2026-12-13-guardado-directo-design.md` y `DEPLOY_Y_ROLLBACK.md` → "Contrato 064". Resumen: un solo movimiento del parser local, con importe y concepto, sin cuotas; importes de ARS 100 a 5.000.000 sin centavos (US$ 1 a 5.000); sin fecha futura ni dudas de tipo; DESHACER anula el último durante 24 h. Todo lo demás sigue con lista y CONFIRMAR. Para probar frases sin red: `npm run probar:frases`.

## Cálculo

Peor caso: **sin** contar los 1.000 mensajes de servicio gratuitos por mes de Meta, con dólar oficial de referencia de ARS 1.600 (Banco Nación, ~ARS 1.580 al 19/11/2026). No incluye monotributo ni Ingresos Brutos.

### Costos unitarios

| Concepto | USD |
| --- | ---: |
| Mensaje de servicio de Meta (destinatario de Argentina) | 0,026 |
| Carga con guardado directo (1 mensaje del bot) | 0,026 |
| Carga con revisión (2 mensajes del bot) | 0,052 |
| IA por carga (promedio: la mayoría usa el parser local) | ~0,001 |
| **Carga promedio** (80% directa, 20% con revisión, más IA) | **~0,032** |
| Consulta (1 mensaje del bot) | 0,026 |
| Costos fijos por usuario (USD 29 por mes entre 30 usuarios) | 0,97 |
| Mercado Pago, cobro a 35 días | 1,80% del precio |

Costos fijos mensuales estimados: Supabase Pro USD 25, línea prepaga del bot ~USD 3 y dominio ~USD 1. Hosting en Cloudflare Pages: USD 0.

### Usuario de referencia

Se modela un usuario que **carga cada movimiento en el momento** en que ocurre, que es el uso real del bot. No se supone que los usuarios junten varios gastos en un solo mensaje.

| | Personal | Emprendedor |
| --- | --- | --- |
| Día de semana (22 por mes) | 5 cargas: café, almuerzo, kiosco, súper, delivery o viaje | 12 cargas: ventas y gastos del emprendimiento |
| Fin de semana (8 por mes) | 3 cargas | 6 cargas |
| Movimientos mensuales | 14: sueldo, alquiler, expensas, servicios, celular, tarjeta, gimnasio, streaming, recargas de SUBE | 20 |
| Consultas por mes | 12 | 20 |
| **Cargas por mes** | **148** | **332** |

### Resultado

| | Personal | Emprendedor |
| --- | ---: | ---: |
| Cargas (USD) | 4,77 | 10,69 |
| Consultas (USD) | 0,31 | 0,52 |
| Costos fijos (USD) | 0,97 | 0,97 |
| **Costo mensual, peor caso (USD)** | **6,05** | **12,18** |
| Precio mínimo sin pérdida | ~ARS 9.900 | ~ARS 19.900 |
| **Precio elegido** | **ARS 10.000** | **ARS 20.000** |
| Ingreso neto de Mercado Pago (USD) | 6,14 | 12,28 |

Los topes mensuales (150 y 330) son las cargas que el precio cubre sin pérdida en el peor caso. El usuario de referencia entra completo en su plan.

**Uso observado en la beta:** unas 2 interacciones por usuario por día, aproximadamente 1 carga diaria. Con ese uso, un usuario Personal deja unos USD 4 por mes de margen. El cálculo de arriba protege contra el usuario más constante.

## Cuándo revisar los precios

- Una vez por trimestre. Meta solo modifica tarifas el primer día de cada trimestre, con al menos un mes de aviso.
- Si cambian el tipo de cambio, la tarifa de Meta para Argentina, la comisión de Mercado Pago o el plan de Supabase.
- Si la proporción real de cargas con guardado directo queda por debajo del 80%.

## Pendiente antes de cobrar

1. ~~Diseñar e implementar el guardado directo.~~ Hecho el 14/12/2026.
2. Diseñar e implementar los planes: plan por usuario, contador atómico de cargas por día y por mes, control en el webhook antes de interpretar y aviso al llegar al tope.
3. Integrar el cobro con Mercado Pago. Hoy no existe.
4. Pasar a un número propio de WhatsApp con medio de pago en Meta. El número de prueba admite 5 destinatarios y tiene 4 ocupados (30/11/2026). Al darlo de alta, poner `HormiGuita` como nombre visible y el logo como foto de perfil: con el número de prueba no se puede, porque Meta no permite editar su perfil (13/12/2026). Se hace en Meta Business Suite → Configuración → Cuentas de WhatsApp → número → Perfil de teléfono.
5. Mover el hosting de la PWA fuera de GitHub Pages, cuyos términos no admiten un SaaS comercial. Opción evaluada: Cloudflare Pages.
6. Pasar Supabase a Pro.
7. Confirmar monotributo e Ingresos Brutos con un contador.

Cada paso que cambie proveedores, costos, hosting o producción requiere autorización explícita del propietario.
