import { CurrencyAmount, TradeType } from '@uniswap/sdk-core';
import { Route, Tick, Trade } from '@uniswap/v3-sdk';
import { ethers } from 'ethers';

import { algebraPoolInterface, getMulticallAddress, MULTICALL_ABI } from '../config';
import { ConcentratedPoolState, Protocol, TickData } from '../types';
import { getToken } from '../utils/tokens';
import { getTopicHashes } from './helpers';
import { applyLog, CustomPool } from './uniswap-v3';

type MakeAlgebraProtocolDeps = {
  executorStepType: number;
};
export function makeAlgebraProtocol({
  executorStepType,
}: MakeAlgebraProtocolDeps): Protocol<ConcentratedPoolState> {
  async function initializeAllPools(
    _blockNumber: number,
    _provider: ethers.Provider,
    _minTvl?: number,
  ): Promise<ConcentratedPoolState[]> {
    // Intentionally not implemented.
    // Algebra is used as a shared implementation primitive (quote/swap mechanics) for other protocols.
    // Pool discovery is owned by the concrete protocol adapter (e.g. BlackholeV3), not by Algebra itself.
    throw new Error(
      'Algebra.initializeAllPools is intentionally not implemented: pool discovery belongs to the concrete protocol adapter.',
    );
  }

  async function initializePool(
    address: string,
    blockNumber: number,
    provider: ethers.Provider,
  ): Promise<ConcentratedPoolState> {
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
        callData: algebraPoolInterface.encodeFunctionData('token0', []),
      },
      {
        target: address,
        allowFailure: false,
        callData: algebraPoolInterface.encodeFunctionData('token1', []),
      },
      {
        target: address,
        allowFailure: false,
        callData: algebraPoolInterface.encodeFunctionData('fee', []),
      },
      {
        target: address,
        allowFailure: false,
        callData: algebraPoolInterface.encodeFunctionData('tickSpacing', []),
      },
      {
        target: address,
        allowFailure: false,
        callData: algebraPoolInterface.encodeFunctionData('globalState', []),
      },
      {
        target: address,
        allowFailure: false,
        callData: algebraPoolInterface.encodeFunctionData('liquidity', []),
      },
    ];

    const results = await multicallContract.aggregate3.staticCall(calls, {
      blockTag: blockNumber,
    });

    const [token0, token1, fee, tickSpacing, state, liquidity] = results.map(
      (result: [boolean, string], index: number) => {
        const selector = calls[index].callData.slice(0, 10);
        return algebraPoolInterface.decodeFunctionResult(selector, result[1]);
      },
    );

    const ticks = await initializeTickData(address, blockNumber, multicallContract, provider);

    return {
      type: 'Concentrated',
      protocol: 'Algebra',
      chain: network.name,
      address,
      token0: await getToken(token0[0], provider),
      token1: await getToken(token1[0], provider),
      topics: getTopicHashes(['Swap', 'Mint', 'Burn'], algebraPoolInterface),
      fee: fee[0],
      tickSpacing: tickSpacing[0],
      sqrtPriceX96: state[0],
      tick: state[1],
      liquidity: liquidity[0],
      ticks,
    };
  }

  /**
   * Algebra tickTree structure (3-level bitmap index):
   *
   * Level 3 (root):
   * - `tickTreeRoot() -> uint32`
   * - Each set bit marks a non-empty "second-layer node". Only indices 0..27 are used (32 bits total).
   *
   * Level 2 (second layer):
   * - `tickTreeSecondLayer(int16 nodeIndex) -> uint256`
   * - Each set bit marks a non-empty *leaf word* (a word in `tickTable`).
   * - Compute the global leaf-word index as: `leafUnsigned = nodeIndex * 256 + bit` (0..6931).
   * - Convert to the signed leaf word position used by `tickTable`: `wordPosition = leafUnsigned - 3466`
   *   so `wordPosition ∈ [-3466, 3465]` (int16).
   *
   * Level 1 (leaves):
   * - `tickTable(int16 wordPosition) -> uint256`
   * - Each bit corresponds to a single initialized tick within that word.
   * - For a set bit `b` (0..255), the absolute tick index is:
   *     `tickIndex = wordPosition * 256 + b`
   *   Only ticks that are multiples of `tickSpacing` are valid.
   *
   * End-to-end enumeration:
   * 1) Read `tickTreeRoot()`.
   * 2) For every set bit in the root, read the corresponding `tickTreeSecondLayer(nodeIndex)`.
   * 3) For every set bit in the second-layer bitmap, compute `wordPosition` and read `tickTable(wordPosition)`.
   * 4) For every set bit in the leaf bitmap, compute `tickIndex` and (optionally) read `ticks(int24)` to obtain
   *    `liquidityGross`/`liquidityNet` and confirm initialization.
   *
   * Notes:
   * - Use signed types when calling: `int16` for `wordPosition/nodeIndex` and `int24` for `tickIndex`.
   * - Use a fixed `blockTag`/`blockNumber` to get a consistent snapshot.
   * - This tree drastically reduces I/O versus scanning all 6,932 leaf words, because only non-empty branches are queried.
   */
  async function initializeTickData(
    address: string,
    blockNumber: number,
    multicallContract: ethers.Contract,
    provider: ethers.Provider,
  ): Promise<Map<number, TickData>> {
    const poolContract = new ethers.Contract(address, algebraPoolInterface, provider);
    const tickTreeRoot = await poolContract.tickTreeRoot({
      blockTag: blockNumber,
    });

    if (tickTreeRoot === 0n) {
      return new Map();
    }

    const rootAsNumber = Number(tickTreeRoot);
    const secondLayerIndices = [];
    for (let i = 0; i < 32; i++) {
      if ((rootAsNumber >>> i) & 1) {
        secondLayerIndices.push(i);
      }
    }

    if (secondLayerIndices.length === 0) {
      return new Map();
    }

    const secondLayerCalls = secondLayerIndices.map((index) => {
      return {
        target: address,
        allowFailure: false,
        callData: algebraPoolInterface.encodeFunctionData('tickTreeSecondLayer', [index]),
      };
    });
    const secondLayerResults = await multicallContract.aggregate3.staticCall(secondLayerCalls, {
      blockTag: blockNumber,
    });
    const secondLayerBitmaps: bigint[] = secondLayerResults.map((result: [boolean, string]) => {
      return algebraPoolInterface.decodeFunctionResult('tickTreeSecondLayer', result[1])[0];
    });

    const wordPositions = [];
    for (let i = 0; i < secondLayerBitmaps.length; i++) {
      const secondLayerIndex = secondLayerIndices[i];
      const bitmap = secondLayerBitmaps[i];

      if (bitmap === 0n) {
        continue;
      }

      for (let bitPosition = 0; bitPosition < 256; bitPosition++) {
        if ((bitmap >> BigInt(bitPosition)) & 1n) {
          const wordPositionUnsigned = secondLayerIndex * 256 + bitPosition;
          wordPositions.push(wordPositionUnsigned - 3466); // signed int16 in [-3466..3465]
        }
      }
    }

    if (wordPositions.length === 0) {
      return new Map();
    }

    const tickTableCalls = wordPositions.map((position) => {
      return {
        target: address,
        allowFailure: false,
        callData: algebraPoolInterface.encodeFunctionData('tickTable', [position]),
      };
    });
    const tickTableResults = await multicallContract.aggregate3.staticCall(tickTableCalls, {
      blockTag: blockNumber,
    });
    const tickTableBitmaps: bigint[] = tickTableResults.map((result: [boolean, string]) => {
      return algebraPoolInterface.decodeFunctionResult('tickTable', result[1])[0];
    });

    const ticks: number[] = [];
    for (let i = 0; i < tickTableBitmaps.length; i++) {
      const bitmap = tickTableBitmaps[i];

      if (bitmap === 0n) {
        continue;
      }

      for (let bitPosition = 0; bitPosition < 256; bitPosition++) {
        if ((bitmap >> BigInt(bitPosition)) & 1n) {
          ticks.push(wordPositions[i] * 256 + bitPosition);
        }
      }
    }
    if (ticks.length === 0) {
      return new Map();
    }

    const tickCalls = ticks.map((tick) => {
      return {
        target: address,
        allowFailure: false,
        callData: algebraPoolInterface.encodeFunctionData('ticks', [tick]),
      };
    });

    const tickResults = await multicallContract.aggregate3.staticCall(tickCalls, {
      blockTag: blockNumber,
    });

    const tickData: TickData[] = tickResults.map((result: [boolean, string], index: number) => {
      const [liquidityGross, liquidityNet] = algebraPoolInterface.decodeFunctionResult(
        'ticks',
        result[1],
      );

      return {
        tick: ticks[index],
        liquidityGross,
        liquidityNet,
      };
    });

    return new Map(tickData.map((td) => [td.tick, td]));
  }

  async function simulateSwap(
    amountIn: bigint,
    token0In: boolean,
    pool: ConcentratedPoolState,
  ): Promise<bigint> {
    if (pool.type !== 'Concentrated') {
      throw new Error(`Can only simulate swaps for Concentrated pools`);
    }

    const ticks = [...pool.ticks.values()]
      .map((tickData) => {
        return new Tick({
          index: tickData.tick,
          liquidityGross: tickData.liquidityGross.toString(),
          liquidityNet: tickData.liquidityNet.toString(),
        });
      })
      .sort((a, b) => a.index - b.index); // Ticks must be sorted to prevent errors from the Uniswap SDK.

    const p = new CustomPool(
      pool.token0,
      pool.token1,
      Number(pool.fee),
      pool.sqrtPriceX96.toString(),
      pool.liquidity.toString(),
      Number(pool.tick),
      ticks,
      Number(pool.tickSpacing),
    );

    const route = new Route(
      [p],
      token0In ? pool.token0 : pool.token1,
      token0In ? pool.token1 : pool.token0,
    );

    const trade = await Trade.fromRoute(
      route,
      CurrencyAmount.fromRawAmount(token0In ? pool.token0 : pool.token1, amountIn.toString()),
      TradeType.EXACT_INPUT,
    );

    return BigInt(trade.outputAmount.quotient.toString());
  }

  async function validatePoolState(
    poolState: ConcentratedPoolState,
    blockNumber: number,
    provider: ethers.Provider,
  ): Promise<boolean> {
    const actualState = await initializePool(poolState.address, blockNumber, provider);

    if (
      poolState.fee !== actualState.fee ||
      poolState.sqrtPriceX96 !== actualState.sqrtPriceX96 ||
      poolState.liquidity !== actualState.liquidity ||
      poolState.tick !== actualState.tick
    ) {
      return false;
    }

    if (poolState.ticks.size !== actualState.ticks.size) {
      return false;
    }

    poolState.ticks.forEach((localTickData, tickNumber) => {
      if (!actualState.ticks.has(tickNumber)) {
        return false;
      }

      const actualTickData = actualState.ticks.get(tickNumber)!;

      if (
        localTickData.liquidityGross !== actualTickData.liquidityGross ||
        localTickData.liquidityNet !== actualTickData.liquidityNet
      ) {
        return false;
      }
    });

    return true;
  }

  return {
    name: 'Algebra',
    executorStepType,
    initializePool,
    initializeAllPools,
    applyLog(poolState: ConcentratedPoolState, log: ethers.Log): boolean {
      return applyLog(poolState, log, algebraPoolInterface);
    },
    simulateSwap,
    validatePoolState,
  };
}
