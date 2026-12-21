/**
 * @file PlayerLyrics.tsx
 * @description Lyrics shown inside the full player, in place of the cover
 *   (Design v2, R4.3). Synced lyrics: the current line is white, past lines
 *   faint, upcoming ones half faint; the list follows the song, pauses while
 *   the user scrolls, and a tap on a line seeks to it. Plain lyrics are shown
 *   whole, without following. The list fades out at its top and bottom edges
 *   (gradient mask). Progress is read 4 times a second, only while the lyrics
 *   are on screen: from the phone's player, or from the device playing
 *   elsewhere when the phone controls it (Musonic Connect).
 * @author DoodzProg
 * @version 1.2.0
 * @license CC-BY-NC-4.0
 */
import React, {useCallback, useEffect, useMemo, useRef} from 'react';
import {ActivityIndicator, Animated, Linking, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useForegroundProgress} from '../../hooks/useForegroundProgress';
import {useRemotePosition} from '../../services/connect/useConnect';
import MaskedView from '@react-native-masked-view/masked-view';
import LinearGradient from 'react-native-linear-gradient';
import type {LyricLine, LyricWord, LyricsData} from '../../api/endpoints/library';
import {useT} from '../../i18n';
import {LRC_RED_PAGE} from '@musonic/core/lrcred';

/** Progress polling while lyrics are visible (ms): smooth line changes. */
const PROGRESS_INTERVAL_MS = 250;
/** The current line settles at this share of the visible height. */
const ACTIVE_LINE_AT = 0.35;
/** After a manual scroll, following resumes this long after the list stops moving (ms). */
const RESUME_FOLLOW_MS = 2000;

/** Edge fade of the list: transparent → opaque over the first 10 %, back to transparent over the last 15 %. */
const FADE_COLORS = ['transparent', '#000', '#000', 'transparent'];
const FADE_STOPS = [0, 0.1, 0.85, 1];

const OPACITY = {active: 1, past: 0.32, upcoming: 0.45, plain: 0.85} as const;
type LineState = keyof typeof OPACITY;

/** Word by word: the line being sung redraws this often (ms), from the last position read. */
const WORD_TICK_MS = 80;
/** It runs on from that position at most this long (ms): paused, it stops by itself. */
const WORD_RUN_ON_MS = 350;
/** A word not sung yet; it brightens to white while it is sung. */
const WORD_DIM = 0.45;

/**
 * The words of the line being sung. The player is asked for its position every 250 ms only:
 * between two answers the line runs on with the clock, so each word brightens smoothly, and
 * only this line redraws.
 */
function SungWords({words, position}: {words: LyricWord[]; position: number}) {
  const anchor = useRef({ms: position * 1000, at: Date.now()});
  const [, setTick] = React.useState(0);
  useEffect(() => {
    anchor.current = {ms: position * 1000, at: Date.now()};
  }, [position]);
  useEffect(() => {
    const timer = setInterval(() => setTick(n => n + 1), WORD_TICK_MS);
    return () => clearInterval(timer);
  }, []);
  const ms = anchor.current.ms + Math.min(Date.now() - anchor.current.at, WORD_RUN_ON_MS);
  return (
    <>
      {words.map((w, i) => {
        const p = ms <= w.start ? 0 : ms >= w.end ? 1 : (ms - w.start) / Math.max(1, w.end - w.start);
        return <Text key={i} style={{color: `rgba(255,255,255,${(WORD_DIM + (1 - WORD_DIM) * p).toFixed(3)})`}}>{w.value}</Text>;
      })}
    </>
  );
}

type LineProps = {
  line: LyricLine;
  index: number;
  state: LineState;
  big: boolean;
  onLayoutY: (index: number, y: number) => void;
  onPress?: (index: number) => void;
  /** Only for the line being sung with word times (else 0, so other lines never redraw). */
  position: number;
};

const LyricLineRow = React.memo(function LyricLineRow({line, index, state, big, onLayoutY, onPress, position}: LineProps) {
  const opacity = useRef(new Animated.Value(OPACITY[state])).current;

  useEffect(() => {
    Animated.timing(opacity, {toValue: OPACITY[state], duration: 300, useNativeDriver: true}).start();
  }, [state, opacity]);

  return (
    <Pressable
      onPress={onPress ? () => onPress(index) : undefined}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : 'text'}
      onLayout={e => onLayoutY(index, e.nativeEvent.layout.y)}>
      {/* The fade sits on a view: changing the text inside an animated Text (words ↔ line) breaks the native animation. */}
      <Animated.View style={{opacity}}>
        <Text style={[styles.line, big ? styles.lineBig : styles.lineCompact]}>
          {state === 'active' && line.words ? <SungWords words={line.words} position={position} /> : line.value}
        </Text>
      </Animated.View>
    </Pressable>
  );
});

type Props = {
  /** undefined while loading, null when the track has no lyrics. */
  lyrics: LyricsData | undefined;
  onSeek: (seconds: number) => void;
  /** Landscape: slightly smaller lines. */
  compact?: boolean;
};

export default function PlayerLyrics({lyrics, onSeek, compact}: Props) {
  const t = useT();
  // Musonic Connect: another device plays, the phone only controls it, its player stands still.
  const remotePosition = useRemotePosition(PROGRESS_INTERVAL_MS);
  const local = useForegroundProgress(PROGRESS_INTERVAL_MS, remotePosition == null);
  const position = remotePosition ?? local.position;
  const lines = useMemo(() => lyrics?.lines ?? [], [lyrics]);
  const synced = !!lyrics?.synced;

  const scrollRef = useRef<ScrollView>(null);
  const lineY = useRef<number[]>([]);
  const viewHeight = useRef(0);
  const following = useRef(true);
  /** The finger is on the list (between drag start and drag end). */
  const dragging = useRef(false);
  const activeRef = useRef(-1);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeIdx = useMemo(() => {
    if (!synced || lines.length === 0) return -1;
    const posMs = position * 1000;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if ((lines[i].start ?? 0) <= posMs) idx = i;
      else break;
    }
    return idx;
  }, [position, lines, synced]);

  const scrollToLine = useCallback((index: number, animated: boolean) => {
    const y = lineY.current[index];
    if (y == null) return;
    scrollRef.current?.scrollTo({y: Math.max(0, y - viewHeight.current * ACTIVE_LINE_AT), animated});
  }, []);

  // New track: forget the old layout and start from the top.
  useEffect(() => {
    lineY.current = [];
    following.current = true;
    scrollRef.current?.scrollTo({y: 0, animated: false});
  }, [lyrics]);

  useEffect(() => {
    activeRef.current = activeIdx;
    if (activeIdx >= 0 && following.current) scrollToLine(activeIdx, true);
  }, [activeIdx, scrollToLine]);

  useEffect(() => () => { if (resumeTimer.current) clearTimeout(resumeTimer.current); }, []);

  const onLayoutY = useCallback((index: number, y: number) => {
    lineY.current[index] = y;
    // The current line laid out after the first scroll attempt: place it now.
    if (index === activeIdx && following.current) scrollToLine(index, false);
  }, [activeIdx, scrollToLine]);

  // Following stops while the user scrolls and resumes RESUME_FOLLOW_MS after the list last
  // moved: every scroll event of a manual scroll (drag or its momentum) restarts the timer, so
  // it works whatever order Android sends the drag and momentum events in.
  const scheduleResume = useCallback(() => {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => {
      if (dragging.current) return;
      following.current = true;
      if (activeRef.current >= 0) scrollToLine(activeRef.current, true);
    }, RESUME_FOLLOW_MS);
  }, [scrollToLine]);

  const onDragBegin = useCallback(() => {
    dragging.current = true;
    following.current = false;
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
  }, []);

  const onDragEnd = useCallback(() => {
    dragging.current = false;
    scheduleResume();
  }, [scheduleResume]);

  const onScroll = useCallback(() => {
    if (!following.current && !dragging.current) scheduleResume();
  }, [scheduleResume]);

  const onLinePress = useCallback((index: number) => {
    const start = lines[index]?.start;
    if (start == null) return;
    following.current = true;
    onSeek(start / 1000);
  }, [lines, onSeek]);

  if (lyrics === undefined) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="rgba(255,255,255,0.6)" />
      </View>
    );
  }
  if (lines.length === 0) {
    return (
      <View style={styles.center}>
        <Text style={styles.empty}>{t.lyricsScreen.noLyrics}</Text>
      </View>
    );
  }

  return (
    <MaskedView
      style={styles.scroll}
      maskElement={<LinearGradient colors={FADE_COLORS} locations={FADE_STOPS} style={styles.scroll} />}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        onLayout={e => { viewHeight.current = e.nativeEvent.layout.height; }}
        onScrollBeginDrag={onDragBegin}
        onScrollEndDrag={onDragEnd}
        onScroll={onScroll}
        scrollEventThrottle={100}
        onMomentumScrollEnd={onDragEnd}>
        {lines.map((line, i) => (
          <LyricLineRow
            key={i}
            line={line}
            index={i}
            state={!synced ? 'plain' : i === activeIdx ? 'active' : i < activeIdx ? 'past' : 'upcoming'}
            big={!compact}
            onLayoutY={onLayoutY}
            onPress={synced ? onLinePress : undefined}
            position={i === activeIdx && line.words ? position : 0}
          />
        ))}
        {lyrics?.source === 'lrc.red' ? (
          // lrc.red asks for a link back wherever its lyrics are shown.
          <Pressable onPress={() => Linking.openURL(LRC_RED_PAGE)} accessibilityRole="link" hitSlop={8} style={styles.creditRow}>
            <Text style={styles.credit}>{t.lyricsScreen.credit('lrc.red')}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </MaskedView>
  );
}

const styles = StyleSheet.create({
  scroll: {flex: 1},
  content: {
    paddingTop: 24,
    paddingBottom: 160,
    gap: 16,
  },
  line: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  lineBig: {
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.6,
  },
  lineCompact: {
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  creditRow: {alignSelf: 'flex-start', paddingVertical: 4},
  credit: {color: 'rgba(255,255,255,0.5)', fontSize: 13, fontWeight: '500'},
  empty: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 17,
    fontWeight: '600',
  },
});
