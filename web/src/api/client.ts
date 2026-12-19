import { LocalApi } from './localBackend';
import { HttpApi } from './httpBackend';
import { allOutbox, enqueueOutbox, removeOutbox } from './queue';
import { ApiError, type AlertCreatePayload, type PasliApi, type ReadingPayload } from './types';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const apiUrl = (env.VITE_API_URL || '').trim();

export const apiMode: 'local' | 'live' = apiUrl ? 'live' : 'local';

export const api: PasliApi = apiUrl
  ? new HttpApi(apiUrl, {
      cognitoClientId: (env.VITE_COGNITO_CLIENT_ID || '').trim() || undefined,
      cognitoRegion: (env.VITE_COGNITO_REGION || '').trim() || undefined,
    })
  : new LocalApi();

export function isNetworkError(err: unknown): boolean {
  return !(err instanceof ApiError);
}

export interface SubmitResult {
  ok: boolean;
  queued: boolean;
  id: string;
  error?: unknown;
}

/** Save a reading; if the network is down, queue it in IndexedDB. */
export async function submitReading(reading: ReadingPayload): Promise<SubmitResult> {
  try {
    await api.saveReading(reading);
    return { ok: true, queued: false, id: reading.id };
  } catch (err) {
    if (isNetworkError(err)) {
      await enqueueOutbox({ kind: 'reading', payload: reading, queuedAt: Date.now() });
      return { ok: true, queued: true, id: reading.id };
    }
    return { ok: false, queued: false, id: reading.id, error: err };
  }
}

/** Raise an alert; if the network is down, queue it (same client-generated id). */
export async function submitAlert(payload: AlertCreatePayload): Promise<SubmitResult> {
  try {
    await api.createAlert(payload);
    return { ok: true, queued: false, id: payload.id };
  } catch (err) {
    if (isNetworkError(err)) {
      await enqueueOutbox({ kind: 'alert', payload, queuedAt: Date.now() });
      return { ok: true, queued: true, id: payload.id };
    }
    return { ok: false, queued: false, id: payload.id, error: err };
  }
}

let flushing = false;

/** Send everything waiting in the outbox. Stops at the first network failure. */
export async function flushOutbox(): Promise<{ sent: number; remaining: number }> {
  if (flushing) return { sent: 0, remaining: (await allOutbox()).length };
  flushing = true;
  let sent = 0;
  const items = await allOutbox();
  for (const item of items) {
    try {
      if (item.kind === 'reading') await api.saveReading(item.payload);
      else await api.createAlert(item.payload);
      await removeOutbox(item.id);
      sent++;
    } catch (err) {
      if (isNetworkError(err)) break; // still offline; keep the rest queued
      // Permanent server rejection (e.g. 4xx): drop it so it does not block the queue.
      await removeOutbox(item.id);
    }
  }
  const remaining = (await allOutbox()).length;
  flushing = false;
  return { sent, remaining };
}

// Flush automatically when the phone comes back online.
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void flushOutbox();
  });
}
