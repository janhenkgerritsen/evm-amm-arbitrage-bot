import { ethers } from 'ethers';

import { getRpcConfig } from '../src/config';
import { getProtocol } from '../src/protocols';
import { ConcentratedPoolState } from '../src/types';

describe('simulateSwap', () => {
  // Do not use integrationTestSetup().
  // The multicalls in these tests need a lot of local state,
  // which causes the fork the make a lot of upstream RPC requests.
  // This results in slow tests and wasted RPC calls at the RPC provider.
  // Better to use the live chain for these tests.
  setTestTimeout(30_000);

  it('can simulate Uniswap V2 swaps', async () => {
    const rpcConfig = getRpcConfig();
    const provider = new ethers.JsonRpcProvider(
      rpcConfig.providers[0].httpUrl.replace('avax', 'eth'),
    );
    const blockNumber = await provider.getBlockNumber();

    const amountIn = ethers.parseUnits('1', 18);
    const poolAddress = '0x0d4a11d5EEaaC28EC3F61d100daF4d40471f1852'; // WETH/USDT

    const protocol = getProtocol('UniswapV2');
    const pool = await protocol.initializePool(poolAddress, blockNumber, provider);

    const simulatedResult = await protocol.simulateSwap(amountIn, true, pool);

    const uniswapV2RouterContract = new ethers.Contract(
      '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D',
      [
        'function getAmountsOut(uint amountIn, address[] memory path) view returns (uint[] memory amounts)',
      ],
      provider,
    );
    const [, onchainResult] = await uniswapV2RouterContract.getAmountsOut(
      amountIn,
      [pool.token0.address, pool.token1.address],
      { blockTag: blockNumber },
    );

    expect(simulatedResult).toEqual(onchainResult);
  });

  it('can simulate Uniswap V3 swaps', async () => {
    const rpcConfig = getRpcConfig();
    const provider = new ethers.JsonRpcProvider(
      rpcConfig.providers[0].httpUrl.replace('avax', 'eth'),
    );
    const blockNumber = await provider.getBlockNumber();

    const amountIn = ethers.parseUnits('1', 18);
    const poolAddress = '0x4e68Ccd3E89f51C3074ca5072bbAC773960dFa36'; // WETH/USDT

    const protocol = getProtocol('UniswapV3');
    const pool = await protocol.initializePool(poolAddress, blockNumber, provider);

    const simulatedResult = await protocol.simulateSwap(amountIn, true, pool);

    const uniswapV3QuoterV1Contract = new ethers.Contract(
      '0xb27308f9F90D607463bb33eA1BeBb41C27CE5AB6',
      [
        'function quoteExactInputSingle(address tokenIn, address tokenOut, uint24 fee, uint256 amountIn, uint160 sqrtPriceLimitX96) external returns (uint256 amountOut)',
      ],
      provider,
    );
    const onchainResult = await uniswapV3QuoterV1Contract.quoteExactInputSingle.staticCall(
      pool.token0.address,
      pool.token1.address,
      pool.fee,
      amountIn,
      0,
      { blockTag: blockNumber },
    );

    expect(simulatedResult).toEqual(onchainResult);
  });

  it('can simulate Blackhole V2 volatile swaps', async () => {
    const rpcConfig = getRpcConfig();
    const provider = new ethers.JsonRpcProvider(rpcConfig.providers[0].httpUrl);
    const blockNumber = await provider.getBlockNumber();

    const amountIn = ethers.parseUnits('1', 18);
    const poolAddress = '0x737F1cab9CD97c40BBe4D59c85b0d2C1fdBaA37D'; // WETH/WAVAX

    const protocol = getProtocol('BlackholeV2');
    const pool = await protocol.initializePool(poolAddress, blockNumber, provider);

    const simulatedResult = await protocol.simulateSwap(amountIn, true, pool);

    const poolContract = new ethers.Contract(
      poolAddress,
      [
        'function getAmountOut(uint256 amountIn, address tokenIn) external view returns(uint256 amountOut)',
      ],
      provider,
    );
    const onchainResult = await poolContract.getAmountOut(amountIn, pool.token0.address, {
      blockTag: blockNumber,
    });

    expect(simulatedResult).toEqual(onchainResult);
  });

  it('can simulate Blackhole V2 stable swaps', async () => {
    const rpcConfig = getRpcConfig();
    const provider = new ethers.JsonRpcProvider(rpcConfig.providers[0].httpUrl);
    const blockNumber = await provider.getBlockNumber();

    const amountIn = ethers.parseUnits('1000', 6);
    const poolAddress = '0x65f83CCacaBaAC4eD2f80289A02dF4D35d744aE8'; // USDC/EURC

    const protocol = getProtocol('BlackholeV2');
    const pool = await protocol.initializePool(poolAddress, blockNumber, provider);

    const simulatedResult = await protocol.simulateSwap(amountIn, true, pool);

    const poolContract = new ethers.Contract(
      poolAddress,
      [
        'function getAmountOut(uint256 amountIn, address tokenIn) external view returns(uint256 amountOut)',
      ],
      provider,
    );
    const onchainResult = await poolContract.getAmountOut(amountIn, pool.token0.address, {
      blockTag: blockNumber,
    });

    expect(simulatedResult).toEqual(onchainResult);
  });

  it('can simulate Blackhole V3 volatile swaps', async () => {
    const rpcConfig = getRpcConfig();
    const provider = new ethers.JsonRpcProvider(rpcConfig.providers[0].httpUrl);
    const blockNumber = await provider.getBlockNumber();

    const amountIn = ethers.parseUnits('100', 18);
    const poolAddress = '0x41100C6D2c6920B10d12Cd8D59c8A9AA2eF56fC7'; // WAVAX/USDC

    const protocol = getProtocol('BlackholeV3');
    const pool = await protocol.initializePool(poolAddress, blockNumber, provider);

    const simulatedResult = await protocol.simulateSwap(amountIn, true, pool);

    const routerHelperContract = new ethers.Contract(
      '0x1112F67a7098d80c35fCD139FA951496749dFEC3',
      [
        'function getAmountsOut(uint256 amountIn,(address pair,address from,address to,bool stable,bool concentrated,address receiver)[] routes) returns (uint256[] amounts,uint256[] priceBeforeSwap,uint256[] priceAfterSwap)',
      ],
      provider,
    );
    const routes = [
      [
        poolAddress, // Pair
        pool.token0.address, // From
        pool.token1.address, // To
        false, // Stable
        true, // Concentrated
        '0xD296673d979375665B6FdB3E1c11249E83BB5f7F', // Receiver
      ],
    ];
    const [amountsOut] = await routerHelperContract.getAmountsOut.staticCall(amountIn, routes, {
      blockTag: blockNumber,
    });
    const onchainResult = amountsOut[amountsOut.length - 1];

    expect(simulatedResult).toEqual(onchainResult);
  });

  it('can simulate Blackhole V3 stable swaps', async () => {
    const rpcConfig = getRpcConfig();
    const provider = new ethers.JsonRpcProvider(rpcConfig.providers[0].httpUrl);
    const blockNumber = await provider.getBlockNumber();

    const amountIn = ethers.parseUnits('1000', 6);
    const poolAddress = '0x859592A4A469610E573f96Ef87A0e5565F9a94c8'; // USDT/USDC

    const protocol = getProtocol('BlackholeV3');
    const pool = await protocol.initializePool(poolAddress, blockNumber, provider);

    const simulatedResult = await protocol.simulateSwap(amountIn, true, pool);

    const routerHelperContract = new ethers.Contract(
      '0x1112F67a7098d80c35fCD139FA951496749dFEC3',
      [
        'function getAmountsOut(uint256 amountIn,(address pair,address from,address to,bool stable,bool concentrated,address receiver)[] routes) returns (uint256[] amounts,uint256[] priceBeforeSwap,uint256[] priceAfterSwap)',
      ],
      provider,
    );
    const routes = [
      [
        poolAddress, // Pair
        pool.token0.address, // From
        pool.token1.address, // To
        false, // Stable
        true, // Concentrated
        '0xD296673d979375665B6FdB3E1c11249E83BB5f7F', // Receiver
      ],
    ];
    const [amountsOut] = await routerHelperContract.getAmountsOut.staticCall(amountIn, routes, {
      blockTag: blockNumber,
    });
    const onchainResult = amountsOut[amountsOut.length - 1];

    expect(simulatedResult).toEqual(onchainResult);
  });

  it('can simulate Pharaoh V2 volatile swaps', async () => {
    const rpcConfig = getRpcConfig();
    const provider = new ethers.JsonRpcProvider(rpcConfig.providers[0].httpUrl);
    const blockNumber = await provider.getBlockNumber();

    const amountIn = ethers.parseUnits('1', 18);
    const poolAddress = '0xe2262ed35f2bc65fc7c0d0e537f5ec934bf0fa00'; // WAVAX/BLACK

    const protocol = getProtocol('PharaohV2');
    const pool = await protocol.initializePool(poolAddress, blockNumber, provider);

    const simulatedResult = await protocol.simulateSwap(amountIn, true, pool);

    const poolContract = new ethers.Contract(
      poolAddress,
      [
        'function getAmountOut(uint256 amountIn, address tokenIn) external view returns(uint256 amountOut)',
      ],
      provider,
    );
    const onchainResult = await poolContract.getAmountOut(amountIn, pool.token0.address, {
      blockTag: blockNumber,
    });

    expect(simulatedResult).toEqual(onchainResult);
  });

  it('can simulate Pharaoh V2 stable swaps', async () => {
    const rpcConfig = getRpcConfig();
    const provider = new ethers.JsonRpcProvider(rpcConfig.providers[0].httpUrl);
    const blockNumber = await provider.getBlockNumber();

    const amountIn = ethers.parseUnits('0.001', 18);
    const poolAddress = '0x3f1c59d9d2a81651ccdf4f02eecbef8559e34167'; // CROC/WAVAX, $20 TVL, so can only quote very small swap

    const protocol = getProtocol('PharaohV2');
    const pool = await protocol.initializePool(poolAddress, blockNumber, provider);

    const simulatedResult = await protocol.simulateSwap(amountIn, false, pool);

    const poolContract = new ethers.Contract(
      poolAddress,
      [
        'function getAmountOut(uint256 amountIn, address tokenIn) external view returns(uint256 amountOut)',
      ],
      provider,
    );
    const onchainResult = await poolContract.getAmountOut(amountIn, pool.token1.address, {
      blockTag: blockNumber,
    });

    expect(simulatedResult).toEqual(onchainResult);
  });

  it('can simulate Pharaoh V3 volatile swaps', async () => {
    const rpcConfig = getRpcConfig();
    const provider = new ethers.JsonRpcProvider(rpcConfig.providers[0].httpUrl);
    const blockNumber = await provider.getBlockNumber();

    const amountIn = ethers.parseUnits('1', 18);
    const poolAddress = '0xa20c959b19f114e9c2d81547734cdc1110bd773d'; // WAVAX/USDC

    const protocol = getProtocol('PharaohV3');
    const pool = await protocol.initializePool(poolAddress, blockNumber, provider);

    const simulatedResult = await protocol.simulateSwap(amountIn, true, pool);

    const quoterContract = new ethers.Contract(
      '0xAAAbFD1E45Cc93d16c2751645e50F2594bE12680',
      [
        'function quoteExactInputSingle(address tokenIn,address tokenOut,uint24 fee,uint256 amountIn,uint160 sqrtPriceLimitX96) view returns (uint256)',
      ],
      provider,
    );

    const onchainResult = await quoterContract.quoteExactInputSingle(
      pool.token0.address,
      pool.token1.address,
      pool.fee,
      amountIn,
      0n,
      { blockTag: blockNumber },
    );

    expect(simulatedResult).toEqual(onchainResult);
  });

  it('can simulate Pangolin V3 volatile swaps', async () => {
    const rpcConfig = getRpcConfig();
    const provider = new ethers.JsonRpcProvider(rpcConfig.providers[0].httpUrl);
    const blockNumber = await provider.getBlockNumber();

    const amountIn = ethers.parseUnits('1', 18);
    const poolAddress = '0x840c5f0167e3a335be0938916962c38c16b948df'; // WETH/WAVAX

    const protocol = getProtocol('PangolinV3');
    const pool = (await protocol.initializePool(
      poolAddress,
      blockNumber,
      provider,
    )) as ConcentratedPoolState;

    const simulatedResult = await protocol.simulateSwap(amountIn, true, pool);

    const quoterContract = new ethers.Contract(
      '0xA86522CCc412dBC4FA10991900FE46De95983822',
      [
        'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) external returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
      ],
      provider,
    );

    const [onchainResult] = await quoterContract.quoteExactInputSingle.staticCall(
      [pool.token0.address, pool.token1.address, amountIn, pool.initialFee, 0n],
      { blockTag: blockNumber },
    );

    expect(simulatedResult).toEqual(onchainResult);
  });
});
