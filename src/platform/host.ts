/*
 * Lapisan perangkat: satu-satunya tempat kode tampilan bertanya "aku jalan di mana".
 *  - demo   : tanpa induk, data hanya di browser (link demo artifact, hosting statis)
 *  - app    : tersambung ke server induk (desktop/localhost, mini server LAN, atau cloud).
 *             Jenis induknya (desktop | lan | cloud) dilaporkan server lewat /api/health.
 */
import { store } from '../db';

export type AppMode = 'demo' | 'app';
export const APP_MODE: AppMode = import.meta.env.VITE_APP_MODE === 'app' ? 'app' : 'demo';

/** Alamat server induk. Default: alamat yang sama dengan halaman (server melayani tampilan sendiri). */
export function serverUrl(): string {
  return (store.get('apotek.server') || import.meta.env.VITE_SERVER_URL || (typeof location !== 'undefined' && location.protocol.startsWith('http') ? location.origin : '')).replace(/\/$/, '');
}

/** Jembatan aplikasi desktop (desktop/preload.cjs). null di browser biasa. */
export type DesktopBridge = {
  isDesktop: true;
  version: string;
  listPrinters(): Promise<{ name: string; isDefault: boolean }[]>;
  printHtml(html: string, opts: { deviceName?: string; widthMm?: number }): Promise<{ ok: boolean; error?: string }>;
  saveBackup(): Promise<{ ok: boolean; file?: string; error?: string }>;
  openDataFolder(): Promise<void>;
  getAllowLan(): Promise<boolean>;
  setAllowLan(v: boolean): Promise<{ ok: boolean; error?: string }>;
};
export const desktop: DesktopBridge | null = (globalThis as any).apotekDesktop ?? null;

export type ServerKind = 'desktop' | 'lan' | 'cloud';
export const session = {
  get token() { return store.get('apotek.token'); },
  set token(v: string | null) { v ? store.set('apotek.token', v) : store.del('apotek.token'); },
  get storeId() { return store.get('apotek.storeId'); },
  set storeId(v: string | null) { v ? store.set('apotek.storeId', v) : store.del('apotek.storeId'); },
  get seq() { return Number(store.get('apotek.seq') || 0); },
  set seq(v: number) { store.set('apotek.seq', String(v)); },
};
