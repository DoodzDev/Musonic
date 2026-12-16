/**
 * @file UpdateBubble.tsx
 * @description The update bubble, like a macOS notification (and like the app's): a card that
 *   slides in at the top right with a spring (from the top on a phone), the Musonic logo, the new
 *   version, "Later" and "Reload". Shown when a newer Musonic Web was put online while the tab is
 *   open (lib/appUpdate).
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useState } from 'react';
import { tr } from '../i18n/index.ts';
import { dismissWebUpdate, useWebUpdate, watchWebUpdates, type WebUpdate } from '../lib/appUpdate.ts';
import { LogoIcon } from './icons/LogoIcon.tsx';

/** The leaving animation's length (index.css, `.update-bubble.is-leaving`). */
const LEAVE_MS = 260;

export function UpdateBubble() {
  const update = useWebUpdate();
  // The card keeps its last content while it slides away.
  const [shown, setShown] = useState<WebUpdate>(update);
  if (update.phase !== 'hidden' && update !== shown) setShown(update);
  const leaving = update.phase === 'hidden' && shown.phase !== 'hidden';

  useEffect(() => watchWebUpdates(), []);

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setShown({ phase: 'hidden' }), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  if (shown.phase === 'hidden') return null;
  return (
    <div className={'update-bubble' + (leaving ? ' is-leaving' : '')} role="status" aria-live="polite">
      <div className="update-bubble-row">
        <span className="update-bubble-logo" aria-hidden="true">
          <LogoIcon size={40} />
        </span>
        <div className="update-bubble-texts">
          <span className="update-bubble-app">MUSONIC</span>
          <strong className="update-bubble-title">{tr.update.title(shown.version)}</strong>
          <span className="update-bubble-body">{tr.update.body}</span>
        </div>
      </div>
      <div className="update-bubble-actions">
        <button type="button" className="update-bubble-btn" onClick={dismissWebUpdate}>
          {tr.update.later}
        </button>
        <button type="button" className="update-bubble-btn is-primary" onClick={() => window.location.reload()}>
          {tr.update.reload}
        </button>
      </div>
    </div>
  );
}
