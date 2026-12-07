import { useState } from 'react';
import { Icon } from './Icons';
import {
  dismissNotice,
  formatNoticeDate,
  isNoticeDismissed,
  subscriptionNotice,
} from './clientNoticeRules';

type Profile = { role: string; subscription_status: string; subscription_until: string | null };

type Props = {
  userId: string;
  profile: Profile | null | undefined;
  /** Número del bot: el aviso de vencimiento abre WhatsApp con RENOVAR (flujo BE-19). */
  botPhone: string;
  botLinked: boolean;
  onOpenSettings: () => void;
  /** Inyectable para pruebas. */
  now?: () => number;
};

// En el Resumen solo queda el aviso de vencimiento de la membresía. El de días sin registrar
// movimientos se quitó a pedido del propietario; los recordatorios por notificación push siguen.
export function ClientNotices({ userId, profile, botPhone, botLinked, onOpenSettings, now = Date.now }: Props) {
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});

  const at = now();
  const notices = [subscriptionNotice(profile, at)]
    .filter((notice) => notice !== null)
    .filter((notice) => !dismissed[notice.id] && !isNoticeDismissed(userId, notice.id, at));

  if (notices.length === 0) return null;

  function hide(id: string) {
    dismissNotice(userId, id, now());
    setDismissed((current) => ({ ...current, [id]: true }));
  }

  const cleanBotPhone = botPhone.replace(/\D/g, '');
  const renewUrl = botLinked && cleanBotPhone ? `https://wa.me/${cleanBotPhone}?text=RENOVAR` : null;

  return (
    <div className="client-notices">
      {notices.map((notice) => {
        const when = notice.daysLeft <= 1 ? 'Tu membresía vence en menos de 24 horas' : `Tu membresía vence en ${notice.daysLeft} días`;
        return (
          <section
            key={notice.id}
            className={`client-notice client-notice-${notice.level}`}
            role={notice.level === 'urgent' ? 'alert' : 'status'}
            aria-label="Aviso de vencimiento"
          >
            <span className="client-notice-icon" aria-hidden="true"><Icon name="card" size={18} /></span>
            <div className="client-notice-copy">
              <strong>{when}</strong>
              <small>Vence el {formatNoticeDate(notice.until)}. Renová para no perder el acceso.</small>
            </div>
            <div className="client-notice-actions">
              {renewUrl ? (
                <a className="button-secondary" href={renewUrl} target="_blank" rel="noopener noreferrer">Renovar por WhatsApp</a>
              ) : (
                <button type="button" className="button-secondary" onClick={onOpenSettings}>Ver cómo renovar</button>
              )}
              <button type="button" className="text-button" onClick={() => hide(notice.id)}>Ocultar por hoy</button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
