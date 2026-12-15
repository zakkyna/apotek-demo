import { serverUrl, session } from './host';

export class ApiError extends Error {
  constructor(msg: string, public status: number, public code?: string, public detail?: any) { super(msg); }
}

/** Panggilan ke server induk dengan batas waktu. Melempar ApiError (status 0 = tidak terjangkau). */
export async function api<T = any>(path: string, opts: { method?: string; body?: any; timeoutMs?: number; auth?: boolean } = {}): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 15000);
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.auth !== false && session.token) headers.authorization = 'Bearer ' + session.token;
  let res: Response;
  try {
    res = await fetch(serverUrl() + path, { method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'), headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, signal: ctrl.signal });
  } catch (e: any) {
    throw new ApiError(e?.name === 'AbortError' ? 'Server tidak menjawab.' : 'Server tidak terjangkau.', 0);
  } finally { clearTimeout(t); }
  let data: any = null;
  try { data = await res.json(); } catch { /* bukan JSON */ }
  if (!res.ok) throw new ApiError(data?.error || `Server menjawab ${res.status}`, res.status, data?.code, data?.detail);
  return data as T;
}

export type Health = { ok: boolean; mode: 'desktop' | 'lan' | 'cloud' | 'demo'; version: string; schema: number; licensed: boolean; empty: boolean; seq: number; storeId: string };
export type LicenseStatus = { ok: boolean; reason: string | null; message: string | null; device: string | null; license: any; notRequired?: boolean };
