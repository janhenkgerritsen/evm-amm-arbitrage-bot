import fs from 'fs';

const replacer = (k: string, v: unknown) => (typeof v === 'bigint' ? v.toString() : v);

export function toJSON(data: unknown, space?: string | number) {
  return JSON.stringify(data, replacer, space);
}

export function logToFileAsJson(logFile: string, data: unknown) {
  fs.appendFileSync(logFile, toJSON(data) + '\n');
}
