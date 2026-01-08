import { ethers } from 'ethers';

import { getMulticallAddress, MULTICALL_ABI } from '../config';
import { PoolState, Protocol } from '../types';

export function getTopicHashes(eventNames: string | string[], iface: ethers.Interface): string[] {
  const eventNamesArray = typeof eventNames === 'string' ? [eventNames] : eventNames;

  return eventNamesArray
    .map((eventName) => {
      const event = iface.getEvent(eventName);

      if (event && event.topicHash) {
        return event.topicHash;
      }
    })
    .filter((e) => e !== undefined);
}

export async function getPoolAddresses(
  poolFactoryAddress: string,
  poolFactoryInterface: ethers.Interface,
  provider: ethers.Provider,
): Promise<string[]> {
  const poolFactoryContract = new ethers.Contract(
    poolFactoryAddress,
    poolFactoryInterface,
    provider,
  );
  const allPairsLength: bigint = await poolFactoryContract.allPairsLength();

  const poolCalls = [];
  for (let i = 0; i < allPairsLength; i++) {
    const callData = poolFactoryInterface.encodeFunctionData('allPairs', [i]);

    poolCalls.push({
      target: poolFactoryAddress,
      allowFailure: false,
      callData,
    });
  }

  const network = await provider.getNetwork();
  const multicallContract = new ethers.Contract(
    getMulticallAddress(network.name),
    MULTICALL_ABI,
    provider,
  );
  const poolAddressesResult = await multicallContract.aggregate3.staticCall(poolCalls);

  return poolAddressesResult.map((r: [boolean, string]) => {
    const returnData = r[1];
    const decoded = poolFactoryInterface.decodeFunctionResult('allPairs', returnData);
    return decoded[0];
  });
}

export async function initializePools<P extends PoolState>(
  poolAddresses: string[],
  initializePool: Protocol<P>['initializePool'],
  blockNumber: number,
  provider: ethers.Provider,
  blacklist: Set<string> = new Set(),
): Promise<P[]> {
  const pools: P[] = [];

  await Promise.all(
    poolAddresses.map(async (poolAddress) => {
      if (!blacklist.has(poolAddress.toLowerCase())) {
        const poolState = await initializePool(poolAddress, blockNumber, provider);
        pools.push(poolState);
      }
    }),
  );

  return pools;
}

type PharaohPairsResponse = {
  pairs: PharaohPair[];
};

type PharaohPair = {
  id: string;
  tvl: number;
  tickSpacing?: number;
  feeTier?: number;
};

let pharaohPairs: PharaohPair[];

export async function getPharaohPairs(): Promise<PharaohPair[]> {
  if (!pharaohPairs) {
    const response = await fetch('https://pharaoh-api-copy-production.up.railway.app/mixed-pairs');

    if (!response.ok) {
      throw new Error('Could not load Pharaoh mixed pairs JSON.');
    }

    const json = (await response.json()) as PharaohPairsResponse;
    pharaohPairs = json.pairs;
  }

  return pharaohPairs;
}
