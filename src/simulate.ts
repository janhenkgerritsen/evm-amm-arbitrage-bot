import { Token } from '@uniswap/sdk-core';
import { ethers } from 'ethers';

import { SimulatorConfig } from './config';
import { getProtocol } from './protocols';
import { ChainState, Route, RouteSimulationsForExecution } from './types';
import { asErrorMessage } from './utils/errors';
import logger from './utils/logger';

export interface Simulator {
  simulate(
    chainState: ChainState,
    updatedPools: Set<string>,
    abortSignal?: AbortSignal,
  ): Promise<RouteSimulationsForExecution[]>;
  simulateRoute(amountIn: bigint, route: Route, chainState: ChainState): Promise<bigint[]>;
  simulateMultiple(
    routes: Route[],
    amounts: bigint[],
    chainState: ChainState,
  ): Promise<RouteSimulationsForExecution[]>;
}

export type MakeCircularArbitrageSimulatorDeps = {
  config: SimulatorConfig;
  startToken: Token;
  poolsToRoutesMap: Map<string, Set<Route>>;
};

export function makeCircularArbitrageSimulator({
  config,
  startToken,
  poolsToRoutesMap,
}: MakeCircularArbitrageSimulatorDeps): Simulator {
  const amountIn = ethers.parseUnits(config.amountIn, startToken.decimals);
  const minAmountIn = ethers.parseUnits(config.minAmountIn, startToken.decimals);
  const maxAmountIn = ethers.parseUnits(config.maxAmountIn, startToken.decimals);
  const stepSize = ethers.parseUnits(config.amountStepSize, startToken.decimals);

  const simulationAmounts: bigint[] = [];
  for (let amount = minAmountIn; amount <= maxAmountIn; amount += stepSize) {
    simulationAmounts.push(amount);
  }

  async function simulate(
    chainState: ChainState,
    updatedPools: Set<string>,
    abortSignal?: AbortSignal,
  ): Promise<RouteSimulationsForExecution[]> {
    const start = Date.now();
    let simulationsForExecution: RouteSimulationsForExecution[] = [];

    const affectedRoutes = new Set<Route>();
    for (const updatedPool of updatedPools) {
      if (poolsToRoutesMap.has(updatedPool)) {
        const routes = poolsToRoutesMap.get(updatedPool)!;
        routes.forEach((r) => affectedRoutes.add(r));
      }
    }

    logger.info(`Found ${affectedRoutes.size} affected routes`);

    const routesToSimulate = Array.from(affectedRoutes);

    const results: bigint[] = await Promise.all(
      routesToSimulate.map(async (route) => {
        const result = await simulateRoute(amountIn, route, chainState);
        return result[result.length - 1];
      }),
    );

    const routesWithProfit = routesToSimulate.filter((_, index) => results[index] > amountIn);

    if (routesWithProfit.length > 0) {
      logger.info(`Found ${routesWithProfit.length} routes with amountOut > amountIn`);

      if (abortSignal?.aborted) {
        logger.info('Skipping simulations for execution, new block arrived during simulation');
        return [];
      } else {
        logger.info(`Simulating amounts for execution`);
      }

      simulationsForExecution = await simulateMultiple(
        routesWithProfit,
        simulationAmounts,
        chainState,
      );
    }

    const duration = Date.now() - start;
    logger.info(`Total simulation duration ${duration} ms`);

    return simulationsForExecution;
  }

  async function simulateRoute(
    amountIn: bigint,
    route: Route,
    chainState: ChainState,
  ): Promise<bigint[]> {
    if (amountIn <= 0n) {
      throw new Error('amountIn must be > 0');
    }

    let currentTokenIn = route.tokenIn;
    let currentAmount = amountIn;
    const amountsOut = new Array<bigint>();

    for (let i = 0; i < route.hops.length; i++) {
      const hop = route.hops[i];
      const pool = chainState.pools.get(hop.pool)!;
      const token0In = pool.token0.equals(currentTokenIn);

      let amountOut: bigint;
      try {
        amountOut = await getProtocol(pool.protocol).simulateSwap(currentAmount, token0In, pool);
      } catch (err) {
        throw new Error(
          `simulateSwap failed on hop ${i} protocol=${pool.protocol} pool=${
            pool.address
          }: ${asErrorMessage(err)}`,
        );
      }

      amountsOut.push(amountOut);

      if (amountOut === 0n) {
        // No value, early return
        return amountsOut;
      }

      currentAmount = amountOut;
      currentTokenIn = hop.tokenOut;
    }

    return amountsOut;
  }

  async function simulateMultiple(
    routes: Route[],
    amounts: bigint[],
    chainState: ChainState,
  ): Promise<RouteSimulationsForExecution[]> {
    return await Promise.all(
      routes.map(async (route) => {
        const results = await Promise.all(
          amounts.map(async (amount) => {
            const result = await simulateRoute(amount, route, chainState);
            return {
              amountIn: amount,
              amountOut: result[result.length - 1],
              profit: result[result.length - 1] - amount,
              hopAmounts: result,
            };
          }),
        );

        return {
          route,
          results,
        };
      }),
    );
  }

  return {
    simulate,
    simulateRoute,
    simulateMultiple,
  };
}
