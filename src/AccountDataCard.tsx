// 3.2 (LEG-01): "Tus datos" en Ajustes: descargar los movimientos y borrar la cuenta.
import { FormEvent, useState } from 'react';
import { supabase } from './supabase';
import { deleteAccount, downloadMovements, type DeleteResult } from './accountData';
import { markAccountDeleted } from './accountDeletedNotice';
import { unsubscribeBrowserPush } from './pushNotifications';
import { useUpdateBlocker } from './PwaUpdates';
import { ModalDialog } from './ModalDialog';
import { BrandName } from './BrandName';

type Props = {
  userId: string;
  email: string;
  isAdmin?: boolean;
  download?: (userId: string) => Promise<void>;
  remove?: (email: string, password: string) => Promise<DeleteResult>;
};

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
const realDownload = (userId: string) => downloadMovements(supabase, userId, today());
const realRemove = (email: string, password: string) =>
  deleteAccount({ client: supabase, email, password, unsubscribe: () => unsubscribeBrowserPush() });

const ERRORS: Record<Exclude<DeleteResult, 'deleted'>, string> = {
  wrong_password: 'La contraseña no es correcta.',
  auth_failed: 'No pude verificar tu contraseña. Revisá tu conexión y probá de nuevo.',
  reauth: 'Por seguridad, volvé a escribir tu contraseña y probá de nuevo.',
  denied: 'Esta cuenta no se puede borrar desde la app.',
  failed: 'No pude confirmar el borrado. Probá de nuevo en un rato.',
};

export function AccountDataCard({ userId, email, isAdmin, download = realDownload, remove = realRemove }: Props) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useUpdateBlocker(deleting);

  async function handleDownload() {
    setDownloading(true);
    setDownloadError(false);
    try { await download(userId); } catch { setDownloadError(true); } finally { setDownloading(false); }
  }

  function close() {
    if (deleting) return;
    setConfirming(false);
    setPassword('');
    setError(null);
  }

  async function handleDelete(event: FormEvent) {
    event.preventDefault();
    if (!password || deleting) return;
    setDeleting(true);
    setError(null);
    let result: DeleteResult;
    try { result = await remove(email, password); } catch { result = 'failed'; }
    if (result === 'deleted') {
      // La sesión ya se cerró: la app vuelve al ingreso, que muestra el aviso. Sin #settings en la
      // dirección, el próximo ingreso en este navegador no abre Ajustes de entrada.
      markAccountDeleted();
      try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* sin historial */ }
      return;
    }
    setDeleting(false);
    setError(ERRORS[result]);
  }

  return (
    <article className="settings-panel">
      <h3>Tus datos</h3>
      <p>Descargá una copia de tus movimientos o borrá tu cuenta.</p>
      <div className="account-data-actions">
        <button type="button" className="button-secondary" onClick={() => void handleDownload()} disabled={downloading}>
          {downloading ? 'Preparando…' : 'Descargar mis movimientos'}
        </button>
        {isAdmin
          ? <p className="settings-muted">La cuenta de administrador no se borra desde la app.</p>
          : <button type="button" className="danger-button" onClick={() => setConfirming(true)}>Borrar mi cuenta</button>}
      </div>
      {downloadError && <p className="form-message form-message-error" role="alert">No pude preparar el archivo. Probá de nuevo.</p>}

      {confirming && (
        <ModalDialog
          open={confirming}
          busy={deleting}
          onClose={close}
          titleId="delete-account-title"
          descriptionId="delete-account-desc"
          backdropClassName="modal-backdrop"
          className="movement-form account-delete-dialog"
          as="form"
          onSubmit={(e) => void handleDelete(e)}
          initialFocusSelector='input[type="password"]'
        >
            <h2 id="delete-account-title">¿Borrar tu cuenta de <BrandName />?</h2>
            <ul id="delete-account-desc">
              <li>Se borran tus movimientos, categorías, presupuestos, el vínculo con WhatsApp y tus avisos.</li>
              <li>Tus pagos quedan registrados sin tus datos personales.</li>
              <li>Perdés los días de suscripción que te queden.</li>
              <li><strong>No se puede deshacer.</strong> Si querés una copia, descargá tus movimientos antes.</li>
            </ul>
            <label>
              Tu contraseña
              <input type="password" autoComplete="current-password" value={password}
                onChange={(e) => { setPassword(e.target.value); setError(null); }} disabled={deleting} required />
            </label>
            {error && <p className="form-message form-message-error" role="alert">{error}</p>}
            <div className="account-delete-actions">
              <button type="button" className="modal-btn-cancel" onClick={close} disabled={deleting}>Cancelar</button>
              <button type="submit" className="danger-button" disabled={!password || deleting}>
                {deleting ? 'Borrando…' : 'Borrar definitivamente'}
              </button>
            </div>
        </ModalDialog>
      )}
    </article>
  );
}
