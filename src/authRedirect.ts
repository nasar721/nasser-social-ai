import { Capacitor } from '@capacitor/core';

export const ANDROID_AUTH_CALLBACK_URL =
  'com.nasar721.nassersocialai://auth/callback';

export function getAuthRedirectUrl(): string {
  if (Capacitor.isNativePlatform()) return ANDROID_AUTH_CALLBACK_URL;
  const configured = import.meta.env.VITE_AUTH_REDIRECT_URL?.trim();
  return configured || `${window.location.origin}/`;
}
