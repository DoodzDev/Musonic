/**
 * @file toast.ts
 * @description Shows a short confirmation ("Added to queue") from anywhere;
 *   `ToastHost` displays the latest one above the player bar. It may carry one
 *   action ("Undo"), as the app's toasts.
 * @author DoodzProg
 * @version 0.2.0
 * @license CC-BY-NC-4.0
 */

export const TOAST_EVENT = 'musonic:toast';

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastDetail {
  text: string;
  action?: ToastAction;
}

export function toast(message: string, action?: ToastAction): void {
  window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail: { text: message, action } }));
}
