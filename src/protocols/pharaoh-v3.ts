import { ethers } from 'ethers';

import { pharaohV3PoolInterface } from '../config';
import { ConcentratedPoolState, Protocol } from '../types';
import { getPharaohPairs, getTopicHashes, initializePools } from './helpers';
import { getDefaultConfig, makeUniswapV3Protocol } from './uniswap-v3';

export const PHARAOH_V3_QUOTER_V1_ADDRESS = '0xAAAbFD1E45Cc93d16c2751645e50F2594bE12680';

export function makePharaohV3Protocol(): Protocol<ConcentratedPoolState> {
  const config = getDefaultConfig();
  config.poolInterface = pharaohV3PoolInterface;
  const uniswapV3 = makeUniswapV3Protocol(config);

  async function initializeAllPools(
    blockNumber: number,
    provider: ethers.Provider,
    minTvl?: number,
  ): Promise<ConcentratedPoolState[]> {
    const pairs = await getPharaohPairs();
    const concentratedPairs = pairs
      .filter(
        (p) => p.tickSpacing !== undefined && p.feeTier !== undefined && p.tvl > (minTvl ?? 0),
      )
      .map((p) => p.id);

    return initializePools(concentratedPairs, initializePool, blockNumber, provider);
  }

  async function initializePool(
    address: string,
    blockNumber: number,
    provider: ethers.Provider,
  ): Promise<ConcentratedPoolState> {
    const poolContract = new ethers.Contract(address, pharaohV3PoolInterface, provider);
    const currentFee = await poolContract.currentFee({ blockTag: blockNumber });

    const poolState = (await uniswapV3.initializePool(
      address,
      blockNumber,
      provider,
    )) as ConcentratedPoolState;
    poolState.topics.push(...getTopicHashes('FeeAdjustment', pharaohV3PoolInterface));

    return {
      ...poolState,
      protocol: 'PharaohV3',
      currentFee,
    };
  }

  async function validatePoolState(
    poolState: ConcentratedPoolState,
    blockNumber: number,
    provider: ethers.Provider,
  ): Promise<boolean> {
    const poolContract = new ethers.Contract(poolState.address, pharaohV3PoolInterface, provider);
    const currentFee = await poolContract.currentFee({ blockTag: blockNumber });

    if (poolState.currentFee !== currentFee) {
      return false;
    }

    return uniswapV3.validatePoolState(poolState, blockNumber, provider);
  }

  return {
    ...uniswapV3,
    name: 'PharaohV3',
    executorStepType: 5,
    initializePool,
    initializeAllPools,
    applyLog(poolState, log) {
      const parsed = pharaohV3PoolInterface.parseLog(log);

      if (parsed && parsed.name === 'FeeAdjustment') {
        poolState.currentFee = parsed.args.newFee;
      } else {
        return false;
      }

      return uniswapV3.applyLog(poolState, log);
    },
    validatePoolState,
  };
}
