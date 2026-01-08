import fs from 'fs';
import path from 'path';

import { asRecord } from '../utils/helpers';
import { asInt, optional, required } from './env';

export type RpcProviderConfig = {
  id: string;
  httpUrl: string;
  wsUrl: string;
};

export type RpcConfig = {
  chain: string; // e.g. "avalanche"
  chainId: number;
  providers: RpcProviderConfig[];
  websocket: {
    keepAliveIntervalMs: number;
    openTimeoutMs: number;
    probeTimeoutMs: number;
  };
};

export function getRpcConfig(): RpcConfig {
  const explicitPath = optional('RPC_CONFIG_PATH');
  const autoPath = path.resolve(process.cwd(), 'rpc-config.json');

  if (explicitPath) {
    return readRpcConfigFile(path.resolve(process.cwd(), explicitPath));
  }

  if (fs.existsSync(autoPath)) {
    return readRpcConfigFile(autoPath);
  }

  // Fallback: single-provider mode via env
  const chain = required('RPC_CHAIN');
  const chainId = asInt(required('RPC_CHAIN_ID'), 1);

  const websocket = {
    keepAliveIntervalMs: asInt(optional('WS_KEEPALIVE_MS'), 60_000),
    openTimeoutMs: asInt(optional('WS_OPEN_TIMEOUT_MS'), 5_000),
    probeTimeoutMs: asInt(optional('WS_PROBE_TIMEOUT_MS'), 30_000),
  };

  const httpUrl = required('RPC_HTTP_URL');
  const wsUrl = required('RPC_WS_URL');

  return {
    chain,
    chainId,
    websocket,
    providers: [{ id: 'default', httpUrl, wsUrl }],
  };
}

function readRpcConfigFile(filePath: string): RpcConfig {
  if (!fs.existsSync(filePath)) {
    throw new Error(`RPC config file not found: ${filePath}`);
  }

  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    throw new Error(`Failed to read RPC config file: ${filePath}`);
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(`Invalid JSON in RPC config file: ${filePath}`);
  }

  const root = asRecord(json, 'root', filePath);

  const chain = readRequiredString(root, 'chain', filePath);
  const chainId = readInt(root, 'chainId', 1, filePath);
  const websocket = readWebsocketConfig(root, filePath);
  const providers = readProviders(root, filePath);

  return { chain, chainId, websocket, providers };
}

function readProviders(root: Record<string, unknown>, filePath: string): RpcProviderConfig[] {
  const providersVal = root.providers;

  if (!Array.isArray(providersVal) || providersVal.length === 0) {
    throw new Error(`RPC config file must contain a non-empty "providers" array: ${filePath}`);
  }

  const normalized: RpcProviderConfig[] = providersVal.map((p, idx) => {
    const pr = asRecord(p, `providers[${idx}]`, filePath);

    const id = readRequiredString(pr, 'id', filePath, `providers[${idx}].id`);
    const httpUrl = readRequiredString(pr, 'httpUrl', filePath, `providers[${idx}].httpUrl`);
    const wsUrl = readRequiredString(pr, 'wsUrl', filePath, `providers[${idx}].wsUrl`);

    return { id, httpUrl, wsUrl };
  });

  // Prevent duplicate ids
  const seen = new Set<string>();
  for (const p of normalized) {
    if (seen.has(p.id)) {
      throw new Error(`Duplicate provider id in RPC config: ${p.id} (${filePath})`);
    }
    seen.add(p.id);
  }

  return normalized;
}

function readWebsocketConfig(
  root: Record<string, unknown>,
  filePath: string,
): RpcConfig['websocket'] {
  const wsVal = root.websocket;

  if (wsVal === undefined || wsVal === null) {
    return {
      keepAliveIntervalMs: 60_000,
      openTimeoutMs: 5_000,
      probeTimeoutMs: 30_000,
    };
  }

  const ws = asRecord(wsVal, '"websocket"', filePath);

  return {
    keepAliveIntervalMs: readInt(ws, 'keepAliveIntervalMs', 60_000, filePath),
    openTimeoutMs: readInt(ws, 'openTimeoutMs', 5_000, filePath),
    probeTimeoutMs: readInt(ws, 'probeTimeoutMs', 30_000, filePath),
  };
}

function readRequiredString(
  obj: Record<string, unknown>,
  field: string,
  filePath: string,
  displayName: string = field,
): string {
  const v = obj[field];
  if (typeof v !== 'string' || v.trim() === '') {
    throw new Error(`RPC config "${displayName}" must be a non-empty string (${filePath})`);
  }
  return v.trim();
}

function readInt(
  obj: Record<string, unknown>,
  field: string,
  defaultValue: number,
  filePath: string,
): number {
  const v = obj[field];
  if (v === undefined || v === null) return defaultValue;

  if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v);

  if (typeof v === 'string') {
    const n = Number.parseInt(v.trim(), 10);
    if (Number.isFinite(n)) return n;
  }

  throw new Error(`RPC config "${field}" must be an integer (${filePath})`);
}
