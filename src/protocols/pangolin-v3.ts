import { ethers } from 'ethers';

import { pangolinV3PoolInterface } from '../config';
import { ConcentratedPoolState, Protocol } from '../types';
import { getTopicHashes, initializePools } from './helpers';
import { getDefaultConfig, makeUniswapV3Protocol } from './uniswap-v3';

export const PANGOLIN_V3_QUOTER_ADDRESS = '0xA86522CCc412dBC4FA10991900FE46De95983822';

export function makePangolinV3Protocol(): Protocol<ConcentratedPoolState> {
  const config = getDefaultConfig();
  config.poolInterface = pangolinV3PoolInterface;
  const uniswapV3 = makeUniswapV3Protocol(config);

  async function initializeAllPools(
    blockNumber: number,
    provider: ethers.Provider,
    minTvl?: number,
  ): Promise<ConcentratedPoolState[]> {
    const pools = await getPangolinV3Pools(minTvl ?? 0);
    const poolAddresses = pools.map((p) => p.id);

    return initializePools(poolAddresses, initializePool, blockNumber, provider);
  }

  async function initializePool(
    address: string,
    blockNumber: number,
    provider: ethers.Provider,
  ): Promise<ConcentratedPoolState> {
    const poolContract = new ethers.Contract(address, pangolinV3PoolInterface, provider);
    const initialFee = await poolContract.initialFee({ blockTag: blockNumber });

    const poolState = (await uniswapV3.initializePool(
      address,
      blockNumber,
      provider,
    )) as ConcentratedPoolState;
    poolState.topics.push(...getTopicHashes('SetFee', pangolinV3PoolInterface));

    return {
      ...poolState,
      protocol: 'PangolinV3',
      initialFee,
    };
  }

  return {
    ...uniswapV3,
    name: 'PangolinV3',
    executorStepType: 6,
    initializePool,
    initializeAllPools,
    applyLog(poolState, log) {
      const parsed = pangolinV3PoolInterface.parseLog(log);

      if (parsed && parsed.name === 'SetFee') {
        poolState.fee = parsed.args.fee;
      } else {
        return false;
      }

      return uniswapV3.applyLog(poolState, log);
    },
  };
}

type PangolinV3Pool = {
  id: string;
  totalValueLockedUSD: string; // GraphQL BigDecimal komt meestal als string terug
};

type PangolinV3PoolsResponse = {
  data: {
    pools: PangolinV3Pool[];
  };
};

export async function getPangolinV3Pools(minTvl: number): Promise<PangolinV3Pool[]> {
  const query = `
    query PangolinV3Pools($minTvl: BigDecimal!, $first: Int!, $skip: Int!) {
      pools(
        first: $first,
        skip: $skip,
        orderBy: totalValueLockedUSD,
        orderDirection: desc,
        where: { totalValueLockedUSD_gt: $minTvl }
      ) {
        id
        totalValueLockedUSD
      }
    }
  `;

  const variables = {
    minTvl,
    first: 1000,
    skip: 0,
  };

  const response = await fetch(
    'https://gateway.thegraph.com/api/75b4f1fede4d0682187dd6a95a6212eb/subgraphs/id/Fz7s5upsgHoM1mv3bxHMZkiAT6xtFXUyp5YXmHX5tq35',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
    },
  );

  const json = (await response.json()) as PangolinV3PoolsResponse;

  return json.data.pools;
}
