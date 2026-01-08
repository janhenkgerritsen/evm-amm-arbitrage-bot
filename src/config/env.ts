export function required(name: string): string {
  const v = process.env[name];
  if (v === undefined || v.trim() === '') {
    throw new Error(`Missing env var: ${name}`);
  }
  return v.trim();
}

export function optional(name: string): string | undefined {
  const v = process.env[name];
  if (v === undefined) return undefined;
  const t = v.trim();
  return t === '' ? undefined : t;
}

export function asBool(v: string | undefined, defaultValue = false): boolean {
  if (v === undefined) return defaultValue;

  const s = v.trim().toLowerCase();
  if (['true', '1', 'yes', 'y', 'on'].includes(s)) return true;
  if (['false', '0', 'no', 'n', 'off'].includes(s)) return false;

  throw new Error(`Invalid boolean env value: "${v}"`);
}

export function asInt(v: string | undefined, defaultValue: number): number {
  if (v === undefined) return defaultValue;
  const n = Number.parseInt(v.trim(), 10);
  if (!Number.isFinite(n)) throw new Error(`Invalid integer env value: "${v}"`);
  return n;
}
