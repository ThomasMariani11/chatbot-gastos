# Mudanza de la PWA a app.hormiguita.app (diseño)

Fecha: 18/12/2026. Decisiones del propietario en la conversación de ese día. **Diseño aprobado por el propietario el 18/12/2026.** Se implementa por etapas: al terminar cada una, frenar y preguntar antes de seguir. Modelo sugerido: Sonnet con esfuerzo medio para las etapas 1 y 3; Opus para la 2.

## Intención

La PWA hoy se publica en GitHub Pages (`thomasmariani11.github.io/chatbot-gastos/`). Hay que moverla porque:

- Los términos de GitHub Pages no permiten usarlo para un SaaS comercial, y HormiGuita va a cobrar.
- En el plan gratis, GitHub Pages obliga a que el repositorio sea público. El propietario quiere pasarlo a privado.
- Con dominio propio se pueden enviar cabeceras HTTP de seguridad (INF-13).

## Decisiones del propietario

- Dominio `hormiguita.app`, comprado en Cloudflare Registrar.
- La app va en **`app.hormiguita.app`**. `hormiguita.app` queda para la futura página de presentación, que irá en un repositorio aparte.
- Hosting: **Cloudflare Pages**.
- Publicación (camino 1): el CI actual de GitHub publica en Cloudflare después de los cuatro controles. Cloudflare no compila por su cuenta.
- El trabajo diario no cambia: código, PR, controles y merge en GitHub.

## Objetivos

1. La app funciona en `https://app.hormiguita.app/`, publicada solo desde `main` y solo si pasan los cuatro controles.
2. `https://hormiguita.app/privacidad` muestra la política. Es la URL estable que se carga en Meta.
3. Los usuarios llegan a la dirección nueva desde la vieja, incluida la app ya instalada.
4. Cabeceras de seguridad propias: HSTS, prohibir que la app se muestre dentro de otro sitio, `nosniff`, política de referencia y permisos.
5. El repositorio puede pasar a privado sin que la dirección vieja quede rota.

## No objetivos

- La página de presentación de `hormiguita.app`.
- Cambios en la base de datos, el bot o los datos de los usuarios.
- Mudar el correo de Auth a un dominio propio.

## Anti-objetivos

- Publicar una versión que no pasó los controles.
- Cortar el servicio durante la mudanza.
- Perder movimientos, cuentas o vínculos de WhatsApp.
- Dejar secretos de Cloudflare en el repositorio o en la app.

## Restricciones

- Las Actions siguen fijadas por SHA. La CLI de Cloudflare (`wrangler`) se usa con versión exacta, igual que la de Supabase.
- El permiso de Cloudflare (API token) va solo como secreto de GitHub, limitado a **Cloudflare Pages: Edit** de esta cuenta. El identificador de cuenta también va como secreto.
- Configuración de Supabase Auth: se cambia en el panel; nunca `config push`.
- Costo: USD 0 en Cloudflare Pages Free (500 publicaciones por mes; hoy se usan unas 100 en un mes movido).

## Enfoques considerados

1. **El CI de GitHub sube la app a Cloudflare (elegido).** Mantiene los controles previos y el número de versión; requiere un token de Cloudflare en GitHub.
2. **Cloudflare compila desde GitHub.** No requiere tokens, pero publica aunque fallen las pruebas y obliga a rehacer el número de versión. Descartado.
3. **App en `hormiguita.app`.** Choca con la página de presentación en un repositorio aparte. Descartado por el propietario.

## Cómo queda

| Dirección | Qué muestra | Cómo |
| --- | --- | --- |
| `app.hormiguita.app/` | La app | Proyecto de Cloudflare Pages `hormiguita-app`, base `/` |
| `app.hormiguita.app/privacidad` | La política | `privacidad.html` (Cloudflare sirve las URL sin `.html`) |
| `hormiguita.app/privacidad` | La política | Regla de redirección de Cloudflare (302) a la de arriba |
| `hormiguita.app/*` | La app | Regla de redirección (302) a `app.hormiguita.app` |
| `thomasmariani11.github.io/chatbot-gastos/` | Etapa 1: la app; etapa 2: "Nos mudamos" | GitHub Pages; etapa 3: repositorio público chico |

Las redirecciones de `hormiguita.app` son 302 (temporales), para que la página de presentación pueda reemplazarlas sin caché de navegador.

## Etapas

### Etapa 1: doble publicación (sin cortes)

- **Código:**
  - `vite.config.ts` toma la ruta base de `PWA_BASE`; por defecto `/`.
  - El CI compila dos veces: `/` para Cloudflare y `/chatbot-gastos/` para GitHub Pages.
  - El job **Publicar** sube a los dos destinos.
  - `public/_headers` con cabeceras de seguridad y de caché: `sw.js`, `version.json` e `index.html` sin caché; `/assets/*` inmutables. GitHub Pages lo ignora.
  - `config/environments.json`: `siteUrl` pasa a `https://app.hormiguita.app/`.
  - El ensayo de release detecta la ruta base de cada build, porque el rollback compila la versión anterior con `/chatbot-gastos/`.
- **Propietario, en paneles:**
  - Crear el token y el identificador de cuenta en Cloudflare y cargarlos como secretos de GitHub.
  - Crear el proyecto `hormiguita-app` y conectar `app.hormiguita.app`.
  - Reglas de redirección de `hormiguita.app`.
  - Supabase Auth → URL Configuration: agregar `https://app.hormiguita.app/**` a las direcciones permitidas, sin quitar la vieja.
- **Verificación:** ingreso, Resumen, carga, recuperación de contraseña y notificaciones en la dirección nueva, con la cuenta del propietario. Cabeceras con `curl`.

### Etapa 2: cambio de dirección principal

- Supabase Auth: `site_url` pasa a `https://app.hormiguita.app/`. Los correos de alta y recuperación llevan a la dirección nueva. La vieja se conserva en las permitidas durante la transición.
- Meta: URL de privacidad `https://hormiguita.app/privacidad`.
- GitHub Pages pasa a publicar "Nos mudamos": un `index.html` con enlace a la dirección nueva, también para `404.html`, y un `sw.js` que se da de baja y recarga, para que las apps instaladas muestren el aviso. Esa baja también hace caducar las suscripciones push viejas, que el bot borra solo al recibir 404/410.
- Mensajes de la app que apuntan a la dirección vieja (por ejemplo, el aviso de ícono nuevo en iPhone): revisar y actualizar.
- Aviso a los usuarios por el propietario: reinstalar la app, volver a iniciar sesión y reactivar las notificaciones.

### Etapa 3: repositorio privado (decisión aparte)

- Antes: publicar el aviso "Nos mudamos" desde el repositorio público `thomasmariani11.github.io`, en la carpeta `chatbot-gastos/`, que sigue respondiendo en la misma dirección. Recién después, pasar `chatbot-gastos` a privado.
- Efectos en el plan gratis de GitHub: las protecciones de `main` dejan de aplicarse, aunque el job Publicar sigue esperando los cuatro controles; y los minutos de Actions pasan a tener un tope de USD 12 por mes, unos 2.000 minutos. Medido: unos 740 minutos en los primeros 18 días de diciembre.

## Rollback

- **Etapa 1:** GitHub Pages sigue publicando la app; si Cloudflare falla, se apaga su paso de publicación y no cambia nada para los usuarios.
- **Etapa 2:** volver a publicar la app en GitHub Pages en lugar del aviso y restaurar `site_url` en Supabase. Cloudflare Pages también conserva las publicaciones anteriores para volver atrás desde su panel.
- Sin cambios de SQL ni del bot.

## Queda a criterio de quien implemente

- Texto y diseño de la página "Nos mudamos", dentro de la marca.
- Valores exactos de `Permissions-Policy` y de caché.
- Si `_headers` repite la CSP del HTML o solo agrega `frame-ancestors`; debe ser compatible con la CSP vigente.
