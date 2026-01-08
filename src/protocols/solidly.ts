import { ethers } from 'ethers';

import { getMulticallAddress, MULTICALL_ABI } from '../config';
import { BasicPoolState, Protocol } from '../types';
import { getToken } from '../utils/tokens';
import { getPoolAddresses, getTopicHashes, initializePools } from './helpers';

type MakeSolidlyProtocolDeps = {
  protocolName?: string;
  executorStepType: number;
  poolInterface: ethers.Interface;
  poolFactoryAddress: string;
  poolFactoryInterface: ethers.Interface;
  poolFactoryFeeMethod: string;
};

export function makeSolidlyProtocol({
  protocolName = 'Solidly',
  executorStepType,
  poolInterface,
  poolFactoryAddress,
  poolFactoryInterface,
  poolFactoryFeeMethod,
}: MakeSolidlyProtocolDeps): Protocol<BasicPoolState> {
  async function initializeAllPools(
    blockNumber: number,
    provider: ethers.Provider,
  ): Promise<BasicPoolState[]> {
    const poolAddresses = await getPoolAddresses(
      poolFactoryAddress,
      poolFactoryInterface,
      provider,
    );

    return initializePools<BasicPoolState>(poolAddresses, initializePool, blockNumber, provider);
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
        callData: poolInterface.encodeFunctionData('getReserves', []),
      },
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
        callData: poolInterface.encodeFunctionData('stable', []),
      },
    ];

    const results = await multicallContract.aggregate3.staticCall(calls, {
      blockTag: blockNumber,
    });

    const [reserves, token0, token1, stable] = results.map(
      (result: [boolean, string], index: number) => {
        const selector = calls[index].callData.slice(0, 10);
        return poolInterface.decodeFunctionResult(selector, result[1]);
      },
    );

    const poolFactoryContract = new ethers.Contract(
      poolFactoryAddress,
      poolFactoryInterface,
      provider,
    );

    // Check to see if the fee method needs only the address or both address/stable as arguments.
    const feeFunction = poolFactoryInterface.getFunction(poolFactoryFeeMethod)!;
    let fee: bigint;
    if (feeFunction.inputs.length === 1) {
      fee = await poolFactoryContract[poolFactoryFeeMethod](address, {
        blockTag: blockNumber,
      });
    } else {
      fee = await poolFactoryContract[poolFactoryFeeMethod](address, stable[0], {
        blockTag: blockNumber,
      });
    }

    return {
      type: 'Basic',
      protocol: protocolName,
      chain: network.name,
      address,
      token0: await getToken(token0[0], provider),
      token1: await getToken(token1[0], provider),
      topics: getTopicHashes('Sync', poolInterface),
      reserve0: reserves[0],
      reserve1: reserves[1],
      fee,
      stable: stable[0],
    };
  }

  function applyLog(poolState: BasicPoolState, log: ethers.Log): boolean {
    const parsed = poolInterface.parseLog(log);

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
    pool: BasicPoolState,
  ): Promise<bigint> {
    const fee = pool.fee ?? 0n;
    const amountInAfterFee = amountIn - (amountIn * fee) / 10000n;

    if (amountInAfterFee <= 0n) {
      return 0n;
    }

    if (pool.stable) {
      // Stable pool, use the x³y + y³x = K curve
      return calculateAmountOutForStablePool(amountInAfterFee, token0In, pool);
    }

    // Volatile pool, use the XY = K curve
    const reserveA = token0In ? pool.reserve0 : pool.reserve1;
    const reserveB = token0In ? pool.reserve1 : pool.reserve0;

    return (amountInAfterFee * reserveB) / (reserveA + amountInAfterFee);
  }

  async function validatePoolState(
    poolState: BasicPoolState,
    blockNumber: number,
    provider: ethers.Provider,
  ): Promise<boolean> {
    const actualState = await initializePool(poolState.address, blockNumber, provider);

    return (
      poolState.reserve0 === actualState.reserve0 &&
      poolState.reserve1 === actualState.reserve1 &&
      poolState.fee === actualState.fee &&
      poolState.stable === poolState.stable
    );
  }

  return {
    name: protocolName,
    executorStepType,

    initializePool,
    initializeAllPools,
    applyLog,
    simulateSwap,
    validatePoolState,
  };
}

//
// -- The functions below are copies of the onchain contract code to calculate the amount out for stable pools.
//
const ONE = 1_000_000_000_000_000_000n; // 1e18

function calculateAmountOutForStablePool(
  amountInAfterFee: bigint,
  token0In: boolean,
  pool: BasicPoolState,
): bigint {
  const dec0 = 10n ** BigInt(pool.token0.decimals); // = 10**dec for token0
  const dec1 = 10n ** BigInt(pool.token1.decimals);

  // Scale amounts to 1e18
  const reserve0 = (pool.reserve0 * ONE) / dec0;
  const reserve1 = (pool.reserve1 * ONE) / dec1;
  const amountInScaled = token0In
    ? (amountInAfterFee * ONE) / dec0
    : (amountInAfterFee * ONE) / dec1;

  const reserveA = token0In ? reserve0 : reserve1;
  const reserveB = token0In ? reserve1 : reserve0;

  // xy = _k(reserve0, reserve1) with scaling
  const xy = stableK(reserve0, reserve1);

  // Search for y with Newton: y = reserveB - _get_y(reserveA + amountInScaled, xy, reserveB)
  const y = getY(reserveA + amountInScaled, xy, reserveB);
  const dy = reserveB - y;

  // Scale back to token out decimals
  return token0In ? (dy * dec1) / ONE : (dy * dec0) / ONE;
}

function stableK(x: bigint, y: bigint): bigint {
  const a = (x * y) / ONE;
  const b = (x * x) / ONE + (y * y) / ONE;
  return (a * b) / ONE; // x3y + y3x
}

function f(x0: bigint, y: bigint): bigint {
  // x0*(y*y/1e18*y/1e18)/1e18 + (x0*x0/1e18*x0/1e18)*y/1e18
  return (x0 * ((((y * y) / ONE) * y) / ONE)) / ONE + (((((x0 * x0) / ONE) * x0) / ONE) * y) / ONE;
}

function d(x0: bigint, y: bigint): bigint {
  // 3*x0*(y*y/1e18)/1e18 + (x0*x0/1e18*x0/1e18)
  return (3n * x0 * ((y * y) / ONE)) / ONE + (((x0 * x0) / ONE) * x0) / ONE;
}

function getY(x0: bigint, xy: bigint, yInit: bigint): bigint {
  let y = yInit;
  for (let i = 0; i < 255; i++) {
    const prev = y;
    const k = f(x0, y);
    if (k < xy) {
      const dy = ((xy - k) * ONE) / d(x0, y);
      y = y + dy;
    } else {
      const dy = ((k - xy) * ONE) / d(x0, y);
      y = y - dy;
    }
    const diff = y > prev ? y - prev : prev - y;
    if (diff <= 1n) break;
  }

  return y;
}
