import { CurrencyAmount } from '@uniswap/sdk-core';
import { Pair } from '@uniswap/v2-sdk';
import { ethers } from 'ethers';

import { getMulticallAddress, MULTICALL_ABI, uniswapV2PoolInterface } from '../config';
import { BasicPoolState, PoolState, Protocol } from '../types';
import { getToken } from '../utils/tokens';
import { getTopicHashes } from './helpers';

export function makeUniswapV2Protocol(): Protocol<BasicPoolState> {
  async function initializeAllPools(
    _blockNumber: number,
    _provider: ethers.Provider,
  ): Promise<BasicPoolState[]> {
    // Intentionally not implemented.
    // This bot does not use bulk pool discovery for UniswapV2.
    // The protocol adapter is kept as a base for future chains/protocols.
    throw new Error(
      'UniswapV2.initializeAllPools is intentionally not implemented in this project setup.',
    );
  }

  async function initializePool(
    address: string,
    blockNumber: number,
    provider: ethers.Provider,
  ): Promise<BasicPoolState> {
    const network = await provider.getNetwork();

    const multicallContract = new ethers.Contract(
      getMulticallAddress(network.name),
      MULTICALL_ABI,
      provider,
    );

    const calls = [
      {
        target: address,
        allowFailure: false,
        callData: uniswapV2PoolInterface.encodeFunctionData('getReserves', []),
      },
      {
        target: address,
        allowFailure: false,
        callData: uniswapV2PoolInterface.encodeFunctionData('token0', []),
      },
      {
        target: address,
        allowFailure: false,
        callData: uniswapV2PoolInterface.encodeFunctionData('token1', []),
      },
    ];

    const results = await multicallContract.aggregate3.staticCall(calls, {
      blockTag: blockNumber,
    });

    const [reserves, token0, token1] = results.map((result: [boolean, string], index: number) => {
      const selector = calls[index].callData.slice(0, 10);
      return uniswapV2PoolInterface.decodeFunctionResult(selector, result[1]);
    });

    return {
      type: 'Basic',
      protocol: 'UniswapV2',
      chain: network.name,
      address,
      token0: await getToken(token0[0], provider),
      token1: await getToken(token1[0], provider),
      topics: getTopicHashes('Sync', uniswapV2PoolInterface),
      reserve0: reserves[0],
      reserve1: reserves[1],
    };
  }

  function applyLog(poolState: BasicPoolState, log: ethers.Log): boolean {
    const parsed = uniswapV2PoolInterface.parseLog(log);

    if (parsed !== null && parsed.name === 'Sync') {
      poolState.reserve0 = parsed.args[0];
      poolState.reserve1 = parsed.args[1];
      return true;
    }

    return false;
  }

  async function simulateSwap(
    amountIn: bigint,
    token0In: boolean,
    pool: PoolState,
  ): Promise<bigint> {
    if (pool.type !== 'Basic') {
      throw new Error(`Can only simulate swaps for Basic pools`);
    }

    const pair = new Pair(
      CurrencyAmount.fromRawAmount(pool.token0, pool.reserve0.toString()),
      CurrencyAmount.fromRawAmount(pool.token1, pool.reserve1.toString()),
    );

    const [outputAmount] = pair.getOutputAmount(
      CurrencyAmount.fromRawAmount(token0In ? pool.token0 : pool.token1, amountIn.toString()),
    );

    return BigInt(outputAmount.quotient.toString());
  }

  async function validatePoolState(
    poolState: BasicPoolState,
    blockNumber: number,
    provider: ethers.Provider,
  ): Promise<boolean> {
    const actualState = await initializePool(poolState.address, blockNumber, provider);

    return (
      poolState.reserve0 === actualState.reserve0 && poolState.reserve1 === actualState.reserve1
    );
  }

  return {
    name: 'UniswapV2',
    executorStepType: 0,

    initializePool,
    initializeAllPools,
    applyLog,
    simulateSwap,
    validatePoolState,
  };
}
