/**
 * @file ProfileButton.tsx
 * @description Design v2 round account avatar shown at the top right of the
 *   main screens (ADR-010 B2). The only button for the account (ADR-039): shows
 *   the account's avatar (its initial on orange by default) and opens the
 *   Profile sheet, which holds Settings. Asks the server for the avatar when the
 *   account changes.
 * @author DoodzProg
 * @version 1.2.0
 * @license CC-BY-NC-4.0
 */
import React, {useEffect} from 'react';
import {View} from 'react-native';
import PressableScale from '../ui/PressableScale';
import AccountAvatar from './AccountAvatar';
import {useProfile} from '../ProfileProvider';
import {useSettingsStore} from '../../store/settingsStore';
import {useAccountAvatar, useAvatarStore} from '../../store/avatarStore';
import {useT} from '../../i18n';

const SIZE = 36;

export default function ProfileButton() {
  const t = useT();
  const {open} = useProfile();
  const username = useSettingsStore(
    s => s.servers.find(server => server.id === s.activeServerId)?.username ?? '',
  );
  const accountId = useSettingsStore(s => s.activeServerId);
  const {avatar} = useAccountAvatar();

  useEffect(() => {
    useAvatarStore.getState().refresh().catch(() => {});
  }, [accountId]);

  return (
    <PressableScale onPress={open} hitSlop={8} accessibilityLabel={t.ui.profile}>
      <View importantForAccessibility="no-hide-descendants">
        <AccountAvatar name={username} size={SIZE} avatar={avatar} />
      </View>
    </PressableScale>
  );
}
