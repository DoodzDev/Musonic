/**
 * @file TextField.tsx
 * @description Labelled text input of the Design v2 forms (server setup,
 *   Musonic API settings): footnote label above a filled, rounded field, with
 *   an optional button at its end (e.g. show the password).
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */
import React, {forwardRef, type ReactNode} from 'react';
import {StyleSheet, TextInput, View, type TextInputProps} from 'react-native';
import Text from './Text';
import {colors, radii, typography} from '../../theme';

const TextField = forwardRef<TextInput, TextInputProps & {label: string; trailing?: ReactNode}>(function TextField({label, trailing, ...input}, ref) {
  return (
    <View style={styles.field}>
      <Text variant="footnote" color="textSecondary" style={styles.label}>{label}</Text>
      <View style={styles.box}>
        <TextInput
          ref={ref}
          {...input}
          placeholderTextColor={colors.textSecondary}
          selectionColor={colors.accent}
          style={styles.input}
        />
        {trailing}
      </View>
    </View>
  );
});

export default TextField;

const styles = StyleSheet.create({
  field: {gap: 6},
  label: {paddingHorizontal: 4},
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radii.tile,
    backgroundColor: colors.fill,
  },
  input: {
    flex: 1,
    height: 48,
    paddingHorizontal: 14,
    color: colors.textPrimary,
    fontSize: typography.body.fontSize,
    letterSpacing: typography.body.letterSpacing,
  },
});
