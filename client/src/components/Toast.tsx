// Retours à l'échelle de l'app : toasts éphémères et boîte de confirmation basée sur une promesse.
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Sheet } from './ui.tsx';

interface ToastItem {
  id: number;
  message: string;
  kind: 'info' | 'error';
  action?: { label: string; run: () => void };
}

interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}

interface FeedbackValue {
  toast(message: string, options?: { kind?: 'info' | 'error'; action?: ToastItem['action'] }): void;
  confirm(options: ConfirmOptions): Promise<boolean>;
}

const FeedbackContext = createContext<FeedbackValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [dialog, setDialog] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const nextId = useRef(1);

  const toast = useCallback<FeedbackValue['toast']>((message, options) => {
    const id = nextId.current++;
    setToasts((list) => [...list.slice(-2), { id, message, kind: options?.kind ?? 'info', action: options?.action }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), options?.action ? 6000 : 3500);
  }, []);

  const confirm = useCallback<FeedbackValue['confirm']>(
    (options) => new Promise<boolean>((resolve) => setDialog({ ...options, resolve })),
    [],
  );

  const close = (ok: boolean) => {
    dialog?.resolve(ok);
    setDialog(null);
  };

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      {/* aria-live annonce les toasts sans voler le focus */}
      <div className="toast-region" aria-live="polite" role="status">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind === 'error' ? 'error' : ''}`}>
            <span>{t.message}</span>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action!.run();
                  setToasts((list) => list.filter((x) => x.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
      <Sheet
        open={dialog !== null}
        onClose={() => close(false)}
        title={dialog?.title ?? ''}
        footer={
          <>
            <button type="button" className="btn subtle" onClick={() => close(false)}>
              Annuler
            </button>
            <button type="button" className={`btn ${dialog?.danger ? 'danger' : 'primary'}`} onClick={() => close(true)}>
              {dialog?.confirmLabel ?? 'Confirmer'}
            </button>
          </>
        }
      >
        {dialog?.message && <p className="secondary">{dialog.message}</p>}
      </Sheet>
    </FeedbackContext.Provider>
  );
}

function useFeedback(): FeedbackValue {
  const value = useContext(FeedbackContext);
  if (!value) throw new Error('ToastProvider manquant.');
  return value;
}

export const useToast = () => useFeedback().toast;
export const useConfirm = () => useFeedback().confirm;
