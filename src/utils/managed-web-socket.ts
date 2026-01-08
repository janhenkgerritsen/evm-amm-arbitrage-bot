import { ethers } from 'ethers';
import pino from 'pino';

import { asErrorMessage } from './errors';
import { delay, withTimeout } from './timing';

export type MakeManagedWebsocketDeps = {
  chain: string;
  url: string;
  logger: pino.Logger;
  keepAliveIntervalMs?: number;
  openTimeoutMs?: number;
  probeTimeoutMs?: number;
};

export type ManagedWebSocket = {
  chain: string;
  provider: ethers.WebSocketProvider;
  start(): Promise<void>;
  stop(): Promise<void>;
};

export function makeManagedWebsocket({
  chain,
  url,
  logger,
  keepAliveIntervalMs = 60_000,
  openTimeoutMs = 5_000,
  probeTimeoutMs = 2_000,
}: MakeManagedWebsocketDeps): ManagedWebSocket {
  const provider = new ethers.WebSocketProvider(url);
  let keepAliveTimer: NodeJS.Timeout | null = null;
  let started = false;

  async function start(): Promise<void> {
    if (started) {
      return;
    }

    logger.info(`Starting websocket chain=${chain} url=${url}`);

    await ensureOpenWithTimeout();

    keepAliveTimer = setInterval(async () => {
      if (!(await probe())) {
        handleFatal('Keepalive probe failed');
      }
    }, keepAliveIntervalMs);

    started = true;

    logger.info(`Websocket started chain=${chain}`);
  }

  async function stop(): Promise<void> {
    if (keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }

    provider.removeAllListeners();

    logger.info({ chain }, 'Websocket stopped');
  }

  async function ensureOpenWithTimeout(): Promise<void> {
    const startTime = Date.now();

    while (true) {
      if (await probe()) {
        return;
      }

      if (Date.now() - startTime > openTimeoutMs) {
        handleFatal(`Open timeout after ${openTimeoutMs}ms`);
      }

      await delay(100);
    }
  }

  async function probe(): Promise<boolean> {
    try {
      await withTimeout(provider.send('eth_blockNumber', []), probeTimeoutMs, 'Probe timeout');

      return true;
    } catch (err) {
      logger.info(
        {
          chain,
          url,
          error: asErrorMessage(err),
        },
        'Websocket probe error',
      );

      return false;
    }
  }

  function handleFatal(message: string) {
    logger.info(
      {
        chain,
        url,
        error: message,
      },
      'Websocket fatal error',
    );

    stop();

    process.exit(1);
  }

  return {
    chain,
    provider,
    start,
    stop,
  };
}
