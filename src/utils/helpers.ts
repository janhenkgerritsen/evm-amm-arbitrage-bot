export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function asRecord(value: unknown, what: string, filePath: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`RPC config ${what} must be an object (${filePath})`);
  }
  return value;
}
