import { Interface } from 'ethers';

export const ERC20_ABI = [
  'function name() external view returns(string name)',
  'function symbol() external view returns(string symbol)',
  'function decimals() external view returns(uint8 decimals)',
  'function balanceOf(address _owner) external view returns (uint256 balance)',

  'event Transfer(address indexed from, address indexed to, uint256 value)',
];

export const MULTICALL_ABI = [
  'function aggregate3(tuple(address target, bool allowFailure, bytes callData)[] calls) payable returns (tuple(bool success, bytes returnData)[] returnData)',
  'function tryAggregate(bool requireSuccess, tuple(address target, bytes callData)[] calls) payable returns (tuple(bool success, bytes returnData)[] returnData)',
];

export const UNISWAP_V2_POOL_ABI = [
  'function getReserves() external view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
  'function token0() external view returns (address token0)',
  'function token1() external view returns (address token1)',

  'event Swap(address indexed sender, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out, address indexed to)',
  'event Sync(uint112 reserve0, uint112 reserve1)',
];

export const UNISWAP_V2_ROUTER_ABI = [
  'function getAmountsOut(uint amountIn, address[] memory path) view returns (uint[] memory amounts)',
];

export const UNISWAP_V3_POOL_ABI = [
  'function token0() external view returns (address token0)',
  'function token1() external view returns (address token1)',
  'function slot0() external view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function liquidity() external view returns (uint128 liquidity)',
  'function fee() external view returns (uint24 fee)',
  'function tickSpacing() external view returns (int24 tickSpacing)',
  'function tickBitmap(int16 wordPosition) external view returns (uint256 tickBitmap)',
  'function ticks(int24 tick) external view returns (uint128 liquidityGross, int128 liquidityNet, uint256 feeGrowthOutside0X128, uint256 feeGrowthOutside1X128, int56 tickCumulativeOutside, uint160 secondsPerLiquidityOutsideX128, uint32 secondsOutside, bool initialized)',

  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)',
  'event Mint(address sender, address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)',
  'event Burn(address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)',
];

export const UNISWAP_V3_QUOTER_V1_ABI = [
  'function quoteExactInputSingle(address tokenIn, address tokenOut, uint24 fee, uint256 amountIn, uint160 sqrtPriceLimitX96) external returns (uint256 amountOut)',
  'function quoteExactInput(bytes path, uint256 amountIn) external returns (uint256 amountOut)',
  'function quoteExactOutputSingle(address tokenIn, address tokenOut, uint24 fee, uint256 amountOut, uint160 sqrtPriceLimitX96) external returns (uint256 amountIn)',
  'function quoteExactOutput(bytes path, uint256 amountOut) external returns (uint256 amountIn)',
];

export const UNISWAP_UNIVERSAL_ROUTER_V2_ABI = [
  'function execute(bytes commands, bytes[] inputs) payable',
  'function execute(bytes commands, bytes[] inputs, uint256 deadline) payable',
];

export const ALGEBRA_POOL_ABI = [
  'function token0() external view returns (address token0)',
  'function token1() external view returns (address token1)',
  'function liquidity() external view returns (uint128 liquidity)',
  'function fee() external view returns (uint16 currentFee)',
  'function tickSpacing() external view returns (int24 tickSpacing)',
  'function globalState() external view returns (uint160 price, int24 tick, uint16 lastFee, uint8 pluginConfig, uint16 communityFee, bool unlocked)',
  'function tickTreeRoot() view returns (uint32)',
  'function tickTreeSecondLayer(int16 wordPosition) view returns (uint256)',
  'function tickTable(int16 wordPosition) external view returns (uint256 tickBitmap)',
  'function ticks(int24 tick) external view returns (uint256 liquidityTotal, int128 liquidityNet, int24 prevTick, int24 nextTick, uint256 outerFeeGrowth0Token, uint256 outerFeeGrowth1Token)',

  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 price, uint128 liquidity, int24 tick)',
  'event Mint(address sender, address indexed owner, int24 indexed bottomTick, int24 indexed topTick, uint128 liquidityAmount, uint256 amount0, uint256 amount1)',
  'event Burn(address indexed owner, int24 indexed bottomTick, int24 indexed topTick, uint128 liquidityAmount, uint256 amount0, uint256 amount1)',
];

export const BLACKHOLE_V2_POOL_ABI = [
  'function getReserves() external view returns (uint256 reserve0, uint256 reserve1, uint256 blockTimestampLast)',
  'function token0() external view returns (address token0)',
  'function token1() external view returns (address token1)',
  'function stable() external view returns(bool stable)',
  'function getAmountOut(uint256 amountIn, address tokenIn) external view returns(uint256 amountOut)',

  'event Swap(address indexed sender, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out, address indexed to)',
  'event Sync(uint256 reserve0, uint256 reserve1)',
];

export const BLACKHOLE_V2_POOL_FACTORY_ABI = [
  'function allPairsLength() external view returns (uint)',
  'function allPairs(uint index) external view returns (address)',
  'function getFee(address pairAddress, bool stable) public view returns (uint256 fee)',
];

export const BLACKHOLE_V3_POOL_ABI = [
  ...ALGEBRA_POOL_ABI,
  'function getReserves() external view returns (uint128 reserve0, uint128 reserve1)',
];

const BLACKHOLE_V3_POOL_FACTORY_ABI = [
  'function allPairsLength() external view returns (uint)',
  'function allPairs(uint index) external view returns (address)',
];

export const BLACKHOLE_ROUTER_HELPER_ABI = [
  'function getAmountsOut(uint256 amountIn,(address pair,address from,address to,bool stable,bool concentrated,address receiver)[] routes) returns (uint256[] amounts,uint256[] priceBeforeSwap,uint256[] priceAfterSwap)',
];

export const BLACKHOLE_ROUTER_ABI = [
  'function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, tuple(address pair,address from,address to,bool stable,bool concentrated,address receiver)[] routes, address to, uint256 deadline) external returns (uint256[] memory amounts)',
];

export const PHARAOH_V2_POOL_FACTORY_ABI = [
  'function allPairsLength() external view returns (uint)',
  'function allPairs(uint index) external view returns (address)',
  'function pairFee(address pairAddress) public view returns (uint256 fee)',
];

export const PHARAOH_V2_POOL_ABI = [
  'function getReserves() external view returns (uint256 reserve0, uint256 reserve1, uint256 blockTimestampLast)',
  'function token0() external view returns (address token0)',
  'function token1() external view returns (address token1)',
  'function stable() external view returns(bool stable)',
  'function getAmountOut(uint256 amountIn, address tokenIn) external view returns(uint256 amountOut)',

  'event Swap(address indexed sender, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out, address indexed to)',
  'event Sync(uint256 reserve0, uint256 reserve1)',
];

// Similar to the Uniswap V3 ABI, with the following changes:
// - ticks() method retun data has two additional field, boostedLiquidityGross and boostedLiquidityNet.
// - additinal currentFee() method and FeeAdjustment event.
export const PHARAOH_V3_POOL_ABI = [
  'function token0() external view returns (address token0)',
  'function token1() external view returns (address token1)',
  'function slot0() external view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function liquidity() external view returns (uint128 liquidity)',
  'function fee() external view returns (uint24 fee)',
  'function currentFee() external view returns (uint24 currentFee)',
  'function tickSpacing() external view returns (int24 tickSpacing)',
  'function tickBitmap(int16 wordPosition) external view returns (uint256 tickBitmap)',
  'function ticks(int24 tick) external view returns (uint128 liquidityGross, int128 liquidityNet, uint128 boostedLiquidityGross, int128 boostedLiquidityNet, uint256 feeGrowthOutside0X128, uint256 feeGrowthOutside1X128, int56 tickCumulativeOutside, uint160 secondsPerLiquidityOutsideX128, uint32 secondsOutside, bool initialized)',

  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)',
  'event Mint(address sender, address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)',
  'event Burn(address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)',
  'event FeeAdjustment(uint24 oldFee, uint24 newFee)',
];

// Same as Uniswap V3 Quoter V1
export const PHARAOH_V3_QUOTER_V1_ABI = [
  'function quoteExactInputSingle(address tokenIn,address tokenOut,uint24 fee,uint256 amountIn,uint160 sqrtPriceLimitX96) view returns (uint256)',
];

// Similar to the Uniswap V3 ABI, with the following changes:
// - ticks() method retun data has an additional uint192 rewardPerLiquidityOutsideX64 field at the end.
// - additinal initialFee() method and SetFee event.
export const PANGOLIN_V3_POOL_ABI = [
  'function token0() external view returns (address token0)',
  'function token1() external view returns (address token1)',
  'function slot0() external view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function liquidity() external view returns (uint128 liquidity)',
  'function initialFee() external view returns (uint24 fee)',
  'function fee() external view returns (uint24 fee)',
  'function tickSpacing() external view returns (int24 tickSpacing)',
  'function tickBitmap(int16 wordPosition) external view returns (uint256 tickBitmap)',
  'function ticks(int24 tick) external view returns (uint128 liquidityGross, int128 liquidityNet, uint256 feeGrowthOutside0X128, uint256 feeGrowthOutside1X128, int56 tickCumulativeOutside, uint160 secondsPerLiquidityOutsideX128, uint32 secondsOutside, bool initialized, uint192 rewardPerLiquidityOutsideX64)',

  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)',
  'event Mint(address sender, address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)',
  'event Burn(address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)',
  'event SetFee(uint24 oldFee, uint24 fee)',
];

export const PANGOLIN_V3_QUOTER_ABI = [
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) external returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
];

export const erc20Interface = new Interface(ERC20_ABI);

export const uniswapV2PoolInterface = new Interface(UNISWAP_V2_POOL_ABI);
export const uniswapV2RouterInterface = new Interface(UNISWAP_V2_ROUTER_ABI);

export const uniswapV3PoolInterface = new Interface(UNISWAP_V3_POOL_ABI);
export const uniswapV3QuoterV1Interface = new Interface(UNISWAP_V3_QUOTER_V1_ABI);
export const uniswapUniversalRouterV2Interface = new Interface(UNISWAP_UNIVERSAL_ROUTER_V2_ABI);

export const algebraPoolInterface = new Interface(ALGEBRA_POOL_ABI);

export const blackholeV2PoolInterface = new Interface(BLACKHOLE_V2_POOL_ABI);
export const blackholeV2PoolFactoryInterface = new Interface(BLACKHOLE_V2_POOL_FACTORY_ABI);

export const blackholeV3PoolFactoryInterface = new Interface(BLACKHOLE_V3_POOL_FACTORY_ABI);
export const blackholeV3PoolInterface = new Interface(BLACKHOLE_V3_POOL_ABI);
export const blackholeRouterHelperInterface = new Interface(BLACKHOLE_ROUTER_HELPER_ABI);
export const blackholeRouterInterface = new Interface(BLACKHOLE_ROUTER_ABI);

export const pharaohV2PoolInterface = new Interface(PHARAOH_V2_POOL_ABI);
export const pharaohV2PoolFactoryInterface = new Interface(PHARAOH_V2_POOL_FACTORY_ABI);

export const pharaohV3PoolInterface = new Interface(PHARAOH_V3_POOL_ABI);
export const pharaohV3QuoterV1Interface = new Interface(PHARAOH_V3_QUOTER_V1_ABI);

export const pangolinV3PoolInterface = new Interface(PANGOLIN_V3_POOL_ABI);
export const pangolinV3QuoterInterface = new Interface(PANGOLIN_V3_QUOTER_ABI);
