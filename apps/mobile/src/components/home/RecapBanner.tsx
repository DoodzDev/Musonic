/**
 * @file RecapBanner.tsx
 * @description On the home screen, a recap ready and not yet opened on this phone (ADR-038):
 *   a tap opens it, the cross hides it. Asked to the server each time the home shows.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import React, {useEffect} from 'react';
import {StyleSheet, View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {recapText, recapTitle, unseenRecap} from '@musonic/core/stats';
import PressableScale from '../ui/PressableScale';
import Button from '../ui/Button';
import Text from '../ui/Text';
import {ChevronRightIcon, CloseIcon} from '../icons';
import {useAccountRecaps, useRecapStore} from '../../store/recapStore';
import {useSettingsStore} from '../../store/settingsStore';
import {useLocale} from '../../i18n';
import {colors, radii, spacing} from '../../theme';

export default function RecapBanner() {
  const navigation = useNavigation<any>();
  const locale = useLocale();
  const text = recapText(locale);
  const {recaps, seen} = useAccountRecaps();
  const account = useSettingsStore(s => s.activeServerId);
  const refresh = useRecapStore(s => s.refresh);
  const markSeen = useRecapStore(s => s.markSeen);
  // Asked again for each account the home shows.
  useEffect(() => {
    refresh();
  }, [refresh, account]);

  const entry = unseenRecap(recaps, seen);
  if (!entry) return null;
  return (
    <View style={styles.wrap}>
      <PressableScale
        style={styles.card}
        onPress={() => navigation.navigate('Recap', {period: entry.period})}
        accessibilityRole="button">
        <View style={styles.text}>
          <Text variant="headline" numberOfLines={1}>
            {recapTitle(entry, locale)}
          </Text>
          <Text variant="subhead" color="accent">
            {text.ready}
          </Text>
        </View>
        <ChevronRightIcon size={18} color={colors.textSecondary} />
      </PressableScale>
      <Button
        variant="icon"
        size={36}
        accessibilityLabel={text.dismiss}
        onPress={() => markSeen(entry)}
        icon={<CloseIcon size={14} color={colors.textSecondary} />}
        style={styles.close}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {marginHorizontal: spacing.m, marginTop: spacing.s},
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    padding: spacing.m,
    paddingRight: 44,
    borderRadius: radii.tile,
    backgroundColor: colors.surface1,
  },
  text: {flex: 1, gap: 2},
  close: {position: 'absolute', top: 2, right: 2},
});
