/**
 * @file AvatarEditor.tsx
 * @description Choosing the account's avatar (ADR-039), a page of the Profile sheet:
 *   one or two letters, or a musical motif, on one of six colours, with a live
 *   preview. Saved on Musonic Server, so the web player and the account's other
 *   devices show the same one. "Default" goes back to the initial on orange.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import React, {useState} from 'react';
import {ActivityIndicator, Pressable, StyleSheet, View} from 'react-native';
import {
  AVATAR_COLORS,
  AVATAR_COLOR_NAMES,
  AVATAR_MOTIFS,
  AVATAR_MOTIF_NAMES,
  cleanLetters,
  initialOf,
  type Avatar,
  type AvatarColor,
  type AvatarMotif,
} from '@musonic/core/avatar';
import AccountAvatar from './AccountAvatar';
import AvatarMotifIcon from './AvatarMotif';
import Button from '../ui/Button';
import SegmentedControl from '../ui/SegmentedControl';
import Text from '../ui/Text';
import TextField from '../ui/TextField';
import {toast} from '../ui/Toast';
import {useAvatarStore} from '../../store/avatarStore';
import {colors, radii, spacing} from '../../theme';
import {useT} from '../../i18n';

type Props = {name: string; avatar: Avatar | null; onDone: () => void};

const known = <T extends string>(names: readonly T[], value: string | undefined, fallback: T): T =>
  names.includes(value as T) ? (value as T) : fallback;

export default function AvatarEditor({name, avatar, onDone}: Props) {
  const t = useT().avatar;
  const save = useAvatarStore(s => s.save);
  const [kind, setKind] = useState<'letter' | 'motif'>(avatar?.kind === 'motif' ? 'motif' : 'letter');
  const [letter, setLetter] = useState(avatar?.letter ?? initialOf(name));
  const [color, setColor] = useState<AvatarColor>(known(AVATAR_COLOR_NAMES, avatar?.color, 'orange'));
  const [motif, setMotif] = useState<AvatarMotif>(known(AVATAR_MOTIF_NAMES, avatar?.motif ?? undefined, 'note'));
  const [busy, setBusy] = useState(false);

  const draft: Avatar = {kind, letter: letter || initialOf(name), color, ...(kind === 'motif' ? {motif} : {})};

  const commit = async (next: Avatar | null) => {
    setBusy(true);
    try {
      await save(next);
      onDone();
    } catch {
      toast.error(t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={styles.preview} accessible accessibilityLabel={t.preview}>
        <AccountAvatar name={name} size={112} avatar={draft} />
      </View>

      <SegmentedControl
        options={[
          {value: 'letter', label: t.letters},
          {value: 'motif', label: t.motif},
        ]}
        value={kind}
        onChange={setKind}
      />

      {kind === 'letter' ? (
        <View style={styles.field}>
          <TextField
            label={t.letters}
            value={letter}
            onChangeText={text => setLetter(cleanLetters(text))}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={4}
          />
          <Text variant="footnote" color="textSecondary" style={styles.hint}>
            {t.lettersHint}
          </Text>
        </View>
      ) : (
        <View style={styles.field}>
          <Text variant="footnote" color="textSecondary" style={styles.hint}>
            {t.motif}
          </Text>
          <View style={styles.motifs} accessibilityRole="radiogroup">
            {AVATAR_MOTIF_NAMES.map(m => (
              <Pressable
                key={m}
                onPress={() => setMotif(m)}
                accessibilityRole="radio"
                accessibilityState={{checked: motif === m}}
                accessibilityLabel={t.motifs[m]}
                style={[styles.motif, motif === m && styles.motifOn]}>
                <AvatarMotifIcon paths={AVATAR_MOTIFS[m]} size={26} color={colors.textPrimary} />
              </Pressable>
            ))}
          </View>
        </View>
      )}

      <View style={styles.field}>
        <Text variant="footnote" color="textSecondary" style={styles.hint}>
          {t.color}
        </Text>
        <View style={styles.colors} accessibilityRole="radiogroup">
          {AVATAR_COLOR_NAMES.map(c => (
            <Pressable
              key={c}
              onPress={() => setColor(c)}
              accessibilityRole="radio"
              accessibilityState={{checked: color === c}}
              accessibilityLabel={t.colors[c]}
              hitSlop={4}
              style={[styles.ring, color === c && styles.ringOn]}>
              <View style={[styles.swatch, {backgroundColor: AVATAR_COLORS[c].background}]} />
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.actions}>
        <Button variant="plain" label={t.reset} disabled={busy || !avatar} onPress={() => commit(null)} style={styles.action} />
        {busy ? (
          <View style={[styles.action, styles.busy]}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : (
          <Button variant="filled" label={t.save} onPress={() => commit(draft)} style={styles.action} />
        )}
      </View>
    </View>
  );
}

const SWATCH = 40;

const styles = StyleSheet.create({
  root: {gap: spacing.l},
  preview: {alignItems: 'center', paddingTop: spacing.xs},
  field: {gap: spacing.s},
  hint: {paddingHorizontal: 4},
  motifs: {flexDirection: 'row', gap: spacing.s},
  motif: {
    flex: 1,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.tile,
    backgroundColor: colors.surface2,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  motifOn: {borderColor: colors.accent},
  colors: {flexDirection: 'row', justifyContent: 'space-between'},
  ring: {padding: 3, borderRadius: (SWATCH + 10) / 2, borderWidth: 2, borderColor: 'transparent'},
  ringOn: {borderColor: colors.textPrimary},
  swatch: {width: SWATCH, height: SWATCH, borderRadius: SWATCH / 2},
  actions: {flexDirection: 'row', gap: spacing.s},
  action: {flex: 1},
  busy: {alignItems: 'center', justifyContent: 'center', minHeight: 50},
});
