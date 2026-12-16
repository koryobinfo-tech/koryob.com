import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';

const prefix = 'burger.cap.v1.';
export async function readPublic(name, fallback) {
  const result = await Preferences.get({ key: prefix + name });
  if (!result.value) return fallback;
  try { return JSON.parse(result.value); } catch { return fallback; }
}
export async function writePublic(name, value) {
  return Preferences.set({ key: prefix + name, value: JSON.stringify(value) });
}
export async function readPrivate(name) {
  if (Capacitor.isNativePlatform()) return SecureStorage.get(prefix + name);
  const raw = sessionStorage.getItem(prefix + name);
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}
export async function writePrivate(name, value) {
  if (Capacitor.isNativePlatform()) return SecureStorage.set(prefix + name, value);
  sessionStorage.setItem(prefix + name, JSON.stringify(value));
}
export async function removePrivate(name) {
  if (Capacitor.isNativePlatform()) return SecureStorage.remove(prefix + name);
  sessionStorage.removeItem(prefix + name);
}
export function newSecret() {
  const data = new Uint8Array(32);
  crypto.getRandomValues(data);
  return Array.from(data, (x) => x.toString(16).padStart(2, '0')).join('');
}
