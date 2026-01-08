import { PoolState, Protocol } from '../types';
import { makeBlackholeV2Protocol } from './blackhole-v2';
import { makeBlackholeV3Protocol } from './blackhole-v3';
import { makePangolinV3Protocol } from './pangolin-v3';
import { makePharaohV2Protocol } from './pharaoh-v2';
import { makePharaohV3Protocol } from './pharaoh-v3';
import { makeUniswapV2Protocol } from './uniswap-v2';
import { makeUniswapV3Protocol } from './uniswap-v3';

const protocols = new Map<string, Protocol<PoolState>>(
  [
    makeUniswapV2Protocol(),
    makeUniswapV3Protocol(),
    makeBlackholeV2Protocol(),
    makeBlackholeV3Protocol(),
    makePharaohV2Protocol(),
    makePharaohV3Protocol(),
    makePangolinV3Protocol(),
  ].map((p) => [p.name, p]),
);

export function getProtocol(name: string): Protocol<PoolState> {
  if (!protocols.has(name)) {
    throw new Error(`Unknown protocol ${name}`);
  }

  return protocols.get(name)!;
}
