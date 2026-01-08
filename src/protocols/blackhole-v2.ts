import { ethers } from 'ethers';

import { blackholeV2PoolFactoryInterface, blackholeV2PoolInterface } from '../config';
import { BasicPoolState, Protocol } from '../types';
import { makeSolidlyProtocol } from './solidly';

export function makeBlackholeV2Protocol(): Protocol<BasicPoolState> {
  const solidly = makeSolidlyProtocol({
    protocolName: 'BlackholeV2',
    executorStepType: 2,
    poolInterface: blackholeV2PoolInterface,
    poolFactoryAddress: '0xfE926062Fb99CA5653080d6C14fE945Ad68c265C',
    poolFactoryInterface: blackholeV2PoolFactoryInterface,
    poolFactoryFeeMethod: 'getFee',
  });

  async function initializeAllPools(
    blockNumber: number,
    provider: ethers.Provider,
    minTvl?: number,
  ): Promise<BasicPoolState[]> {
    const pools = await solidly.initializeAllPools(blockNumber, provider);

    if (minTvl === undefined) {
      return pools;
    }

    // Calculate TVL for Blackhole V2 pools and drop pools below minimum TVL threshold.
    // This must be done here, because Blackhole does not publishes a file with V2 pool TVLs.
    const tokenPrices = await getBlackholeTokenPrices();

    return pools.filter((pool) => {
      const { token0, token1 } = pool;
      const token0Price = tokenPrices.get(token0.address.toLowerCase());
      const token1Price = tokenPrices.get(token1.address.toLowerCase());

      if (!token0Price || !token1Price) {
        return false;
      }

      const token0Decimals = BigInt(token0.decimals);
      const token1Decimals = BigInt(token1.decimals);
      const token0Value = Number(pool.reserve0 / 10n ** token0Decimals) * token0Price;
      const token1Value = Number(pool.reserve1 / 10n ** token1Decimals) * token1Price;
      const tvl = token0Value + token1Value;

      return tvl >= minTvl;
    });
  }

  return {
    ...solidly,
    initializeAllPools,
  };
}

export async function getBlackholeTokenPrices(): Promise<Map<string, number>> {
  const response = await fetch('https://resources.blackhole.xyz/token-details.json');

  if (!response.ok) {
    throw new Error('Could not load Blackhole token details JSON while initializing pools.');
  }

  const tokenDetails = await response.json();
  const tokenPrices: Map<string, number> = new Map();

  for (const tokenAddress in tokenDetails) {
    tokenPrices.set(tokenAddress.toLowerCase(), tokenDetails[tokenAddress]['usd_pricing']);
  }

  return tokenPrices;
}
