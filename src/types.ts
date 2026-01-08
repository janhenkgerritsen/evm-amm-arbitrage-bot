import { Token } from '@uniswap/sdk-core';
import { Mutex } from 'async-mutex';
import { ethers } from 'ethers';

export type ChainState = {
  chain: string;
  blockNumber: number;
  pools: Map<string, PoolState>;
  mutex: Mutex;
};

export type PoolType = 'Basic' | 'Concentrated';

export type PoolState = BasicPoolState | ConcentratedPoolState;

export interface BasePoolState {
  type: PoolType;
  protocol: string;
  chain: string;
  address: string;
  token0: Token;
  token1: Token;
  topics: string[];
}

export interface BasicPoolState extends BasePoolState {
  type: 'Basic';
  reserve0: bigint;
  reserve1: bigint;
  fee?: bigint;
  stable?: boolean;
}

export interface TickData {
  tick: number;
  liquidityGross: bigint;
  liquidityNet: bigint;
}

export interface ConcentratedPoolState extends BasePoolState {
  type: 'Concentrated';
  fee: bigint;
  initialFee?: bigint; // Used for protocols with dynamic fees, for example Pangolin V3
  currentFee?: bigint; // Used for protocols with dynamic fees, for example Pharaoh V3
  tickSpacing: bigint;
  sqrtPriceX96: bigint;
  tick: bigint;
  liquidity: bigint;
  ticks: Map<number, TickData>;
}

export interface Protocol<P extends PoolState> {
  name: string;
  executorStepType: number;
  initializePool(address: string, blockNumber: number, provider: ethers.Provider): Promise<P>;
  initializeAllPools(blockNumber: number, provider: ethers.Provider, minTvl?: number): Promise<P[]>;
  applyLog(poolState: P, log: ethers.Log): boolean;
  simulateSwap(amountIn: bigint, token0In: boolean, pool: P): Promise<bigint>;
  validatePoolState(poolState: P, blockNumber: number, provider: ethers.Provider): Promise<boolean>;
}

// Routes and hops should not contain object references,
// because this will not work with the chosen concurrency approach
// of updating ChainState under a mutex and running simulations
// on a copy of the ChainState.
export type Route = {
  chain: string;
  tokenIn: Token;
  tokenOut: Token;
  hops: Hop[];
};

export type Hop = {
  protocol: string;
  pool: string;
  type: PoolType;
  stable: boolean;
  tokenIn: Token;
  tokenOut: Token;
};

export type RouteSimulationsForExecution = {
  route: Route;
  results: Array<RouteSimulationResult>;
};

export type RouteSimulationResult = {
  amountIn: bigint;
  amountOut: bigint;
  profit: bigint;
  hopAmounts: bigint[];
};

export type ExecutorStep = { stepType: number; data: string };

export type ExecutorRoute = {
  amountIn: bigint;
  profitToken: string;
  steps: ExecutorStep[];
};
