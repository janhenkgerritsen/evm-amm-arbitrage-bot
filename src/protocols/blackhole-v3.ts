import { ethers } from 'ethers';

import { blackholeV3PoolFactoryInterface } from '../config';
import { ConcentratedPoolState, Protocol } from '../types';
import { makeAlgebraProtocol } from './algebra';
import { getPoolAddresses, initializePools } from './helpers';

const POOL_FACTORY_ADDRESS = '0x512eb749541B7cf294be882D636218c84a5e9E5F';

export function makeBlackholeV3Protocol(): Protocol<ConcentratedPoolState> {
  const algebra = makeAlgebraProtocol({
    executorStepType: 3,
  });

  async function initializeAllPools(
    blockNumber: number,
    provider: ethers.Provider,
    minTvl?: number,
  ): Promise<ConcentratedPoolState[]> {
    const poolAddresses = await getPoolAddresses(
      POOL_FACTORY_ADDRESS,
      blackholeV3PoolFactoryInterface,
      provider,
    );

    return initializePools(
      poolAddresses,
      initializePool,
      blockNumber,
      provider,
      await getPoolBlacklist(minTvl ?? 0),
    );
  }

  async function initializePool(
    address: string,
    blockNumber: number,
    provider: ethers.Provider,
  ): Promise<ConcentratedPoolState> {
    const poolState = (await algebra.initializePool(
      address,
      blockNumber,
      provider,
    )) as ConcentratedPoolState;
    poolState.protocol = 'BlackholeV3';
    return poolState;
  }

  return {
    ...algebra,
    name: 'BlackholeV3',
    executorStepType: 3,
    initializePool,
    initializeAllPools,
  };
}

async function getPoolBlacklist(minTvl: number): Promise<Set<string>> {
  if (minTvl <= 0) {
    return new Set();
  }

  const response = await fetch('https://resources.blackhole.xyz/cl-pools-list/cl-pools.json');

  if (!response.ok) {
    throw new Error('Could not load Blackhole CL pools JSON.');
  }

  const { pools } = await response.json();
  const blacklist = new Set<string>();
  for (const pool of pools) {
    if (pool.totalValueLockedUSD <= minTvl) {
      blacklist.add(pool.id.toLowerCase());
    }
  }

  return blacklist;
}
