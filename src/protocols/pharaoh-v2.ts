import { ethers } from 'ethers';

import { pharaohV2PoolFactoryInterface, pharaohV2PoolInterface } from '../config';
import { BasicPoolState, Protocol } from '../types';
import { getPharaohPairs, initializePools } from './helpers';
import { makeSolidlyProtocol } from './solidly';

export function makePharaohV2Protocol(): Protocol<BasicPoolState> {
  const solidly = makeSolidlyProtocol({
    protocolName: 'PharaohV2',
    executorStepType: 4,
    poolInterface: pharaohV2PoolInterface,
    poolFactoryAddress: '0xAAA16c016BF556fcD620328f0759252E29b1AB57',
    poolFactoryInterface: pharaohV2PoolFactoryInterface,
    poolFactoryFeeMethod: 'pairFee',
  });

  async function initializeAllPools(
    blockNumber: number,
    provider: ethers.Provider,
    minTvl?: number,
  ): Promise<BasicPoolState[]> {
    const pairs = await getPharaohPairs();
    const pairAddresses = pairs
      .filter(
        (p) => p.tickSpacing === undefined && p.feeTier === undefined && p.tvl > (minTvl ?? 0),
      )
      .map((p) => p.id);

    return initializePools<BasicPoolState>(
      pairAddresses,
      solidly.initializePool,
      blockNumber,
      provider,
    );
  }

  return {
    ...solidly,
    initializeAllPools,
  };
}
