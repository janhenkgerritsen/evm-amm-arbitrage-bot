import { isRecord } from './helpers';

export function asErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }

  if (typeof err === 'string') {
    return err;
  }

  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string') {
      return msg;
    }
  }

  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export function serializeError(e: unknown) {
  const base = {
    message: asErrorMessage(e),
  };

  if (e instanceof Error) {
    return {
      ...base,
      name: e.name,
      stack: e.stack,
    };
  }

  if (isRecord(e)) {
    const out: Record<string, unknown> = { ...base };

    if (typeof e.name === 'string') out.name = e.name;
    if (typeof e.code === 'string' || typeof e.code === 'number') out.code = e.code;
    if (typeof e.reason === 'string') out.reason = e.reason;
    if (typeof e.shortMessage === 'string') out.shortMessage = e.shortMessage;
    if (typeof e.action === 'string') out.action = e.action;
    if ('data' in e) out.data = e.data;
    if ('info' in e) out.info = e.info;

    return out;
  }

  return base;
}
