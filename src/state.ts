import { Mutex } from 'async-mutex';
import { ethers } from 'ethers';

import { getProtocol } from './protocols';
import { ChainState, PoolState, Protocol, TickData } from './types';
import logger from './utils/logger';

export type InitializeStateDeps = {
  provider: ethers.Provider;
  protocols: Protocol<PoolState>[];
  tokenBlacklist?: Set<string>;
  minTvl?: number;
};

export async function initializeState({
  provider,
  protocols,
  tokenBlacklist = new Set(),
  minTvl = 10_000,
}: InitializeStateDeps): Promise<ChainState> {
  const blockNumber = await provider.getBlockNumber();

  const allPools = [];
  for (const protocol of protocols) {
    const pools = await protocol.initializeAllPools(blockNumber, provider, minTvl);

    logger.info(
      `Initialized pools protocol=${protocol.name} poolCount=${pools.length} minTvl=${minTvl}`,
    );

    allPools.push(...pools);
  }

  const poolStates = new Map<string, PoolState>();
  for (const pool of allPools) {
    pool.address = pool.address.toLowerCase();

    if (tokenBlacklist.has(pool.token0.address) || tokenBlacklist.has(pool.token1.address)) {
      continue;
    }

    if (pool.type === 'Concentrated' && pool.ticks.size === 0) {
      logger.info(
        `Skipping concentrated pool without tick data pool=${pool.address} protocol=${pool.protocol}`,
      );
      continue;
    }

    poolStates.set(pool.address, pool);
  }

  const network = await provider.getNetwork();
  const chainState = {
    chain: network.name,
    blockNumber,
    pools: poolStates,
    mutex: new Mutex(),
  };

  return chainState;
}

export async function validateChainState(
  chainState: ChainState,
  provider: ethers.Provider,
): Promise<void> {
  for (const poolState of chainState.pools.values()) {
    const protocol = getProtocol(poolState.protocol);
    const valid = await protocol.validatePoolState(poolState, chainState.blockNumber, provider);

    if (!valid) {
      logger.warn(
        `Invalid pool state detected, reinitializing pool pool=${poolState.address} protocol=${poolState.protocol}`,
      );

      const newPoolState = await protocol.initializePool(
        poolState.address,
        chainState.blockNumber,
        provider,
      );
      newPoolState.address = newPoolState.address.toLowerCase();
      chainState.pools.set(newPoolState.address, newPoolState);
    }
  }
}

export function applyLogs(chainState: ChainState, logs: ethers.Log[]): Set<string> {
  const updatedPools = new Set<string>();

  if (logs.length) {
    logs.sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index);

    for (const log of logs) {
      const poolState = chainState.pools.get(log.address.toLowerCase())!;
      const protocol = getProtocol(poolState.protocol);

      if (protocol.applyLog(poolState, log)) {
        updatedPools.add(poolState.address);
      }
    }
  }

  return updatedPools;
}

export async function cloneChainState(chainState: ChainState): Promise<ChainState> {
  const clonedPools = new Map<string, PoolState>();

  for (const [address, pool] of chainState.pools.entries()) {
    clonedPools.set(address, clonePool(pool));
  }

  return {
    chain: chainState.chain,
    blockNumber: chainState.blockNumber,
    pools: clonedPools,
    mutex: chainState.mutex,
  };
}

export function clonePool(pool: PoolState): PoolState {
  if (pool.type === 'Basic') {
    return {
      ...pool,
      reserve0: pool.reserve0,
      reserve1: pool.reserve1,
      fee: pool.fee,
      stable: pool.stable,
    };
  }

  const clonedTicks = new Map<number, TickData>();
  for (const [tick, tickData] of pool.ticks.entries()) {
    clonedTicks.set(tick, {
      tick: tickData.tick,
      liquidityGross: BigInt(tickData.liquidityGross),
      liquidityNet: BigInt(tickData.liquidityNet),
    });
  }

  return {
    ...pool,
    fee: pool.fee,
    tickSpacing: pool.tickSpacing,
    sqrtPriceX96: pool.sqrtPriceX96,
    tick: pool.tick,
    liquidity: pool.liquidity,
    ticks: clonedTicks,
  };
}
