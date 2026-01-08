import { BigintIsh, CurrencyAmount, Token, TradeType } from '@uniswap/sdk-core';
import {
  FeeAmount,
  Pool,
  Route,
  Tick,
  TickConstructorArgs,
  TickDataProvider,
  TickListDataProvider,
  Trade,
} from '@uniswap/v3-sdk';
import { ethers } from 'ethers';

import { getMulticallAddress, MULTICALL_ABI, uniswapV3PoolInterface } from '../config';
import { ConcentratedPoolState, Protocol, TickData } from '../types';
import logger from '../utils/logger';
import { getToken } from '../utils/tokens';
import { getTopicHashes, initializePools } from './helpers';

interface UniswapV3Config {
  poolInterface: ethers.Interface;
  stateFunction: string;
  tickBitmapFunction: string;

  compressTick(tick: number, tickSpacing: number): number;
  uncompressTick(compressed: number, tickSpacing: number): number;
  wordPosition(tick: number, tickSpacing: number): number;
  tickNumbersAtWordBoundaries(
    tick: number,
    tickSpacing: number,
  ): { tickNumberAtWordStart: number; tickNumberAtWordEnd: number };
}

export function makeUniswapV3Protocol(
  config: UniswapV3Config = getDefaultConfig(),
): Protocol<ConcentratedPoolState> {
  async function initializeAllPools(
    blockNumber: number,
    provider: ethers.Provider,
  ): Promise<ConcentratedPoolState[]> {
    const poolAddresses = [
      '0xfAe3f424a0a47706811521E3ee268f00cFb5c45E', // WAVAX/USDC
      '0x7b602f98D71715916E7c963f51bfEbC754aDE2d0', // WETH/WAVAX
      '0x2E587b9E7aA638d7EB7DB5fe7447513bC4D0D28B', // BTC.b/USDC
      '0x804226cA4EDb38e7eF56D16d16E92dc3223347A0', // USDT/USDC
      '0x27b571f3e7f7827b13d927d2D59244e3e58A7D1A', // USDT/WAVAX
    ];

    return initializePools(poolAddresses, initializePool, blockNumber, provider);
  }

  async function initializePool(
    address: string,
    blockNumber: number,
    provider: ethers.Provider,
  ): Promise<ConcentratedPoolState> {
    const { poolInterface, stateFunction } = config;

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
        callData: poolInterface.encodeFunctionData('token0', []),
      },
      {
        target: address,
        allowFailure: false,
        callData: poolInterface.encodeFunctionData('token1', []),
      },
      {
        target: address,
        allowFailure: false,
        callData: poolInterface.encodeFunctionData('fee', []),
      },
      {
        target: address,
        allowFailure: false,
        callData: poolInterface.encodeFunctionData('tickSpacing', []),
      },
      {
        target: address,
        allowFailure: false,
        callData: poolInterface.encodeFunctionData(stateFunction, []),
      },
      {
        target: address,
        allowFailure: false,
        callData: poolInterface.encodeFunctionData('liquidity', []),
      },
    ];

    const results = await multicallContract.aggregate3.staticCall(calls, {
      blockTag: blockNumber,
    });

    const [token0, token1, fee, tickSpacing, state, liquidity] = results.map(
      (result: [boolean, string], index: number) => {
        const selector = calls[index].callData.slice(0, 10);
        return poolInterface.decodeFunctionResult(selector, result[1]);
      },
    );

    const [sqrtPriceX96, tick] = state;
    const ticks = await initializeTickData(
      address,
      Number(tick),
      Number(tickSpacing[0]),
      blockNumber,
      multicallContract,
    );

    return {
      type: 'Concentrated',
      protocol: 'UniswapV3',
      chain: network.name,
      address,
      token0: await getToken(token0[0], provider),
      token1: await getToken(token1[0], provider),
      topics: getTopicHashes(['Swap', 'Mint', 'Burn'], poolInterface),
      fee: fee[0],
      tickSpacing: tickSpacing[0],
      sqrtPriceX96,
      tick,
      liquidity: liquidity[0],
      ticks,
    };
  }

  // Only loads the tick data around the current word position.
  // Retrieving all tick data for an Uniswap V3 pool is an expensive operation,
  // as it can be around 7k requests if the tickSpacing is 1.
  // This is too much for multicall to handle, because a batch of 500 request
  // can take up to 10 seconds. It is possible to optimize this by directly
  // reading the tick bitmaps from storage to lower overhead,
  // but that is not a trivial implementation.
  async function initializeTickData(
    address: string,
    tick: number,
    tickSpacing: number,
    blockNumber: number,
    multicallContract: ethers.Contract,
  ): Promise<Map<number, TickData>> {
    const { poolInterface, uncompressTick, wordPosition, tickBitmapFunction } = config;
    const currentWord = wordPosition(tick, tickSpacing);

    // Retrieve the tick bitmaps for the current word position
    // and the positionsAround word positions directly before and after it.
    const positionsAround = 2;
    const wordPositions = Array.from(
      { length: positionsAround * 2 + 1 },
      (_, i) => currentWord + i - positionsAround,
    );

    const tickBitmapCalls = wordPositions.map((wordPosition) => ({
      target: address,
      allowFailure: false,
      callData: poolInterface.encodeFunctionData(tickBitmapFunction, [wordPosition]),
    }));

    const tickBitmapResults = await multicallContract.aggregate3.staticCall(tickBitmapCalls, {
      blockTag: blockNumber,
    });
    const tickBitmaps: bigint[] = tickBitmapResults.map((result: [boolean, string]) => {
      return poolInterface.decodeFunctionResult(tickBitmapFunction, result[1])[0];
    });

    // Each bit in a tickBitmap indicates if a tick is initialized or not.
    const initializedTicks = tickBitmaps.flatMap((tickBitmap, index) => {
      const wordPosition = wordPositions[index];

      const ticks = [];
      for (let i = 0; i < 256; i++) {
        // The operation number >> i shifts all bits i positions to the right,
        // so that the bit at position i will become the least significant bit.
        // If you do a bitwise AND comparison with the number 1,
        // where only the least significant bit is 1 and all other bits are 0,
        // you will get 1 as a result if the bit is set and otherwise 0.
        if ((tickBitmap >> BigInt(i)) & 1n) {
          const tickIndex = wordPosition * 256 + i;
          ticks.push(tickIndex);
        }
      }

      return ticks.map((t) => uncompressTick(t, tickSpacing));
    });

    const calls = initializedTicks.map((initializedTick) => ({
      target: address,
      allowFailure: false,
      callData: poolInterface.encodeFunctionData('ticks', [initializedTick]),
    }));

    const results = await multicallContract.aggregate3.staticCall(calls, {
      blockTag: blockNumber,
    });
    const tickData = results.map((result: [boolean, string], index: number) => {
      const [liquidityGross, liquidityNet] = poolInterface.decodeFunctionResult('ticks', result[1]);

      return [
        initializedTicks[index],
        {
          tick: initializedTicks[index],
          liquidityGross,
          liquidityNet,
        },
      ];
    });

    return new Map<number, TickData>(tickData);
  }

  function getTickDataProvider(ticks: Map<number, TickData>): TickDataProvider {
    const { tickNumbersAtWordBoundaries } = config;

    return {
      // Returns liquidityNet for a given tick.
      // If the tick is not initialized in this provider, liquidityNet = 0.
      getTick: async function (tick: number): Promise<{ liquidityNet: BigintIsh }> {
        return {
          liquidityNet: ticks.get(tick)?.liquidityNet.toString() ?? '0',
        };
      },

      // Finds the next initialized tick within the same 256-tick word.
      // Mirrors the on-chain tickBitmap traversal logic.
      nextInitializedTickWithinOneWord: async function (
        tick: number,
        lte: boolean,
        tickSpacing: number,
      ): Promise<[number, boolean]> {
        const { tickNumberAtWordStart, tickNumberAtWordEnd } = tickNumbersAtWordBoundaries(
          tick,
          tickSpacing,
        );

        const ticksInCurrentWord = Array.from(ticks.keys())
          .filter(
            (tickNumber) =>
              tickNumber >= tickNumberAtWordStart && tickNumber <= tickNumberAtWordEnd,
          )
          .sort((a, b) => a - b);

        if (ticksInCurrentWord.length === 0) {
          return [
            lte ? tickNumberAtWordStart - tickSpacing : tickNumberAtWordEnd + tickSpacing,
            false,
          ];
        }

        if (lte) {
          // Find the largest initialized tick ≤ current tick.
          const ticksBefore = ticksInCurrentWord.filter((t) => t <= tick);
          if (ticksBefore.length > 0) {
            return [ticksBefore[ticksBefore.length - 1], true];
          }

          return [tickNumberAtWordStart - tickSpacing, false];
        } else {
          // Find the smallest initialized tick > current tick.
          const ticksAfter = ticksInCurrentWord.filter((t) => t > tick);
          if (ticksAfter.length > 0) {
            return [ticksAfter[0], true];
          }

          return [tickNumberAtWordEnd + tickSpacing, false];
        }
      },
    };
  }

  async function simulateSwap(
    amountIn: bigint,
    token0In: boolean,
    pool: ConcentratedPoolState,
  ): Promise<bigint> {
    if (pool.type !== 'Concentrated') {
      throw new Error(`Can only simulate swaps for Concentrated pools`);
    }

    // Handles fees for protocols with dynamic fees, like Pharaoh V3
    const fee = pool.currentFee !== undefined ? pool.currentFee : pool.fee;

    const p = new CustomPool(
      pool.token0,
      pool.token1,
      Number(fee),
      pool.sqrtPriceX96.toString(),
      pool.liquidity.toString(),
      Number(pool.tick),
      getTickDataProvider(pool.ticks),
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

    // Check if the tick data is valid.
    // Only check the tickData that intersects between the poolState and actualState,
    // to prevent issues where ticks from other words are initialized in actualState.
    poolState.ticks.forEach((localTickData, tickNumber) => {
      if (actualState.ticks.has(tickNumber)) {
        const actualTickData = actualState.ticks.get(tickNumber)!;

        if (
          localTickData.liquidityGross !== actualTickData.liquidityGross ||
          localTickData.liquidityNet !== actualTickData.liquidityNet
        ) {
          return false;
        }
      }
    });

    // Check if price changes caused the current tick to cross a word boundary.
    // If so, reinitialize the pool to ensure there is enough local tick data available around the current price.
    const { wordPosition } = config;
    const currentWord = wordPosition(Number(poolState.tick), Number(poolState.tickSpacing));

    const poolContract = new ethers.Contract(poolState.address, config.poolInterface, provider);
    const [, newTick] = await poolContract[config.stateFunction]();
    const newWord = wordPosition(Number(newTick), Number(poolState.tickSpacing));

    if (currentWord !== newWord) {
      logger.info(
        `Detected word position change, invalidating pool to force reinitialization chain=${poolState.chain} pool=${poolState.address} protocol=${poolState.protocol}`,
      );
      return false;
    }

    return true;
  }

  return {
    name: 'UniswapV3',
    executorStepType: 1,
    initializePool,
    initializeAllPools,
    applyLog(poolState: ConcentratedPoolState, log: ethers.Log): boolean {
      return applyLog(poolState, log, config.poolInterface);
    },
    simulateSwap,
    validatePoolState,
  };
}

export function getDefaultConfig(): UniswapV3Config {
  function compressTick(tick: number, tickSpacing: number) {
    return floorDivision(tick, tickSpacing);
  }

  function uncompressTick(compressed: number, tickSpacing: number) {
    return compressed * tickSpacing;
  }

  function wordPosition(tick: number, tickSpacing: number) {
    const compressed = compressTick(tick, tickSpacing);
    return floorDivision(compressed, 256);
  }

  function floorDivision(a: number, b: number): number {
    const q = Math.trunc(a / b);
    return (a ^ b) < 0 && a % b !== 0 ? q - 1 : q;
  }

  return {
    poolInterface: uniswapV3PoolInterface,
    stateFunction: 'slot0',
    tickBitmapFunction: 'tickBitmap',

    compressTick,
    uncompressTick,
    wordPosition,

    tickNumbersAtWordBoundaries(
      tick: number,
      tickSpacing: number,
    ): { tickNumberAtWordStart: number; tickNumberAtWordEnd: number } {
      const tickNumberAtWordStart = wordPosition(tick, tickSpacing) * 256 * tickSpacing;
      const tickNumberAtWordEnd = tickNumberAtWordStart + 255 * tickSpacing;

      return {
        tickNumberAtWordStart,
        tickNumberAtWordEnd,
      };
    },
  };
}

// Custom Pool class that extends the Uniswap V3 SDK Pool.
//
// The original Uniswap V3 implementation derives `tickSpacing` from a static
// mapping between fee tiers (100, 500, 3000, 10000) and their corresponding
// tick spacings. However, protocols based on Algebra (such as Blackhole)
// decouple these two parameters, allowing pools to have arbitrary combinations
// of `fee` and `tickSpacing`.
//
// This subclass adds a `customTickSpacing` constructor parameter and overrides
// the `tickSpacing` getter to return that value. It allows local simulations
// of Algebra-style pools without modifying the global TICK_SPACINGS mapping
// or introducing race conditions between parallel simulations.
export class CustomPool extends Pool {
  private readonly _customTickSpacing: number;

  constructor(
    tokenA: Token,
    tokenB: Token,
    fee: FeeAmount,
    sqrtRatioX96: BigintIsh,
    liquidity: BigintIsh,
    tickCurrent: number,
    ticks: TickDataProvider | (Tick | TickConstructorArgs)[],
    customTickSpacing: number,
  ) {
    const tickDataProvider = Array.isArray(ticks)
      ? new TickListDataProvider(ticks, customTickSpacing)
      : ticks;

    super(tokenA, tokenB, fee, sqrtRatioX96, liquidity, tickCurrent, tickDataProvider);
    this._customTickSpacing = customTickSpacing;
  }

  get tickSpacing(): number {
    return this._customTickSpacing;
  }
}

export function applyLog(
  poolState: ConcentratedPoolState,
  log: ethers.Log,
  poolInterface: ethers.Interface = uniswapV3PoolInterface,
): boolean {
  const parsed = poolInterface.parseLog(log);

  if (!parsed) {
    return false;
  }

  let tickLower, tickUpper, amount;
  switch (parsed.name) {
    case 'Swap':
      poolState.sqrtPriceX96 = parsed.args[4];
      poolState.liquidity = parsed.args[5];
      poolState.tick = parsed.args[6];
      break;
    case 'Mint':
      tickLower = parsed.args[2];
      tickUpper = parsed.args[3];
      amount = parsed.args[4];

      if (poolState.tick >= tickLower && poolState.tick < tickUpper) {
        poolState.liquidity += amount;
      }

      updateTicks(poolState.ticks, Number(tickLower), Number(tickUpper), amount);
      break;
    case 'Burn':
      tickLower = parsed.args[1];
      tickUpper = parsed.args[2];
      amount = parsed.args[3];

      if (poolState.tick >= tickLower && poolState.tick < tickUpper) {
        poolState.liquidity -= amount;
      }

      updateTicks(poolState.ticks, Number(tickLower), Number(tickUpper), -1n * amount);
      break;
  }

  return true;
}

function updateTicks(
  ticks: Map<number, TickData>,
  tickLower: number,
  tickUpper: number,
  delta: bigint,
): void {
  const tickLowerData = ticks.get(tickLower);
  if (tickLowerData) {
    tickLowerData.liquidityGross += delta;
    tickLowerData.liquidityNet += delta;

    if (tickLowerData.liquidityGross === 0n) {
      ticks.delete(tickLower);
    }
  } else {
    // Only create on mint; ignore burns on unknown ticks.
    if (delta > 0n) {
      ticks.set(tickLower, {
        tick: tickLower,
        liquidityGross: delta,
        liquidityNet: delta,
      });
    }
  }

  const tickUpperData = ticks.get(tickUpper);
  if (tickUpperData) {
    tickUpperData.liquidityGross += delta;
    tickUpperData.liquidityNet -= delta;

    if (tickUpperData.liquidityGross === 0n) {
      ticks.delete(tickUpper);
    }
  } else {
    // Only create on mint; ignore burns on unknown ticks.
    if (delta > 0n) {
      ticks.set(tickUpper, {
        tick: tickUpper,
        liquidityGross: delta,
        liquidityNet: -delta,
      });
    }
  }
}
