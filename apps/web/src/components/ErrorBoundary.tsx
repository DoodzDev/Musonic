/**
 * @file ErrorBoundary.tsx
 * @description Keeps a display error where it happens: a card that fails is left out, a page that
 *   fails shows a message while the menu and the music go on. Around the whole app, last resort.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import { Component, type ReactNode } from 'react';
import { tr } from '../i18n/index.ts';
import { AlertIcon } from './icons/AlertIcon.tsx';

interface Props {
  children: ReactNode;
  /** Shown instead of the message ("null": nothing, for a card or a panel). */
  fallback?: ReactNode;
  /** When it changes, the content is tried again (the page's address). */
  resetOn?: unknown;
}

interface State {
  failed: boolean;
  resetOn: unknown;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, resetOn: this.props.resetOn };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetOn === state.resetOn ? null : { failed: false, resetOn: props.resetOn };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <div className="crash" role="alert">
        <AlertIcon size={28} triangle />
        <p>{tr.crash.message}</p>
        <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
          {tr.crash.reload}
        </button>
      </div>
    );
  }
}
