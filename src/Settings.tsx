import { Icon } from './Icons';
import { useUpdateBlocker } from './PwaUpdates';
import type { ProfileDraft, ProfileDraftState } from './profileDraft';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { requestWhatsAppLinkCode } from './whatsappLink';
import { usePwaInstall } from './usePwaInstall';
import { InstallAppModal } from './InstallAppModal';
import { useSwipeBack } from './useSwipeBack';
import { PushNotificationsRow } from './PushNotificationsRow';
import { AccountDataCard } from './AccountDataCard';
import { BrandName } from './BrandName';

export type UserProfile = {
  id: string;
  email: string | null;
  first_name?: string | null;
  last_name?: string | null;
  role: 'admin' | 'client';
  subscription_status: 'active' | 'expired' | 'suspended' | 'pending_code';
  subscription_until: string | null;
  phone_number: string | null;
  created_at?: string | null;
};

type Props = {
  userId: string;
  userEmail?: string | null;
  userProfile?: UserProfile | null;
  nameDraft: { draft: ProfileDraft; state: ProfileDraftState };
  onBack: () => void;
  onSignOut?: () => void;
  isAdmin?: boolean;
  onOpenAdmin?: () => void;
  onRefreshProfile?: () => void;
};

type SettingsTab = 'cuenta' | 'whatsapp' | 'avisos' | 'privacidad' | 'ayuda';

function formatPhone(phone: string | null): string {
  if (!phone) return 'Sin vincular';
  if (phone.startsWith('549')) {
    return `+54 9 ${phone.slice(3, 5)} ${phone.slice(5, 9)}-${phone.slice(9)}`;
  }
  return `+${phone}`;
}

export function Settings({
  userId,
  userEmail,
  userProfile,
  nameDraft,
  onBack,
  onSignOut,
  isAdmin,
  onOpenAdmin,
  onRefreshProfile,
}: Props) {
  const [code, setCode] = useState<string>();
  const [waDirectUrl, setWaDirectUrl] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [remindersEnabled, setRemindersEnabled] = useState<boolean | null>(null);
  const [remindersSaving, setRemindersSaving] = useState(false);
  const [summaryEnabled, setSummaryEnabled] = useState<boolean | null>(null);
  const [summarySaving, setSummarySaving] = useState(false);
  const [status, setStatus] = useState('');
  const [botPhone, setBotPhone] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [paymentAlias, setPaymentAlias] = useState('');
  // Estilo iOS: primero la lista de secciones; al tocar una se entra y se ve solo esa.
  const [tab, setTab] = useState<SettingsTab | null>(null);

  // PWA Install hook
  const {
    canInstall,
    triggerInstall,
    showIosModal,
    setShowIosModal,
    showDesktopModal,
    setShowDesktopModal,
  } = usePwaInstall();

  // Canje de código de renovación desde Ajustes
  const [showRedeemForm, setShowRedeemForm] = useState(false);
  const [renewalCode, setRenewalCode] = useState('');
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [redeemFeedback, setRedeemFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const { draft, state: profileDraft } = nameDraft;
  useUpdateBlocker(showRedeemForm || isRedeeming || showIosModal || showDesktopModal);

  // Gesto táctil swipe back para volver sin desplazar el contenido
  useSwipeBack({
    onBack: () => (tab ? setTab(null) : onBack()),
    enabled: !showIosModal && !showDesktopModal,
    trackDrag: false,
  });

  async function handleSaveName(e: FormEvent) {
    e.preventDefault();
    if (await draft.save()) onRefreshProfile?.();
  }

  useEffect(() => {
    supabase.from('app_settings').select('*').eq('user_id', userId).single().then(({ data, error }) => {
      if (error) return;
      setEnabled(data.whatsapp_responses_enabled);
      // FE-25: sin migración 045 la columna no existe y el interruptor queda oculto.
      setRemindersEnabled(typeof data.client_reminders_enabled === 'boolean' ? data.client_reminders_enabled : null);
      // NOTIF-02: sin migración 051 la columna no existe y el interruptor queda oculto.
      setSummaryEnabled(typeof data.monthly_summary_enabled === 'boolean' ? data.monthly_summary_enabled : null);
    });

    supabase.from('system_config').select('key, value').in('key', ['whatsapp_bot_phone', 'support_phone', 'payment_alias']).then(({ data }) => {
      data?.forEach((row) => {
        if (row.key === 'whatsapp_bot_phone' && row.value) setBotPhone(row.value);
        if (row.key === 'support_phone' && row.value) setSupportPhone(row.value);
        if (row.key === 'payment_alias' && row.value) setPaymentAlias(row.value);
      });
    });
  }, [userId]);

  async function updateBotResponses(nextEnabled: boolean) {
    const { error } = await supabase
      .from('app_settings')
      .update({ whatsapp_responses_enabled: nextEnabled, updated_at: new Date().toISOString() })
      .eq('user_id', userId);
    if (error) {
      setStatus('No pudimos guardar los cambios.');
      return;
    }
    setEnabled(nextEnabled);
    setStatus(nextEnabled ? 'Bot activado.' : 'Bot pausado.');
    setTimeout(() => setStatus(''), 3000);
  }

  async function updateReminders(nextEnabled: boolean) {
    if (remindersSaving) return;
    setRemindersSaving(true);
    const { error } = await supabase
      .from('app_settings')
      .update({ client_reminders_enabled: nextEnabled, updated_at: new Date().toISOString() })
      .eq('user_id', userId);
    setRemindersSaving(false);
    if (error) {
      setStatus('No pudimos guardar los cambios.');
      return;
    }
    setRemindersEnabled(nextEnabled);
    setStatus(nextEnabled ? 'Recordatorios activados.' : 'Recordatorios desactivados.');
    setTimeout(() => setStatus(''), 3000);
  }

  async function updateMonthlySummary(nextEnabled: boolean) {
    if (summarySaving) return;
    setSummarySaving(true);
    const { error } = await supabase
      .from('app_settings')
      .update({ monthly_summary_enabled: nextEnabled, updated_at: new Date().toISOString() })
      .eq('user_id', userId);
    setSummarySaving(false);
    if (error) {
      setStatus('No pudimos guardar los cambios.');
      return;
    }
    setSummaryEnabled(nextEnabled);
    setStatus(nextEnabled ? 'Resumen del mes activado.' : 'Resumen del mes desactivado.');
    setTimeout(() => setStatus(''), 3000);
  }

  async function connectWhatsAppOneTouch() {
    setStatus('Generando enlace de vinculación…');
    let nextCode: string;
    try {
      ({ code: nextCode } = await requestWhatsAppLinkCode());
    } catch {
      setStatus('No se pudo generar el código.');
      return;
    }
    setCode(nextCode);

    const cleanPhone = botPhone.replace(/\D/g, '');
    const waUrl = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=VINCULAR%20${nextCode}`
      : `https://wa.me/?text=VINCULAR%20${nextCode}`;

    setWaDirectUrl(waUrl);
    setStatus(`Listo. Abrimos WhatsApp con tu mensaje. Tocá 'Enviar' en el chat (Código: VINCULAR ${nextCode}).`);

    // En móviles o PWAs, window.open tras una promesa async es bloqueado como popup por Safari/Chrome.
    // Modificar window.location.href abre directamente el Universal Link de WhatsApp de forma nativa.
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || window.matchMedia('(display-mode: standalone)').matches;
    if (isMobile) {
      window.location.href = waUrl;
    } else {
      const win = window.open(waUrl, '_blank');
        // SEC-26: la ventana de WhatsApp no puede manejar la pestaña de HormiGuita.
        try { if (win) win.opener = null; } catch { /* ya cargó otro origen: el navegador la aísla igual */ }
      if (!win) {
        window.location.href = waUrl;
      }
    }
  }

  async function handleRedeemRenewal(e: FormEvent) {
    e.preventDefault();
    const clean = renewalCode.trim().toUpperCase();
    if (!clean) return;

    setIsRedeeming(true);
    setRedeemFeedback(null);

    const { data: checkData, error: checkError } = await supabase.rpc('check_invitation_code', {
      p_code: clean,
    });

    if (checkError || !checkData?.valid) {
      setIsRedeeming(false);
      setRedeemFeedback({
        type: 'error',
        message: checkData?.error || 'Código no válido o ya utilizado.',
      });
      return;
    }

    const { data: redeemData, error: redeemError } = await supabase.rpc('redeem_invitation_code', {
      p_code: clean,
      p_user_id: userId,
    });

    setIsRedeeming(false);

    if (redeemError || redeemData?.success !== true) {
      setRedeemFeedback({
        type: 'error',
        message: 'Error al activar código: ' + (redeemError?.message || redeemData?.error || 'Intentá nuevamente.'),
      });
      return;
    }

    const durationText = redeemData.duration_days ? `${redeemData.duration_days} días` : 'vitalicio';
    setRedeemFeedback({
      type: 'success',
      message: `¡Código activado con éxito! Se sumó acceso ${durationText}.`,
    });
    setRenewalCode('');
    if (onRefreshProfile) onRefreshProfile();
  }

  // Cálculos de suscripción
  const subscriptionInfo = useMemo(() => {
    if (isAdmin || !userProfile?.subscription_until) {
      return {
        isLifetime: true,
        daysLeft: null,
        formattedUntil: null,
        isExpiringSoon: false,
      };
    }
    const until = new Date(userProfile.subscription_until);
    const now = new Date();
    const diffMs = until.getTime() - now.getTime();
    const daysLeft = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
    const formattedUntil = until.toLocaleDateString('es-AR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return {
      isLifetime: false,
      daysLeft,
      formattedUntil,
      isExpiringSoon: daysLeft <= 7,
    };
  }, [isAdmin, userProfile]);

  const targetRenewalPhone = (supportPhone || botPhone).replace(/\D/g, '');
  const renewalText = encodeURIComponent(
    `¡Hola! Quiero renovar mi suscripción a HormiGuita para la cuenta: ${userEmail || ''}`
  );
  const whatsappRenewalUrl = targetRenewalPhone
    ? `https://wa.me/${targetRenewalPhone}?text=${renewalText}`
    : `https://wa.me/?text=${renewalText}`;

  // Ayuda (14/12/2026): el contacto con soporte se movió del encabezado del Resumen a esta pestaña.
  const supportTarget = (supportPhone || botPhone).replace(/\D/g, '');
  const supportText = encodeURIComponent(
    userEmail
      ? `¡Hola! Necesito ayuda con mi cuenta de HormiGuita (${userEmail}).`
      : '¡Hola! Necesito ayuda con mi cuenta de HormiGuita.',
  );
  const supportWhatsAppUrl = supportTarget
    ? `https://wa.me/${supportTarget}?text=${supportText}`
    : `https://wa.me/?text=${supportText}`;

  const avisosAvailable =remindersEnabled !== null || summaryEnabled !== null;
  const settingsSections = ([
    ['cuenta', 'Cuenta', 'user'],
    ['whatsapp', 'WhatsApp', 'whatsapp'],
    ['avisos', 'Avisos', 'bell'],
    ['privacidad', 'Privacidad', 'shield'],
    ['ayuda', 'Ayuda', 'help'],
  ] as const).filter(([id]) => id !== 'avisos' || avisosAvailable);
  const currentTitle = settingsSections.find(([id]) => id === tab)?.[1];
  // Las secciones quedan montadas aunque no se vean: no se pierde lo que se estaba escribiendo.
  const panelProps = (id: SettingsTab) => ({
    className: 'settings-group',
    id: `settings-panel-${id}`,
    'aria-label': settingsSections.find(([sid]) => sid === id)?.[1],
    hidden: tab !== id,
  });

  return (
    <main className="settings-page">
      {tab ? (
        <button className="back-link button-link" type="button" onClick={() => setTab(null)}>‹ Ajustes</button>
      ) : (
        <button className="back-link button-link" type="button" onClick={onBack}>← Volver al resumen</button>
      )}
      <header>
        <h1>{currentTitle ?? 'Ajustes'}</h1>
      </header>

      {!tab && (
        <nav className="settings-menu" aria-label="Secciones de ajustes">
          {settingsSections.map(([id, label, icon]) => (
            <button key={id} type="button" className="settings-menu-row" onClick={() => { setTab(id); window.scrollTo(0, 0); }}>
              <span className="settings-menu-icon"><Icon name={icon} size={18} /></span>
              <span className="settings-menu-label">{label}</span>
              <svg className="settings-menu-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
            </button>
          ))}
        </nav>
      )}

      {/* ACCESO EXCLUSIVO ADMIN: en la lista principal, arriba de cerrar sesión */}
      {!tab && isAdmin && onOpenAdmin && (
        <nav className="settings-menu" aria-label="Administración">
          <button type="button" className="settings-menu-row" onClick={onOpenAdmin}>
            <span className="settings-menu-icon"><Icon name="key" size={18} /></span>
            <span className="settings-menu-label">Panel de Control</span>
            <svg className="settings-menu-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
          </button>
        </nav>
      )}

      {/* SESIÓN: en la lista principal, como en Ajustes de iOS */}
      {!tab && onSignOut && (
        <div className="settings-signout">
          <button type="button" className="settings-menu-row settings-signout-button" onClick={onSignOut}>
            Cerrar sesión
          </button>
          <small>Sesión iniciada con {userEmail || userProfile?.email || 'tu correo'}</small>
        </div>
      )}

      {/* PESTAÑA: CUENTA */}
      <section {...panelProps('cuenta')}>

        {/* MI SUSCRIPCIÓN */}
        <article className="settings-panel">
          <div className="settings-card-header">
            <h3>Mi Suscripción</h3>
            <div>
              {subscriptionInfo.isLifetime ? (
                <span className="status-pill green">Plan sin vencimiento</span>
              ) : subscriptionInfo.isExpiringSoon ? (
                <span className="status-pill orange">Vence pronto</span>
              ) : (
                <span className="status-pill green">Plan activo</span>
              )}
            </div>
          </div>

          {subscriptionInfo.isLifetime ? (
            <p className="settings-card-subtitle">
              Tu cuenta cuenta con acceso ilimitado y permanente a todas las funciones de <BrandName />.
            </p>
          ) : (
            <div className="settings-subscription-details">
              <div className="settings-subscription-row">
                <span>Fecha de vencimiento:</span>
                <strong>{subscriptionInfo.formattedUntil}</strong>
              </div>
              <div className="settings-subscription-row">
                <span>Días restantes:</span>
                <strong className={subscriptionInfo.isExpiringSoon ? 'expiring' : 'active'}>
                  {subscriptionInfo.daysLeft} {subscriptionInfo.daysLeft === 1 ? 'día' : 'días'} de servicio
                </strong>
              </div>
            </div>
          )}

          <div className="settings-subscription-actions">
            {!subscriptionInfo.isLifetime && (
              <a
                href={whatsappRenewalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="whatsapp-request-btn"
              >
                <span><Icon name="message" /></span> Renovar por WhatsApp
              </a>
            )}
            <button
              type="button"
              className="button-link renewal-code-link"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setShowRedeemForm(!showRedeemForm)}
            >
              {showRedeemForm ? 'Cerrar formulario de código' : '¿Tenés un código de renovación?'}
            </button>
          </div>

          {paymentAlias && !subscriptionInfo.isLifetime && (
            <div className="settings-alias-badge">
              <Icon name="card" size={16} /> Alias para transferencias: <strong>{paymentAlias}</strong>
            </div>
          )}

          {showRedeemForm && (
            <form onSubmit={handleRedeemRenewal} className="settings-redeem-form">
              <label className="settings-redeem-label">
                Ingresá tu código de renovación
                <input
                  type="text"
                  required
                  className="invite-code-input"
                  placeholder="Pegá el código que te enviamos"
                  value={renewalCode}
                  onChange={(e) => setRenewalCode(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                />
              </label>
              <button
                type="submit"
                className="primary-button settings-redeem-submit"
                disabled={isRedeeming}
              >
                {isRedeeming ? 'Validando…' : 'Canjear y extender suscripción'}
              </button>
              {redeemFeedback && (
                <p
                  className={`form-message ${redeemFeedback.type === 'error' ? 'form-message-error' : 'form-message-success'}`}
                >
                  <Icon name={redeemFeedback.type === 'success' ? 'check' : 'alert'} />
                  {redeemFeedback.message}
                </p>
              )}
            </form>
          )}
        </article>

        {/* MIS DATOS PERSONALES */}
        <article className="settings-panel">
          <h3>Mis Datos Personales</h3>
          <p className="settings-card-subtitle">
            Tu nombre se usará en el saludo de bienvenida y para identificar tu cuenta en <BrandName />.
          </p>

          <form onSubmit={handleSaveName} className="settings-profile-form">
            <div className="settings-name-grid">
              <label className="settings-label">
                <span>Nombre</span>
                <input
                  type="text"
                  className="settings-input"
                  value={profileDraft.value.first_name}
                  disabled={profileDraft.saving}
                  onChange={(e) => draft.edit('first_name', e.target.value)}
                  placeholder="Ej. María"
                  autoComplete="given-name"
                />
              </label>
              <label className="settings-label">
                <span>Apellido</span>
                <input
                  type="text"
                  className="settings-input"
                  value={profileDraft.value.last_name}
                  disabled={profileDraft.saving}
                  onChange={(e) => draft.edit('last_name', e.target.value)}
                  placeholder="Ej. González"
                  autoComplete="family-name"
                />
              </label>
            </div>

            {profileDraft.conflict && <p role="status" className="settings-draft-notice">Los datos de tu cuenta cambiaron. Conservamos lo que estabas escribiendo. Podés guardarlo o usar los datos actualizados.</p>}
            {profileDraft.error && <p role="alert" className="form-message form-message-error">{profileDraft.error}</p>}
            <div className="settings-profile-actions">
              <button
                className="settings-save-button"
                type="submit"
                disabled={profileDraft.saving || !profileDraft.dirty}
              >
                {profileDraft.saving ? 'Guardando…' : 'Guardar mis datos'}
              </button>
              {(profileDraft.dirty || profileDraft.conflict) && <button type="button" className="button-link" disabled={profileDraft.saving} onClick={() => draft.discard()}>{profileDraft.conflict ? 'Usar datos actualizados' : 'Descartar cambios'}</button>}
              {profileDraft.message && (
                <span className="settings-save-feedback">
                  {profileDraft.message}
                </span>
              )}
            </div>
          </form>
        </article>

        {canInstall && (
          <article className="settings-panel settings-compact-row">
            <div className="settings-compact-copy">
              <h3>Instalar <BrandName /> en tu celular</h3>
              <p>
                Instalá <BrandName /> en tu pantalla de inicio para entrar más rápido y en pantalla completa.
              </p>
            </div>
            <button
              type="button"
              className="button-secondary"
              onClick={triggerInstall}
            >
              <Icon name="smartphone" /> Instalar en este dispositivo
            </button>
          </article>
        )}
      </section>

      {/* PESTAÑA: WHATSAPP */}
      <section {...panelProps('whatsapp')}>

        <article className="settings-panel">
          <h3>Conexión con WhatsApp</h3>
          <p className="settings-card-subtitle">
            Tu WhatsApp te permite enviar audios, fotos y textos para registrar gastos en cualquier momento.
          </p>

          <div className="settings-wa-box">
            <div>
              <span className="settings-wa-label">NÚMERO VINCULADO</span>
              <strong className="settings-wa-phone">
                {userProfile?.phone_number ? formatPhone(userProfile.phone_number) : 'Sin vincular todavía'}
              </strong>
            </div>
            <button
              type="button"
              className="button-secondary"
              onClick={() => void connectWhatsAppOneTouch()}
            >
              <Icon name={userProfile?.phone_number ? 'refresh' : 'message'} /> {userProfile?.phone_number ? 'Cambiar número' : 'Conectar en 1 toque'}
            </button>
          </div>

          {code && (
            <div className="settings-wa-code-wrap">
              <div className="link-code">
                VINCULAR {code}
              </div>
              {waDirectUrl && (
                <a
                  href={waDirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="button-secondary"
                >
                  <Icon name="message" /> Abrir chat en WhatsApp
                </a>
              )}
            </div>
          )}

          {isAdmin && (
            <div className="settings-bot-switch-row">
              <div className="settings-bot-switch-copy">
                <strong>Respuestas del bot (Modo prueba)</strong>
                <small>Pausar respuestas automáticas del bot temporalmente para tu cuenta.</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label="Respuestas del bot (Modo prueba)"
                className={`settings-switch ${enabled ? 'is-on' : ''}`}
                onClick={() => void updateBotResponses(!enabled)}
              >
                <span className="settings-switch-track">
                  <span className="settings-switch-thumb" />
                </span>
              </button>
            </div>
          )}
        </article>
      </section>

      {/* GRUPO: AVISOS (FE-25, NOTIF-02) — oculto si ninguna preferencia está disponible */}
      {(remindersEnabled !== null || summaryEnabled !== null) && (
        <section {...panelProps('avisos')}>
          <article className="settings-panel">
            <PushNotificationsRow />
            {remindersEnabled !== null && (
              <div className="settings-bot-switch-row">
                <div className="settings-bot-switch-copy">
                  <strong>Recordatorios para registrar movimientos</strong>
                  <small>Si activaste las notificaciones, te recordamos al mediodía y a la noche cuando ese día no registraste movimientos. En el resumen te avisamos si pasan 3 días sin registrar. Los avisos de vencimiento de tu membresía se envían siempre.</small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={remindersEnabled}
                  aria-label="Recordatorios para registrar movimientos"
                  className={`settings-switch ${remindersEnabled ? 'is-on' : ''}`}
                  disabled={remindersSaving}
                  onClick={() => void updateReminders(!remindersEnabled)}
                >
                  <span className="settings-switch-track">
                    <span className="settings-switch-thumb" />
                  </span>
                </button>
              </div>
            )}
            {summaryEnabled !== null && (
              <div className="settings-bot-switch-row">
                <div className="settings-bot-switch-copy">
                  <strong>Resumen del mes</strong>
                  <small>El día 1 te avisamos que tu resumen del mes anterior está listo y lo ves arriba del Resumen durante la primera semana.</small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={summaryEnabled}
                  aria-label="Resumen del mes"
                  className={`settings-switch ${summaryEnabled ? 'is-on' : ''}`}
                  disabled={summarySaving}
                  onClick={() => void updateMonthlySummary(!summaryEnabled)}
                >
                  <span className="settings-switch-track">
                    <span className="settings-switch-thumb" />
                  </span>
                </button>
              </div>
            )}
          </article>
        </section>
      )}

      {/* PESTAÑA: PRIVACIDAD (3.2): exportar movimientos y borrar la cuenta */}
      <section {...panelProps('privacidad')}>
        <AccountDataCard email={userEmail || userProfile?.email || ''} isAdmin={isAdmin} />
        <article className="settings-panel settings-compact-row">
          <div className="settings-compact-copy">
            <h3>Política de privacidad</h3>
            <p>Qué datos usamos, con quién los compartimos y cómo ejercer tus derechos.</p>
          </div>
          <a href={`${import.meta.env.BASE_URL}privacidad.html`} target="_blank" rel="noopener noreferrer" className="button-secondary">
            Leer la política
          </a>
        </article>
      </section>

      {/* PESTAÑA: AYUDA (14/12/2026): soporte por WhatsApp y preguntas frecuentes */}
      <section {...panelProps('ayuda')}>
        <article className="settings-panel settings-compact-row">
          <div className="settings-compact-copy">
            <h3>Hablar con soporte</h3>
            <p>¿Algo no funciona o tenés una duda con tu cuenta? Escribinos por WhatsApp y te respondemos.</p>
          </div>
          <a
            href={supportWhatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="button-secondary"
          >
            <Icon name="whatsapp" /> Escribir a soporte
          </a>
        </article>

        <article className="settings-panel settings-faq">
          <h3>Preguntas frecuentes</h3>
          <details>
            <summary>¿Cómo cargo un gasto por WhatsApp?</summary>
            <p>Mandale a Hormi el concepto y el monto, por ejemplo “Café 2500” o “Cobré 300000 de sueldo”, y lo guarda al toque. También podés mandar un audio o la foto de un ticket: te arma una lista para confirmar.</p>
          </details>
          <details>
            <summary>¿Qué hago con la lista que me arma el bot?</summary>
            <p>Si mandás varios movimientos, un audio o una foto, Hormi te muestra una lista. Respondé <strong>CONFIRMAR</strong> para guardarla, <strong>CANCELAR</strong> para descartarla, o corregí con mensajes como “el 2 fue de 250” o “quitá el 2”.</p>
          </details>
          <details>
            <summary>¿Cómo veo cuánto llevo gastado?</summary>
            <p>En el Resumen de la app ves gastos, ingresos y balance del mes. Por WhatsApp podés preguntarle a Hormi “¿cuánto me queda?” o “balance”.</p>
          </details>
          <details>
            <summary>¿Cómo fijo un presupuesto mensual?</summary>
            <p>En el Resumen, en la tarjeta “Presupuesto mensual”, cargá cuánto querés gastar en pesos ese mes. La barra te muestra cuánto usaste y cuánto te queda.</p>
          </details>
          <details>
            <summary>Me equivoqué en un movimiento, ¿cómo lo arreglo?</summary>
            <p>Si Hormi lo guardó al toque, respondé <strong>DESHACER</strong> por WhatsApp: anula el último, durante 24 horas. Para cualquier otro, entrá a Movimientos, tocá el movimiento y editalo o borralo.</p>
          </details>
          <details>
            <summary>¿Cómo activo las notificaciones?</summary>
            <p>En Ajustes → Avisos activá las notificaciones de este celular. En iPhone, primero instalá la app en la pantalla de inicio.</p>
          </details>
        </article>
      </section>

      <InstallAppModal
        isOpen={showIosModal || showDesktopModal}
        onClose={() => {
          setShowIosModal(false);
          setShowDesktopModal(false);
        }}
        isIos={showIosModal}
      />

      {status && <p className="settings-status" role="status">{status}</p>}
    </main>
  );
}
