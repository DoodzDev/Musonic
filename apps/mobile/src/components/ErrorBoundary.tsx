/**
 * @file ErrorBoundary.tsx
 * @description Keeps a display error where it happens (#38): a card or a shelf that fails is left
 *   out, a screen that fails shows a message with "Try again" and "Back", and the music and the
 *   rest of the app go on. Without one, React removes the whole app and Android closes it.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import React from 'react';
import {StyleSheet, View} from 'react-native';
import type {NavigationProp, ParamListBase} from '@react-navigation/native';
import {useT} from '../i18n';
import {colors, spacing} from '../theme';
import Button from './ui/Button';
import EmptyState from './ui/EmptyState';

type Props = {
  children: React.ReactNode;
  /** What to show instead; nothing by default. */
  fallback?: (retry: () => void) => React.ReactNode;
  /** When it changes, the content is tried again (the song of the player). */
  resetOn?: unknown;
};

type State = {failed: boolean; resetOn: unknown};

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = {failed: false, resetOn: this.props.resetOn};

  static getDerivedStateFromError(): Partial<State> {
    return {failed: true};
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetOn === state.resetOn ? null : {failed: false, resetOn: props.resetOn};
  }

  retry = () => this.setState({failed: false});

  render() {
    if (!this.state.failed) return this.props.children;
    return this.props.fallback?.(this.retry) ?? null;
  }
}

/** Calls `render` inside the boundary, so reading a bad item is caught too, not only showing it. */
function Rendered({render}: {render: () => React.ReactNode}) {
  return <>{render()}</>;
}

/** A card or a section: left out when it fails. */
export function Guarded({render}: {render: () => React.ReactNode}) {
  return (
    <ErrorBoundary>
      <Rendered render={render} />
    </ErrorBoundary>
  );
}

function ScreenError({onRetry, onBack}: {onRetry: () => void; onBack?: () => void}) {
  const t = useT();
  return (
    <View style={styles.screen}>
      <EmptyState
        title={t.common.displayError}
        message={t.common.displayErrorMessage}
        action={{label: t.common.retry, onPress: onRetry}}
      />
      {onBack ? <Button variant="plain" label={t.common.back} onPress={onBack} style={styles.back} /> : null}
    </View>
  );
}

const appError = (retry: () => void) => <ScreenError onRetry={retry} />;

/** Whole app, last resort. */
export function AppBoundary({children}: {children: React.ReactNode}) {
  return <ErrorBoundary fallback={appError}>{children}</ErrorBoundary>;
}

/** `screenLayout` of the navigators: every screen fails alone. */
export function screenLayout({children, navigation}: {
  children: React.ReactElement;
  navigation: Pick<NavigationProp<ParamListBase>, 'canGoBack' | 'goBack'>;
}) {
  return (
    <ErrorBoundary
      fallback={retry => (
        <ScreenError onRetry={retry} onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined} />
      )}>
      {children}
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, justifyContent: 'center', backgroundColor: colors.background},
  back: {alignSelf: 'center', marginTop: -spacing.l},
});
