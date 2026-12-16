/**
 * @file UpdateBubble.tsx
 * @description The update bubble, like a macOS notification: a card that drops in from the top
 *   with a spring, the Musonic logo, what is new, and the actions ("Later" / "Update"). It then
 *   shows the download, Android's install and its outcome. Swiped up, it goes away. Driven by
 *   the update store (services/updateChecker).
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Animated, Linking, PanResponder, Pressable, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import LogoIcon from './icons/LogoIcon';
import {useT} from '../i18n';
import {en} from '../i18n/en';
import {colors} from '../theme';
import {
  allowInstalls,
  dismissUpdate,
  LOCAL_VERSION,
  startUpdate,
  useUpdateStore,
  type UpdateState,
} from '../services/updateChecker';

/** Off-screen above the status bar. */
const HIDDEN_Y = -220;
/** "Up to date", "installed" and "could not check" go away by themselves. */
const SHORT_NOTICE_MS = 3500;
/** "Installed" shows at launch, while the app is still starting: a little longer. */
const UPDATED_NOTICE_MS = 5000;

const mb = (bytes: number) => (bytes / 1e6).toFixed(1).replace('.', ',');

/** The first changes of the release notes, as plain text (no Markdown), or null. */
function highlights(notes: string): string | null {
  const items = notes
    .split('\n')
    .filter(l => /^\s*[-*]\s+/.test(l))
    .map(l =>
      l
        .replace(/^\s*[-*]\s+/, '')
        .replace(/\*\*|__|`/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/([.!?])\s.*$/, '$1')
        .trim(),
    )
    .filter(Boolean);
  return items.length ? items.slice(0, 2).join(' · ') : null;
}

export default function UpdateBubble() {
  const dict = useT();
  const t = dict.settings.updates;
  const english = dict === en;
  const state = useUpdateStore();
  const insets = useSafeAreaInsets();
  // The card keeps showing the last state while it slides away.
  const [shown, setShown] = useState<UpdateState>(state);
  const y = useRef(new Animated.Value(HIDDEN_Y)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const progress = useRef(new Animated.Value(0)).current;
  const visible = state.phase !== 'hidden';

  useEffect(() => {
    if (visible) setShown(state);
    else {
      Animated.timing(y, {toValue: HIDDEN_Y, duration: 240, useNativeDriver: true}).start(({finished}) => {
        if (!finished) return;
        drag.setValue(0);
        // Unmounted once gone: the next bubble mounts afresh.
        setShown({phase: 'hidden'});
      });
    }
  }, [state, visible, y, drag]);

  // The drop starts once the card is on screen: started before (with the native driver), it
  // sometimes stayed above the screen, the card mounting with the start values.
  const mounted = shown.phase !== 'hidden';
  useEffect(() => {
    if (!mounted || !visible) return;
    const frame = requestAnimationFrame(() =>
      Animated.spring(y, {toValue: 0, damping: 16, stiffness: 190, mass: 0.9, useNativeDriver: true}).start(),
    );
    return () => cancelAnimationFrame(frame);
  }, [mounted, visible, y]);

  useEffect(() => {
    if (state.phase !== 'upToDate' && state.phase !== 'checkFailed' && state.phase !== 'updated') return;
    const timer = setTimeout(dismissUpdate, state.phase === 'updated' ? UPDATED_NOTICE_MS : SHORT_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [state]);

  const ratio = state.phase === 'downloading' && state.total > 0 ? state.received / state.total : 0;
  useEffect(() => {
    Animated.timing(progress, {toValue: ratio, duration: 160, useNativeDriver: false}).start();
  }, [ratio, progress]);

  // Swiped up past 40 dp, the bubble goes; less, it springs back.
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6,
      onPanResponderMove: (_, g) => drag.setValue(Math.min(0, g.dy) + Math.max(0, g.dy) * 0.15),
      onPanResponderRelease: (_, g) => {
        if (g.dy < -40 || g.vy < -0.6) dismissUpdate();
        else Animated.spring(drag, {toValue: 0, useNativeDriver: true}).start();
      },
    }),
  ).current;

  const s = shown;
  if (s.phase === 'hidden') return null;

  let title = '';
  let body: string | null = null;
  let actions: React.ReactNode = null;
  let extra: React.ReactNode = null;
  switch (s.phase) {
    case 'available':
      title = t.available(s.release.version);
      // The release notes are in English: shown as they are only to English readers.
      body = (english ? highlights(s.release.notes) : null) ?? t.availableBody;
      actions = (
        <Actions
          secondary={{label: t.later, onPress: dismissUpdate}}
          primary={{label: t.update, onPress: startUpdate}}
        />
      );
      break;
    case 'permission':
      title = t.permissionTitle;
      body = t.permissionBody;
      actions = (
        <Actions secondary={{label: t.later, onPress: dismissUpdate}} primary={{label: t.allow, onPress: allowInstalls}} />
      );
      break;
    case 'downloading':
      title = t.downloading(s.release.version);
      body = s.total > 0 ? t.progress(mb(s.received), mb(s.total)) : `${mb(s.received)} Mo`;
      extra = (
        <View style={styles.track}>
          <Animated.View
            style={[styles.fill, {width: progress.interpolate({inputRange: [0, 1], outputRange: ['0%', '100%']})}]}
          />
        </View>
      );
      break;
    case 'installing':
      title = t.installing;
      body = t.installingBody;
      extra = <ActivityIndicator color={colors.accent} style={styles.spinner} />;
      break;
    case 'failed':
      title = t.failed;
      body = s.reason === 'download' ? t.failedDownload : s.reason === 'signature' ? t.failedSignature : t.failedInstall;
      actions =
        s.reason === 'signature' ? (
          <Actions
            secondary={{label: t.close, onPress: dismissUpdate}}
            primary={{label: t.page, onPress: () => { Linking.openURL(s.release.url).catch(() => {}); dismissUpdate(); }}}
          />
        ) : (
          <Actions secondary={{label: t.close, onPress: dismissUpdate}} primary={{label: t.retry, onPress: startUpdate}} />
        );
      break;
    case 'upToDate':
      title = t.upToDate;
      body = t.upToDateBody(LOCAL_VERSION);
      break;
    case 'updated':
      title = t.updated(LOCAL_VERSION);
      body = t.updatedBody;
      break;
    case 'checkFailed':
      title = t.checkFailed;
      body = t.checkFailedBody;
      break;
  }

  return (
    <Animated.View
      {...pan.panHandlers}
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityLiveRegion="polite"
      style={[
        styles.card,
        {
          top: insets.top + 8,
          opacity: y.interpolate({inputRange: [HIDDEN_Y, -60, 0], outputRange: [0, 0.6, 1]}),
          transform: [
            {translateY: Animated.add(y, drag)},
            {scale: y.interpolate({inputRange: [HIDDEN_Y, 0], outputRange: [0.92, 1], extrapolate: 'clamp'})},
          ],
        },
      ]}>
      <View style={styles.row}>
        <View style={styles.logo}>
          <LogoIcon size={40} />
        </View>
        <View style={styles.texts}>
          <Text style={styles.app}>MUSONIC</Text>
          <Text style={styles.title} numberOfLines={2}>{title}</Text>
          {body ? <Text style={styles.body} numberOfLines={3}>{body}</Text> : null}
        </View>
      </View>
      {extra}
      {actions}
      <View style={styles.grabber} />
    </Animated.View>
  );
}

type Action = {label: string; onPress: () => void};

function Actions({primary, secondary}: {primary: Action; secondary: Action}) {
  return (
    <View style={styles.actions}>
      <Pressable
        onPress={secondary.onPress}
        accessibilityRole="button"
        style={({pressed}) => [styles.button, styles.secondary, pressed && styles.pressed]}>
        <Text style={styles.secondaryText}>{secondary.label}</Text>
      </Pressable>
      <Pressable
        onPress={primary.onPress}
        accessibilityRole="button"
        style={({pressed}) => [styles.button, styles.primary, pressed && styles.pressed]}>
        <Text style={styles.primaryText}>{primary.label}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    left: 10,
    right: 10,
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderRadius: 24,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.12)',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 24,
    shadowOffset: {width: 0, height: 10},
    elevation: 16,
  },
  row: {flexDirection: 'row', gap: 12},
  logo: {width: 40, height: 40, borderRadius: 10, overflow: 'hidden', marginTop: 2},
  texts: {flex: 1},
  app: {color: colors.textSecondary, fontSize: 11, fontWeight: '600', letterSpacing: 0.6, marginBottom: 2},
  title: {color: colors.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700'},
  body: {color: colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 2},
  track: {height: 6, borderRadius: 3, backgroundColor: colors.fill, overflow: 'hidden', marginTop: 12},
  fill: {height: 6, borderRadius: 3, backgroundColor: colors.accent},
  spinner: {marginTop: 10},
  actions: {flexDirection: 'row', gap: 8, marginTop: 12},
  button: {flex: 1, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center'},
  secondary: {backgroundColor: colors.fill},
  primary: {backgroundColor: colors.accent},
  pressed: {opacity: 0.7},
  secondaryText: {color: colors.textPrimary, fontSize: 15, fontWeight: '600'},
  primaryText: {color: colors.onAccent, fontSize: 15, fontWeight: '700'},
  grabber: {alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.18)', marginTop: 10},
});
