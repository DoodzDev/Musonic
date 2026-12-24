/**
 * @file index.tsx
 * @description A month or year recap told in cards, one at a time (ADR-038, issue #28):
 *   as stories, each card goes on by itself after ~5 s (longer for lists); a tap on the
 *   right goes on, on the left goes back, a long press holds it, a swipe down closes. With
 *   a screen reader on, cards wait to be moved. Only the progress bar and a short fade
 *   animate (A03 first). Marked as seen on this phone once opened. Each card can be shared
 *   as a 9:16 image.
 * @author DoodzProg
 * @version 1.1.1
 * @license CC-BY-NC-4.0
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AccessibilityInfo, ActivityIndicator, Pressable, StatusBar, StyleSheet, View} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import {useNavigation, useRoute} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {
  recapCardDuration,
  recapCards,
  recapText,
  recapTitle,
  type ListeningStats,
  type RecapEntry,
  type RecapKind,
} from '@musonic/core/stats';
import Button from '../../components/ui/Button';
import Text from '../../components/ui/Text';
import {CloseIcon, UploadArrowIcon} from '../../components/icons';
import {getListeningStats} from '../../api/endpoints/stats';
import {canShareImages, shareView} from '../../services/shareImage';
import {toast} from '../../components/ui/Toast';
import {useAccountRecaps, useRecapStore} from '../../store/recapStore';
import {colors, spacing} from '../../theme';
import {useLocale} from '../../i18n';
import RecapCardView from './cards';

/** Share of the width, on the left, that goes back. */
const BACK_ZONE = 0.3;

export default function RecapScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const period: string = route.params?.period ?? '';
  const kind: RecapKind = period.length === 4 ? 'year' : 'month';
  const locale = useLocale();
  const text = recapText(locale);
  const insets = useSafeAreaInsets();
  const known = useAccountRecaps().recaps.find(r => r.period === period);
  const markSeen = useRecapStore(s => s.markSeen);
  const [stats, setStats] = useState<ListeningStats | null>(null);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);
  const [width, setWidth] = useState(1);

  const load = useCallback(() => {
    let live = true;
    setFailed(false);
    getListeningStats(period)
      .then(s => {
        if (!live) return;
        setStats(s);
        setFailed(!s);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [period]);
  useEffect(load, [load]);

  const entry: RecapEntry = known ?? {
    period,
    kind,
    plays: stats?.totals.plays ?? 0,
    soFar: stats?.soFar ?? false,
  };
  useEffect(() => {
    if (stats) markSeen(entry);
    // Once per recap opened, when its numbers are there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, markSeen]);

  const cards = useMemo(() => (stats ? recapCards(stats, kind) : []), [stats, kind]);
  const title = recapTitle(entry, locale);
  const card = cards[index];

  const go = useCallback(
    (delta: number) => setIndex(i => Math.max(0, Math.min(cards.length - 1, i + delta))),
    [cards.length],
  );
  const close = useCallback(() => navigation.goBack(), [navigation]);

  // The image to share is drawn only when asked, off screen, in a 9:16 frame (A03 first).
  const frame = useRef<View>(null);
  const [sharing, setSharing] = useState(false);
  // The frame may be laid out twice (covers arriving): one share sheet only.
  const capturing = useRef(false);
  const share = () => setSharing(true);
  const onFrameReady = () => {
    if (capturing.current) return;
    capturing.current = true;
    // A frame later, so the covers already shown on screen are drawn in the copy too.
    setTimeout(() => {
      shareView(frame, title)
        .catch(() => toast.error(text.shareFailed))
        .finally(() => {
          capturing.current = false;
          setSharing(false);
        });
    }, 250);
  };

  // The card goes on by itself, unless held, being shared, read by a screen reader, or last.
  const [held, setHeld] = useState(false);
  const [reader, setReader] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then(setReader);
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    return () => sub.remove();
  }, []);
  // Time left on the card is kept here, on the JS side: a shared value read from JS may
  // still hold the previous card's 1, which ran every card through at once.
  const progress = useSharedValue(0);
  const left = useRef(0);
  useEffect(() => {
    left.current = card ? recapCardDuration(card) : 0;
    progress.value = 0;
  }, [index, card, progress]);
  const last = index >= cards.length - 1;
  const running = !!card && !held && !sharing && !reader && !last;
  useEffect(() => {
    if (!card) return;
    if (!running) {
      if (last) progress.value = 1;
      return;
    }
    const startedAt = Date.now();
    const duration = left.current;
    progress.value = withTiming(1, {duration, easing: Easing.linear});
    const timer = setTimeout(() => go(1), duration);
    return () => {
      clearTimeout(timer);
      cancelAnimation(progress);
      left.current = Math.max(0, duration - (Date.now() - startedAt));
    };
  }, [card, running, last, progress, go]);
  const fill = useAnimatedStyle(() => ({width: `${progress.value * 100}%`}));

  const swipeDown = Gesture.Pan()
    .activeOffsetY([20, Infinity])
    .onEnd(e => {
      'worklet';
      if (e.translationY > 80 || e.velocityY > 600) runOnJS(close)();
    });

  return (
    <View
      style={[
        styles.root,
        {
          paddingTop: insets.top + spacing.s,
          paddingBottom: insets.bottom + spacing.m,
        },
      ]}
    >
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />
      <View style={styles.top}>
        <View style={styles.progress} accessibilityLabel={card ? text.cardOf(index + 1, cards.length) : undefined}>
          {cards.map((c, i) => (
            <View key={`${c.type}-${i}`} style={[styles.segment, i < index && styles.segmentOn]}>
              {i === index ? <Animated.View style={[styles.segmentFill, fill]} /> : null}
            </View>
          ))}
        </View>
        <Button
          variant="icon"
          size={36}
          accessibilityLabel={text.close}
          onPress={close}
          icon={<CloseIcon size={18} color={colors.textPrimary} />}
        />
      </View>

      {sharing && card && stats ? (
        <View ref={frame} collapsable={false} style={styles.shareFrame} onLayout={onFrameReady}>
          <View style={styles.shareCard}>
            <RecapCardView card={card} kind={kind} title={title} tz={stats.tz} text={text} locale={locale} />
          </View>
          <Text variant="caption" color="textSecondary" style={styles.shareBrand}>
            {`${title} · Musonic`}
          </Text>
        </View>
      ) : null}

      {card && stats ? (
        <GestureDetector gesture={swipeDown}>
          <Pressable
            style={styles.stage}
            onLayout={e => setWidth(e.nativeEvent.layout.width || 1)}
            // Not `locationX`: it counts from the title or the cover under the finger.
            onPress={e => go(e.nativeEvent.pageX < width * BACK_ZONE ? -1 : 1)}
            onLongPress={() => setHeld(true)}
            onPressOut={() => setHeld(false)}
            delayLongPress={250}
            accessibilityRole="adjustable"
            accessibilityLabel={text.cardOf(index + 1, cards.length)}
            accessibilityActions={[
              {name: 'increment', label: text.next},
              {name: 'decrement', label: text.previous},
            ]}
            onAccessibilityAction={e => go(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
          >
            <Animated.View key={index} entering={FadeIn.duration(180)} style={styles.card}>
              <RecapCardView card={card} kind={kind} title={title} tz={stats.tz} text={text} locale={locale} />
            </Animated.View>
          </Pressable>
        </GestureDetector>
      ) : failed ? (
        <View style={styles.message}>
          <Text variant="body" color="textSecondary">
            {text.error}
          </Text>
          <Button variant="tinted" label={text.retry} onPress={load} />
        </View>
      ) : (
        <View style={styles.message}>
          <ActivityIndicator color={colors.accent} />
          <Text variant="subhead" color="textSecondary">
            {text.loading}
          </Text>
        </View>
      )}

      {card && stats && canShareImages() ? (
        <View style={styles.bottom}>
          <Button
            variant="tinted"
            label={text.share}
            icon={<UploadArrowIcon size={18} color={colors.accent} />}
            onPress={share}
            disabled={sharing}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.background},
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    paddingHorizontal: spacing.m,
  },
  progress: {flex: 1, flexDirection: 'row', gap: 4},
  segment: {
    flex: 1,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: colors.fill,
    overflow: 'hidden',
  },
  segmentOn: {backgroundColor: colors.textPrimary},
  segmentFill: {height: '100%', backgroundColor: colors.textPrimary},
  stage: {flex: 1},
  card: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.l,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
  },
  message: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.m,
  },
  bottom: {alignItems: 'center', paddingTop: spacing.s},
  // 9:16, drawn out of sight; captured at 1080 × 1920.
  shareFrame: {
    position: 'absolute',
    left: -10000,
    top: 0,
    width: 360,
    height: 640,
    backgroundColor: colors.background,
    padding: spacing.l,
    justifyContent: 'center',
  },
  shareCard: {flex: 1, justifyContent: 'center'},
  shareBrand: {textAlign: 'center'},
});
