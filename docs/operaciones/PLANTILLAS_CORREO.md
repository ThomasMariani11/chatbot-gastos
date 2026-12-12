# Plantillas de correo de Supabase Auth

Fuente versionada de los correos que manda Supabase Auth. Se cargan **a mano** en el panel: Supabase → proyecto de la app → **Authentication → Emails → Templates** (no se usa `config push`). Si se cambia una plantilla en el panel, actualizar también este archivo.

**12/12/2026:** colores alineados a la paleta celeste de la app: fondo `#eaf5f9`, botón `#1f6f8b`, código `#1a6580` y rótulo HORMIGUITA en naranja `#c4420f`. **Pendiente del propietario:** volver a pegar las tres plantillas en el panel de Supabase; hasta entonces los correos siguen saliendo con el naranja y el beige.

**Por qué existen:** las plantillas por defecto están en inglés, son genéricas y llegaban como correo no deseado con aspecto de estafa (19/11/2026).

**Criterios:**
- En español, con la marca HormiGuita, y explicando por qué llega el correo.
- Sin imágenes externas ni adjuntos (empeoran la entrega).
- Avisar qué hacer si no fue la persona, y que HormiGuita nunca pide contraseñas ni datos bancarios por correo.
- Sin datos financieros ni información de la cuenta más allá del correo.

**Remitente** (Authentication → Emails → SMTP Settings): nombre `HormiGuita`. Mientras se use Gmail, el correo sale desde la dirección del propietario; con un dominio propio y un servicio transaccional (Fase 3) mejora la entrega.

**Correos que usa la app** (desde el 19/11/2026 ya no existe el ingreso con enlace por correo):

| Plantilla en Supabase | Para qué | Variable |
|---|---|---|
| Confirm signup | Confirmar el correo al crear la cuenta | `{{ .ConfirmationURL }}` (enlace) |
| Reset Password | Recuperar la contraseña: la app pide **el código** y la contraseña nueva | `{{ .Token }}` (código de un solo uso) |
| Change Email Address | Confirmar un cambio de correo | `{{ .ConfirmationURL }}` (enlace) |

La plantilla **Reset Password** muestra el código y **no** un enlace: así funciona en cualquier dispositivo, aunque el correo se abra en otro navegador.

---

## 1. Confirm signup (confirmar el alta)

**Asunto:** `Confirmá tu cuenta de HormiGuita`

```html
<div style="margin:0;padding:24px 12px;background:#eaf5f9;font-family:Arial,Helvetica,sans-serif;color:#141414;">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px 24px;">
    <p style="margin:0 0 4px;font-size:13px;font-weight:bold;letter-spacing:1px;color:#c4420f;">HORMIGUITA</p>
    <h1 style="margin:0 0 16px;font-size:22px;color:#141414;">Confirmá tu cuenta</h1>
    <p style="margin:0 0 12px;font-size:15px;line-height:1.5;">¡Hola! Recibimos un pedido para crear una cuenta en HormiGuita con este correo ({{ .Email }}).</p>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.5;">Para activarla, tocá el botón:</p>
    <p style="margin:0 0 24px;text-align:center;">
      <a href="{{ .ConfirmationURL }}" style="display:inline-block;background:#1f6f8b;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 24px;border-radius:8px;">Confirmar mi cuenta</a>
    </p>
    <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#56606a;">Si no creaste una cuenta en HormiGuita, ignorá este correo: no se va a activar nada.</p>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#56606a;">HormiGuita nunca te va a pedir tu contraseña ni datos bancarios por correo.</p>
  </div>
</div>
```

## 2. Reset Password (recuperar la contraseña con un código)

**Asunto:** `Tu código para cambiar la contraseña de HormiGuita`

```html
<div style="margin:0;padding:24px 12px;background:#eaf5f9;font-family:Arial,Helvetica,sans-serif;color:#141414;">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px 24px;">
    <p style="margin:0 0 4px;font-size:13px;font-weight:bold;letter-spacing:1px;color:#c4420f;">HORMIGUITA</p>
    <h1 style="margin:0 0 16px;font-size:22px;color:#141414;">Cambiá tu contraseña</h1>
    <p style="margin:0 0 12px;font-size:15px;line-height:1.5;">Pediste recuperar la contraseña de tu cuenta de HormiGuita ({{ .Email }}).</p>
    <p style="margin:0 0 12px;font-size:15px;line-height:1.5;">Escribí este código en la app, junto con tu contraseña nueva:</p>
    <p style="margin:0 0 20px;text-align:center;font-size:32px;font-weight:bold;letter-spacing:6px;color:#1a6580;font-family:'Courier New',Courier,monospace;">{{ .Token }}</p>
    <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#56606a;">El código sirve una sola vez y vence en poco tiempo. Si no lo pediste vos, ignorá este correo: tu contraseña sigue igual.</p>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#56606a;">HormiGuita nunca te va a pedir tu contraseña ni datos bancarios por correo.</p>
  </div>
</div>
```

## 3. Change Email Address (cambio de correo)

**Asunto:** `Confirmá el cambio de correo en HormiGuita`

```html
<div style="margin:0;padding:24px 12px;background:#eaf5f9;font-family:Arial,Helvetica,sans-serif;color:#141414;">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px 24px;">
    <p style="margin:0 0 4px;font-size:13px;font-weight:bold;letter-spacing:1px;color:#c4420f;">HORMIGUITA</p>
    <h1 style="margin:0 0 16px;font-size:22px;color:#141414;">Confirmá el cambio de correo</h1>
    <p style="margin:0 0 12px;font-size:15px;line-height:1.5;">Recibimos un pedido para cambiar el correo de tu cuenta de HormiGuita a {{ .Email }}.</p>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.5;">Si fuiste vos, confirmalo con el botón:</p>
    <p style="margin:0 0 24px;text-align:center;">
      <a href="{{ .ConfirmationURL }}" style="display:inline-block;background:#1f6f8b;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 24px;border-radius:8px;">Confirmar el cambio</a>
    </p>
    <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#56606a;">Si no lo pediste vos, no toques el botón y escribinos por WhatsApp: tu correo actual sigue igual.</p>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#56606a;">HormiGuita nunca te va a pedir tu contraseña ni datos bancarios por correo.</p>
  </div>
</div>
```

---

## Si siguen llegando a spam

1. Pedile a quien lo recibió que lo marque como "No es spam" (Gmail aprende de eso).
2. Verificar que el nombre del remitente sea `HormiGuita` y el asunto, el de esta guía.
3. Solución de fondo: dominio propio y servicio de correo transaccional (Brevo, Resend) con SPF, DKIM y DMARC configurados. Queda para la Fase 3.
