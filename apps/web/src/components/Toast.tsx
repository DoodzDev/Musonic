/**
 * @file Toast.tsx
 * @description Host of the short confirmations sent with `toast()` (lib/toast.ts),
 *   shown above the player bar.
 * @author DoodzProg
 * @version 0.2.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useState } from 'react';
import { TOAST_EVENT, type ToastDetail } from '../lib/toast.ts';

const SHOW_MS = 2400;
/** A toast with an action ("Undo") stays longer, as in the app. */
const ACTION_MS = 5000;

export function ToastHost() {
  const [message, setMessage] = useState<(ToastDetail & { id: number }) | null>(null);

  useEffect(() => {
    function onToast(event: Event) {
      setMessage({ ...(event as CustomEvent<ToastDetail>).detail, id: Date.now() });
    }
    window.addEventListener(TOAST_EVENT, onToast);
    return () => window.removeEventListener(TOAST_EVENT, onToast);
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), message.action ? ACTION_MS : SHOW_MS);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <div className="toast-host" aria-live="polite">
      {message && (
        <div key={message.id} className={'toast' + (message.action ? ' has-action' : '')}>
          {message.text}
          {message.action && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                message.action?.run();
                setMessage(null);
              }}>
              {message.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
