/**
 * @file PlaylistMembersSheet.tsx
 * @description Members of a shared playlist (ADR-034): the owner invites accounts of the
 *   server by their name and removes them; a member sees who is in, and can leave.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import React, {useEffect, useState} from 'react';
import {KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import type {PlaylistMember, PlaylistMembers} from '@musonic/core/server';
import Text from './ui/Text';
import TextField from './ui/TextField';
import Button from './ui/Button';
import PressableScale from './ui/PressableScale';
import AccountAvatar from './shell/AccountAvatar';
import {MinusCircleIcon} from './icons';
import {colors, radii, spacing} from '../theme';
import {useT} from '../i18n';
import {useSettingsStore} from '../store/settingsStore';
import {invite, MembersError, playlistMembers, removeMember} from '../services/playlistMembers';

type Props = {
  visible: boolean;
  playlistId: string;
  /** The account owns the playlist: it invites and removes. */
  owner: boolean;
  onClose: () => void;
  /** Members changed: the playlist is read again. */
  onChanged: () => void;
  /** The account left the playlist. */
  onLeft: () => void;
};

export default function PlaylistMembersSheet({visible, playlistId, owner, onClose, onChanged, onLeft}: Props) {
  const t = useT();
  const m = t.playlistMembers;
  const username = useSettingsStore(s => s.servers.find(srv => srv.id === s.activeServerId)?.username ?? '');
  const [list, setList] = useState<PlaylistMembers | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setList(null);
    setName('');
    setError(null);
    playlistMembers(playlistId)
      .then(l => alive && setList(l))
      .catch(() => alive && setError(m.failed));
    return () => {
      alive = false;
    };
  }, [visible, playlistId, m]);

  const run = async (request: Promise<PlaylistMembers>, then: (l: PlaylistMembers) => void) => {
    setBusy(true);
    setError(null);
    try {
      then(await request);
      onChanged();
    } catch (e) {
      const status = e instanceof MembersError ? e.status : 0;
      setError(status === 422 ? m.unknown : status === 403 ? m.notAllowed : m.failed);
    } finally {
      setBusy(false);
    }
  };
  const add = () => {
    if (!name.trim() || busy) return;
    run(invite(playlistId, name), l => {
      setList(l);
      setName('');
    });
  };
  const me = list?.members.find(p => p.username === username);

  const row = (p: PlaylistMember, note: string | null) => (
    <View key={p.id} style={styles.row}>
      <AccountAvatar name={p.username} size={40} avatar={p.avatar} />
      <View style={styles.rowText}>
        <Text variant="body" numberOfLines={1}>{p.displayName || p.username}</Text>
        {note ? <Text variant="footnote" color="textSecondary">{note}</Text> : null}
      </View>
      {owner && !note ? (
        <PressableScale onPress={() => run(removeMember(playlistId, p.id), setList)} disabled={busy} hitSlop={8} accessibilityLabel={m.remove(p.username)} style={styles.remove}>
          <MinusCircleIcon size={24} color={colors.textSecondary} />
        </PressableScale>
      ) : null}
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <Pressable accessibilityRole="button" accessibilityLabel={t.ui.close} style={[StyleSheet.absoluteFill, styles.dim]} onPress={onClose} />
      <KeyboardAvoidingView style={styles.wrap} behavior="height" pointerEvents="box-none">
        <SafeAreaView style={styles.sheet} edges={['bottom']}>
          <Text variant="title3" style={styles.title}>{m.title}</Text>
          {owner ? (
            <>
              <Text variant="footnote" color="textSecondary">{m.help}</Text>
              <TextField label={m.name} value={name} onChangeText={setName} autoCapitalize="none" autoCorrect={false} returnKeyType="done" onSubmitEditing={add} />
            </>
          ) : null}
          {error ? <Text variant="footnote" style={styles.error}>{error}</Text> : null}
          {list ? (
            <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
              {row(list.owner, m.owner)}
              {list.members.map(p => row(p, null))}
            </ScrollView>
          ) : null}
          <View style={styles.buttons}>
            <Button variant="plain" label={t.ui.close} onPress={onClose} />
            {owner ? (
              <Button variant="filled" label={m.invite} onPress={add} disabled={busy || !name.trim()} />
            ) : me ? (
              <Button variant="filled" label={m.leave} onPress={() => run(removeMember(playlistId, me.id), onLeft)} disabled={busy} />
            ) : null}
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  dim: {backgroundColor: colors.backdrop},
  wrap: {flex: 1, justifyContent: 'flex-end'},
  sheet: {
    backgroundColor: colors.surface1,
    borderTopLeftRadius: radii.card,
    borderTopRightRadius: radii.card,
    padding: spacing.l,
    gap: spacing.m,
    maxHeight: '90%',
  },
  title: {fontWeight: '700'},
  error: {color: colors.destructive},
  list: {flexGrow: 0},
  row: {height: 60, flexDirection: 'row', alignItems: 'center', gap: 12},
  rowText: {flex: 1, minWidth: 0},
  remove: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
  buttons: {flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.s},
});
