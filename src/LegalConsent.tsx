import { useState } from 'react';
import { ModalDialog } from './ModalDialog';

type LegalDoc = 'terms' | 'privacy';

const TITLES: Record<LegalDoc, string> = {
  terms: 'Términos y condiciones',
  privacy: 'Política de privacidad',
};

export const CONSENT_REQUIRED_MESSAGE =
  'Para crear tu cuenta, aceptá los Términos y condiciones y la Política de privacidad.';

// Los textos definitivos todavía no existen (revisión legal pendiente, 16.2 del contexto): los enlaces
// abren un aviso. Al publicarlos hay que mostrarlos acá y registrar versión y fecha de la aceptación;
// hoy la casilla solo habilita el alta y no se guarda.
export function LegalConsent({ accepted, onChange, disabled }: {
  accepted: boolean;
  onChange: (accepted: boolean) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState<LegalDoc | null>(null);
  const link = (doc: LegalDoc) => (
    <button type="button" className="button-link legal-consent-link" aria-haspopup="dialog" onClick={() => setOpen(doc)}>
      {TITLES[doc]}
    </button>
  );

  return (
    <>
      <div className="legal-consent">
        <input
          id="legal-consent"
          name="legal-consent"
          type="checkbox"
          required
          checked={accepted}
          disabled={disabled}
          aria-label={`Acepto los ${TITLES.terms} y la ${TITLES.privacy}`}
          onChange={(event) => onChange(event.target.checked)}
        />
        <p>
          <label htmlFor="legal-consent">Acepto los</label> {link('terms')} <label htmlFor="legal-consent">y la</label> {link('privacy')}.
        </p>
      </div>
      {open && (
        <ModalDialog
          open
          onClose={() => setOpen(null)}
          titleId="legal-doc-title"
          descriptionId="legal-doc-text"
          backdropClassName="modal-backdrop"
          className="movement-form legal-dialog"
        >
          <h2 id="legal-doc-title">{TITLES[open]}</h2>
          <p id="legal-doc-text">Estamos terminando este texto. Cuando esté listo, lo vas a poder leer acá.</p>
          <button type="button" className="modal-btn-cancel" onClick={() => setOpen(null)}>Cerrar</button>
        </ModalDialog>
      )}
    </>
  );
}
