/**
 * @file useKeyboardHeight.ts
 * @description Height of the keyboard on screen, 0 when closed. The windows of the app draw
 *   under it (edge to edge): what must stay visible leaves that much room.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {useEffect, useState} from 'react';
import {Keyboard} from 'react-native';

export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return height;
}
