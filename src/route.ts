import { Token } from '@uniswap/sdk-core';
import { keccak256, toUtf8Bytes } from 'ethers';

import { Hop, PoolState, PoolType, Route } from './types';

// Build and validate route:
// - All hops should be on the specified chain.
// - First hop must have tokenIn.
// - Each hop must contain the tokenOut of the previous hop.
export function makeRoute(chain: string, tokenIn: Token, pools: PoolState[]): Route {
  if (pools.length === 0) {
    throw new Error('Route should have at least one hop');
  }

  const hops = new Array<Hop>();

  let currentTokenIn = tokenIn;
  for (let i = 0; i < pools.length; i++) {
    const pool = pools[i];
    if (pool.chain !== chain) {
      throw new Error(
        `Route hops must be on the specified chain ${chain} (got chain=${pool.chain} protocol=${pool.protocol} pool=${pool.address})`,
      );
    }

    if (i === 0) {
      if (!pool.token0.equals(currentTokenIn) && !pool.token1.equals(currentTokenIn)) {
        throw new Error(`First hop does not contain tokenIn ${currentTokenIn.address}`);
      }
    } else {
      const previousHop = pools[i - 1];
      const previousTokenOut = previousHop.token0.equals(currentTokenIn)
        ? previousHop.token1
        : previousHop.token0;

      if (!pool.token0.equals(previousTokenOut) && !pool.token1.equals(previousTokenOut)) {
        throw new Error(
          `Hop ${i} does not connect with previous hop output (${previousTokenOut.address})`,
        );
      }

      currentTokenIn = previousTokenOut;
    }

    hops.push({
      protocol: pool.protocol,
      pool: pool.address,
      type: pool.type,
      stable: pool.type === 'Basic' ? (pool.stable ?? false) : false,
      tokenIn: currentTokenIn,
      tokenOut: pool.token0.equals(currentTokenIn) ? pool.token1 : pool.token0,
    });
  }

  return {
    chain,
    tokenIn,
    tokenOut: hops[hops.length - 1].tokenOut,
    hops,
  };
}

export function findRoutes({
  chain,
  pools,
  start,
  end,
  maxHops,
}: {
  chain: string;
  pools: Map<string, PoolState>;
  start: Token;
  end: Token;
  maxHops: number;
}): Route[] {
  const adjacentPoolsMap = buildAdjacentPoolsMap([...pools.values()]);

  const result: Route[] = [];
  const visitedPools = new Set<string>();

  function depthFirstSearch(currentToken: Token, hopsLeft: number, route: PoolState[]) {
    if (route.length > 0 && currentToken.equals(end)) {
      result.push(makeRoute(chain, start, route));
    }

    if (hopsLeft === 0) {
      return;
    }

    const adjacentPools = adjacentPoolsMap.get(currentToken.address) ?? [];
    for (const pool of adjacentPools) {
      if (visitedPools.has(pool.address)) {
        continue;
      }

      visitedPools.add(pool.address);

      const nextToken = pool.token0.equals(currentToken) ? pool.token1 : pool.token0;

      route.push(pool);

      depthFirstSearch(nextToken, hopsLeft - 1, route);

      route.pop();

      visitedPools.delete(pool.address);
    }
  }

  depthFirstSearch(start, maxHops, []);

  return result;
}

export function findCircularRoutes({
  chain,
  pools,
  start,
  maxHops,
}: {
  chain: string;
  pools: Map<string, PoolState>;
  start: Token;
  maxHops: number;
}): Route[] {
  return findRoutes({
    chain,
    pools,
    start,
    end: start,
    maxHops,
  });
}

export function getPoolToRoutesMap(routes: Route[]): Map<string, Set<Route>> {
  const result = new Map<string, Set<Route>>();

  for (const route of routes) {
    for (const hop of route.hops) {
      if (!result.has(hop.pool)) {
        result.set(hop.pool, new Set());
      }

      result.get(hop.pool)!.add(route);
    }
  }

  return result;
}

function buildAdjacentPoolsMap(pools: PoolState[]): Map<string, Array<PoolState>> {
  const adjacentPoolsMap = new Map<string, Array<PoolState>>();
  for (const pool of pools) {
    if (!adjacentPoolsMap.has(pool.token0.address)) {
      adjacentPoolsMap.set(pool.token0.address, []);
    }

    if (!adjacentPoolsMap.has(pool.token1.address)) {
      adjacentPoolsMap.set(pool.token1.address, []);
    }

    adjacentPoolsMap.get(pool.token0.address)!.push(pool);
    adjacentPoolsMap.get(pool.token1.address)!.push(pool);
  }

  return adjacentPoolsMap;
}

const routeIds = new Map<Route, string>();
export function getRouteId(route: Route): string {
  if (!routeIds.has(route)) {
    const hashInput =
      route.chain + route.tokenIn.address + route.hops.map((hop) => hop.pool).join('');

    routeIds.set(route, keccak256(toUtf8Bytes(hashInput)).slice(0, 10));
  }

  return routeIds.get(route)!;
}

const formattedRoutes = new Map<Route, string>();
export function formatRoute(route: Route): string {
  if (!formattedRoutes.has(route)) {
    let formatted = `[id: ${getRouteId(route)}] `;

    for (let i = 0; i < route.hops.length; i++) {
      const hop = route.hops[i];

      const label = getPoolTypeLabel(hop.type, hop.stable);

      if (i === 0) {
        formatted += `${hop.tokenIn.symbol} --${hop.protocol} ${label}--> ${hop.tokenOut.symbol}`;
      } else {
        formatted += ` --${hop.protocol} ${label}--> ${hop.tokenOut.symbol}`;
      }
    }

    formattedRoutes.set(route, formatted);
  }

  return formattedRoutes.get(route)!;
}

function getPoolTypeLabel(poolType: PoolType, stable: boolean): string {
  if (poolType === 'Basic') {
    return stable ? 'BS' : 'BV';
  }

  return stable ? 'CS' : 'CV';
}
