/**
 * @file RadioIcon.tsx
 * @description Start radio icon: the mobile app's artwork, from the shared icon set
 *   (@musonic/icons), so it is the same glyph on every Musonic client.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import { Icon } from '@musonic/icons';

type Props = {size?: number; color?: string};

export function RadioIcon({size = 24, color = '#B3B3B3'}: Props) {
  return <Icon name="radio" size={size} color={color} />;
}
