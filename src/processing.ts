import { ethers } from 'ethers';

type GetLogsResult = null | {
  source: string;
  logs: ethers.Log[];
};

type MakeProcessorDeps = {
  filter: {
    addresses: string[];
    topics: string[];
  };
  providers: Record<string, ethers.Provider>;
  maxBlockRange?: number;
  latestAcceptedBlockCacheTtl?: number;
};

export interface Processor {
  getLogs(fromBlock: number, toBlock: number, winner: string): Promise<GetLogsResult>;
}

export function makeProcessor({
  filter,
  providers,
  maxBlockRange = 10,
  latestAcceptedBlockCacheTtl = 50,
}: MakeProcessorDeps): Processor {
  async function getLogs(
    fromBlock: number,
    toBlock: number,
    winner: string,
  ): Promise<GetLogsResult> {
    const latestAcceptedBlock = await getLatestAcceptedBlock(winner);

    if (latestAcceptedBlock >= toBlock) {
      const logs = await getLogsFromProvider(fromBlock, toBlock, winner);

      return {
        source: winner,
        logs,
      };
    }

    return await getLogsFromFirstProviderThatAcceptsBlock(fromBlock, toBlock);
  }

  async function getLogsFromProvider(
    fromBlock: number,
    toBlock: number,
    providerId: string,
  ): Promise<ethers.Log[]> {
    const provider = providers[providerId];

    if (toBlock < fromBlock) {
      return [];
    }

    const ranges: Array<{ start: number; end: number }> = [];
    for (let start = fromBlock; start <= toBlock; start += maxBlockRange) {
      const end = Math.min(toBlock, start + maxBlockRange - 1);
      ranges.push({ start, end });
    }

    const chunks = await Promise.all(
      ranges.map(({ start, end }) => provider.getLogs(getLogFilter(start, end))),
    );

    return chunks.flat();
  }

  function getLogFilter(fromBlock: number, toBlock?: number): ethers.Filter {
    return {
      fromBlock,
      toBlock: toBlock ?? fromBlock,
      address: filter.addresses,
      // Top level entries match topic0, topic1, etc. These are combined with AND logic.
      // To match topic0, topic1, etc to multiple topics, provide an array.
      topics: [filter.topics],
    };
  }

  const latestAcceptedBlockCache = new Map<
    string,
    { blockNumber: number; timestamp: number; request?: Promise<number> }
  >();

  async function getLatestAcceptedBlock(providerId: string): Promise<number> {
    const cached = latestAcceptedBlockCache.get(providerId);

    if (cached) {
      if (
        Date.now() - cached.timestamp < latestAcceptedBlockCacheTtl &&
        cached.blockNumber !== undefined
      ) {
        return cached.blockNumber;
      }

      if (cached.request) {
        return cached.request;
      }
    }

    const request = providers[providerId]
      .getBlockNumber()
      .then((n) => {
        latestAcceptedBlockCache.set(providerId, {
          blockNumber: n,
          timestamp: Date.now(),
        });

        return n;
      })
      .finally(() => {
        const current = latestAcceptedBlockCache.get(providerId);
        if (current && current.request) {
          delete current.request;
        }
      });

    latestAcceptedBlockCache.set(providerId, {
      blockNumber: cached?.blockNumber ?? -1,
      timestamp: cached?.timestamp ?? 0,
      request,
    });

    return request;
  }

  async function getLogsFromFirstProviderThatAcceptsBlock(
    fromBlock: number,
    toBlock: number,
  ): Promise<GetLogsResult> {
    const ready: string[] = [];

    await Promise.all(
      Object.keys(providers).map(async (providerId) => {
        const latestAcceptedBlock = await getLatestAcceptedBlock(providerId);
        if (latestAcceptedBlock >= toBlock) {
          ready.push(providerId);
        }
      }),
    );

    if (ready.length === 0) {
      return null;
    }

    return Promise.any(
      ready.map(async (providerId) => {
        const logs = await getLogsFromProvider(fromBlock, toBlock, providerId);

        return {
          source: providerId,
          logs,
        };
      }),
    ).catch(() => null);
  }

  return {
    getLogs,
  };
}
