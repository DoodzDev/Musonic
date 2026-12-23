/**
 * @file Backdrop.tsx
 * @description The dimmed background of a dialog; a click on it closes the dialog. Drawn on the
 *   body: inside a page, the phone's bottom bar and the player would cover the dialog.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function Backdrop({ onClose, className = '', children }: { onClose: () => void; className?: string; children: ReactNode }) {
  return createPortal(
    <div className={`dialog-backdrop ${className}`} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      {children}
    </div>,
    document.body,
  );
}
