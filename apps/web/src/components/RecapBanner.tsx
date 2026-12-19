/**
 * @file RecapBanner.tsx
 * @description On Home, a recap ready and not yet opened in this browser (ADR-038), as in
 *   the app: a click opens it, the cross hides it.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { useEffect } from 'react';
import { Link } from 'react-router';
import { Icon } from '@musonic/icons';
import { recapText, recapTitle, unseenRecap } from '@musonic/core';
import { useApp } from '../context/AppContext.tsx';
import { lang } from '../i18n/index.ts';
import { markRecapSeen, refreshRecaps, useAccountRecaps } from '../lib/recaps.ts';
import { CloseIcon } from './icons/CloseIcon.tsx';

const text = recapText(lang);

export function RecapBanner() {
  const { client } = useApp();
  const { account, recaps, seen } = useAccountRecaps();
  useEffect(() => {
    void refreshRecaps(client, account);
  }, [client, account]);

  const entry = unseenRecap(recaps, seen);
  if (!entry) return null;
  return (
    <div className="recap-banner">
      <Link to={`/recap/${entry.period}`} className="recap-banner-link">
        <span className="item-text">
          <span className="item-title">{recapTitle(entry, lang)}</span>
          <span className="recap-banner-ready">{text.ready}</span>
        </span>
        <Icon name="chevron-right" size={16} />
      </Link>
      <button type="button" className="icon-btn recap-banner-close" onClick={() => markRecapSeen(account, entry)} aria-label={text.dismiss} title={text.dismiss}>
        <CloseIcon size={14} />
      </button>
    </div>
  );
}
