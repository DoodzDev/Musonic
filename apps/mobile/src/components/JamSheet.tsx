/**
 * @file JamSheet.tsx
 * @description The host's side of a Jam (ADR-035): starts it, shows the QR code and the link
 *   guests open in their browser, says what they may do and who is there, and ends it.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import React, {useEffect, useState} from 'react';
import {Share, StyleSheet, View} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import type {Jam} from '@musonic/core/connect';
import Sheet from './ui/Sheet';
import Text from './ui/Text';
import Button from './ui/Button';
import SegmentedControl from './ui/SegmentedControl';
import {colors, radii, spacing} from '../theme';
import {useT} from '../i18n';
import {accountRequest, serverAddress} from '../services/connect/connectService';
import {isLocalAddress} from '../utils/localAddress';

/** Guests come and go: read again while the sheet is open. */
const GUESTS_MS = 4000;
const QR_SIZE = 190;

type Code = {link: string; size: number; path: string};
type Props = {visible: boolean; jam: Jam | null; onClose: () => void};

export default function JamSheet({visible, jam: known, onClose}: Props) {
  const t = useT().jam;
  // `known` comes with the live connection; the guests are read here.
  const [read, setRead] = useState<{of: string; jam: Jam | null} | null>(null);
  // Read as null: it ended by itself (12 hours), which no event says.
  const jam = known && read?.of === known.code ? read.jam && {...known, guests: read.jam.guests} : known;
  const [qr, setQr] = useState<Code | null>(null);
  const [failed, setFailed] = useState(false);
  const code = known?.code;

  useEffect(() => {
    if (!visible || !code) return;
    let alive = true;
    const ask = () => {
      accountRequest<{jam: Jam | null}>('/v1/me/jam')
        .then(r => alive && setRead({of: code, jam: r.jam}))
        .catch(() => {});
    };
    accountRequest<Code>(`/v1/me/jam/qr?origin=${encodeURIComponent(serverAddress())}`)
      .then(r => alive && setQr(r))
      .catch(() => alive && setFailed(true));
    ask();
    const id = setInterval(ask, GUESTS_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [visible, code]);

  /** The answer comes back to every device, this one included, as a `jam` event. */
  const send = (init: {method: string; body?: unknown}) => {
    setFailed(false);
    accountRequest('/v1/me/jam', init).catch(() => setFailed(true));
  };
  const allow = (canAdd: boolean) => send({method: 'PUT', body: {canAdd}});

  return (
    <Sheet visible={visible} onClose={onClose} title={t.title}>
      <View style={styles.body}>
        {!jam ? <Text variant="body" color="textSecondary">{t.help}</Text> : null}
        {jam && qr ? (
          <>
            <View style={styles.qr} accessible accessibilityRole="image" accessibilityLabel={t.qr}>
              <Svg width={QR_SIZE} height={QR_SIZE} viewBox={`0 0 ${qr.size} ${qr.size}`}>
                <Path d={qr.path} fill="#000" />
              </Svg>
            </View>
            {isLocalAddress(qr.link) ? <Text variant="footnote" color="textSecondary" style={styles.centered}>{t.local}</Text> : null}
            <Button variant="plain" label={t.share} onPress={() => { Share.share({message: qr.link}).catch(() => {}); }} />
          </>
        ) : null}
        {jam ? (
          <>
            <SegmentedControl
              options={[{value: 'add', label: t.canAdd}, {value: 'view', label: t.viewOnly}]}
              value={jam.canAdd ? 'add' : 'view'}
              onChange={v => allow(v === 'add')}
            />
            <View>
              <Text variant="footnote" color="textSecondary">{t.guests(jam.guests.length)}</Text>
              {jam.guests.slice(0, 8).map((g, i) => (
                <View key={i} style={styles.guest}>
                  <Text variant="body" numberOfLines={1} style={styles.name}>{g.name ?? t.guest}</Text>
                  {g.added > 0 ? <Text variant="footnote" color="textSecondary">{t.added(g.added)}</Text> : null}
                </View>
              ))}
            </View>
          </>
        ) : null}
        {failed ? <Text variant="footnote" style={styles.error}>{t.failed}</Text> : null}
        {jam ? (
          <Button variant="plain" label={t.end} onPress={() => send({method: 'DELETE'})} />
        ) : (
          <Button variant="filled" label={t.start} onPress={() => allow(true)} />
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: {paddingHorizontal: spacing.l, paddingBottom: spacing.l, gap: spacing.m},
  // The white margin around the code is part of it: readers need it.
  qr: {alignSelf: 'center', padding: 18, borderRadius: radii.card, backgroundColor: '#fff'},
  centered: {textAlign: 'center'},
  guest: {minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: spacing.m},
  name: {flex: 1},
  error: {color: colors.destructive},
});
