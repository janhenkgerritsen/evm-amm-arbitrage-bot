import { Mutex } from 'async-mutex';
import { ethers } from 'ethers';

import { getRpcConfig } from '../src/config';
import { getProtocol } from '../src/protocols';
import { makeCircularArbitrageSimulator } from '../src/simulate';
import { Hop, Route } from '../src/types';
import { getToken } from '../src/utils/tokens';

describe('simulateRoute', () => {
  setTestTimeout(30_000);

  it('can simulate a Blackhole route', async () => {
    const rpcConfig = getRpcConfig();
    const provider = new ethers.JsonRpcProvider(rpcConfig.providers[0].httpUrl);
    const blockNumber = 71354476;
    const protocol = getProtocol('BlackholeV3');

    const hops: Hop[] = [];
    const btcbUsdcAddress = '0x23fF0B5370BF33725918e6105108f3fa2c4b8a05';
    const btcbUsdcPool = await protocol.initializePool(btcbUsdcAddress, blockNumber, provider);
    hops.push({
      protocol: protocol.name,
      pool: btcbUsdcPool.address,
      type: btcbUsdcPool.type,
      stable: false,
      tokenIn: btcbUsdcPool.token1,
      tokenOut: btcbUsdcPool.token0,
    });

    const btcbWavaxAddress = '0x8FEF4fE4970a5D6bFa7C65871a2EbFD0F42aa822';
    const btcbWavaxPool = await protocol.initializePool(btcbWavaxAddress, blockNumber, provider);
    hops.push({
      protocol: protocol.name,
      pool: btcbWavaxPool.address,
      type: btcbWavaxPool.type,
      stable: false,
      tokenIn: btcbWavaxPool.token0,
      tokenOut: btcbWavaxPool.token1,
    });

    const wavaxUsdcAddress = '0x41100C6D2c6920B10d12Cd8D59c8A9AA2eF56fC7';
    const wavaxUsdcPool = await protocol.initializePool(wavaxUsdcAddress, blockNumber, provider);
    hops.push({
      protocol: protocol.name,
      pool: wavaxUsdcPool.address,
      type: wavaxUsdcPool.type,
      stable: false,
      tokenIn: wavaxUsdcPool.token0,
      tokenOut: wavaxUsdcPool.token1,
    });

    const usdcAvalanche = await getToken('0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', provider);
    const route: Route = {
      chain: 'avalanche',
      tokenIn: usdcAvalanche,
      tokenOut: usdcAvalanche,
      hops,
    };

    const pools = new Map([
      [btcbUsdcPool.address, btcbUsdcPool],
      [btcbWavaxPool.address, btcbWavaxPool],
      [wavaxUsdcPool.address, wavaxUsdcPool],
    ]);

    const network = await provider.getNetwork();
    const chainState = {
      chain: network.name,
      blockNumber,
      pools,
      mutex: new Mutex(),
    };

    const simulator = makeCircularArbitrageSimulator({
      config: {
        startTokenAddress: usdcAvalanche.address,
        amountIn: '200',
        minAmountIn: '100',
        maxAmountIn: '2500',
        amountStepSize: '100',
      },
      startToken: usdcAvalanche,
      poolsToRoutesMap: new Map(),
    });
    const amountIn = ethers.parseUnits('200', usdcAvalanche.decimals);
    const simulatedResult = await simulator.simulateRoute(amountIn, route, chainState);

    const routerHelperContract = new ethers.Contract(
      '0x1112F67a7098d80c35fCD139FA951496749dFEC3',
      [
        'function getAmountsOut(uint256 amountIn,(address pair,address from,address to,bool stable,bool concentrated,address receiver)[] routes) returns (uint256[] amounts,uint256[] priceBeforeSwap,uint256[] priceAfterSwap)',
      ],
      provider,
    );

    const routerAddress = '0x04E1dee021Cd12bBa022A72806441B43d8212Fec';
    const routes = [
      {
        pair: route.hops[0].pool,
        from: route.hops[0].tokenIn.address,
        to: route.hops[0].tokenOut.address,
        stable: route.hops[0].stable,
        concentrated: true,
        receiver: routerAddress,
      },
      {
        pair: route.hops[1].pool,
        from: route.hops[1].tokenIn.address,
        to: route.hops[1].tokenOut.address,
        stable: route.hops[1].stable,
        concentrated: true,
        receiver: routerAddress,
      },
      {
        pair: route.hops[2].pool,
        from: route.hops[2].tokenIn.address,
        to: route.hops[2].tokenOut.address,
        stable: route.hops[2].stable,
        concentrated: true,
        receiver: '0xD296673d979375665B6FdB3E1c11249E83BB5f7F',
      },
    ];

    const [onchainAmountsOut] = await routerHelperContract.getAmountsOut.staticCall(
      amountIn,
      routes,
      {
        blockTag: blockNumber,
      },
    );

    expect(onchainAmountsOut[onchainAmountsOut.length - 1]).toBe(
      simulatedResult[simulatedResult.length - 1],
    );
  });
});
