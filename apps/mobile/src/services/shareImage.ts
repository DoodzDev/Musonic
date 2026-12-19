/**
 * @file shareImage.ts
 * @description Shares a drawn view as a 1080 × 1920 image (ADR-038, recap cards): captured
 *   to the app's cache, then handed to Android's share sheet by the native MusonicShare
 *   module (React Native's Share carries only text on Android).
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import type {RefObject} from 'react';
import {NativeModules, Platform, type View} from 'react-native';
import {captureRef} from 'react-native-view-shot';

type ShareModule = {shareImage(path: string, title: string): Promise<boolean>};

const native: ShareModule | undefined = Platform.OS === 'android' ? NativeModules.MusonicShare : undefined;

/** Size of a shared image: 9:16, the size stories use. */
export const SHARE_WIDTH = 1080;
export const SHARE_HEIGHT = 1920;

export const canShareImages = () => !!native;

/** Captures `view` and opens the share sheet; throws when either step fails. */
export async function shareView(view: RefObject<View | null>, title: string): Promise<void> {
  if (!native) throw new Error('Sharing images is not available');
  const path = await captureRef(view, {format: 'png', width: SHARE_WIDTH, height: SHARE_HEIGHT, result: 'tmpfile'});
  await native.shareImage(path, title);
}
