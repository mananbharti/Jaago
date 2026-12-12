import type { Platform } from './types';
import { WebPlatform } from './web';
import { DesktopPlatform } from './desktop';
import { AndroidPlatform } from './android';

function detect(): Platform {
  const w = window as any;
  if (w.__TAURI_INTERNALS__) return new DesktopPlatform();
  if (w.Capacitor?.isNativePlatform?.() && w.Capacitor.getPlatform?.() === 'android') return new AndroidPlatform();
  return new WebPlatform();
}

export const platform: Platform = detect();
export type { Platform, NativeRing, DesktopSettings, SystemCheck } from './types';
