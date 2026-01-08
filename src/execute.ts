import {
  AbiCoder,
  BytesLike,
  ethers,
  formatUnits,
  Interface,
  parseUnits,
  TransactionReceipt,
  TransactionRequest,
} from 'ethers';
import pino from 'pino';

import { ExecutorConfig } from './config';
import { erc20Interface } from './config/abi';
import { getProtocol } from './protocols';
import { formatRoute, getRouteId } from './route';
import {
  ChainState,
  ExecutorRoute,
  Route,
  RouteSimulationResult,
  RouteSimulationsForExecution,
} from './types';
import { asErrorMessage, serializeError } from './utils/errors';
import { isRecord } from './utils/helpers';
import { logToFileAsJson, toJSON } from './utils/json';
import { getMailer } from './utils/mailer';

const EXECUTOR_ABI = [
  'error NotOwner()',
  'error InvalidOwner()',
  'error EmptyRoute()',
  'error InvalidRouteStartToken()',
  'error InvalidRouteEndToken()',
  'error InsufficientInputBalance()',
  'error InvalidStepType()',
  'error InvalidRouteTokenFlow()',
  'error NoProfit()',
  'error V3CallbackNotInProgress()',
  'error V3CallbackInvalidSender()',
  'error V3CallbackTokenMismatch()',
  'error V3CallbackReentrancy()',

  'function executeRoute((uint256 amountIn,address profitToken,(uint8 stepType,bytes data)[] steps) route) returns (uint256 profit)',
];

export interface Executor {
  execute(
    simulations: RouteSimulationsForExecution[],
    chainState: ChainState,
    winningProvider: string,
  ): Promise<void>;
}

export type MakeExecutorDeps = {
  config: ExecutorConfig;
  signer: ethers.Signer;
  providers: Record<string, ethers.Provider>;
  logger: pino.Logger;
};

export function makeExecutor({ config, signer, providers, logger }: MakeExecutorDeps): Executor {
  let executing = false;

  async function execute(
    simulations: RouteSimulationsForExecution[],
    chainState: ChainState,
    winningProvider: string,
  ): Promise<void> {
    if (simulations.length === 0) {
      return;
    }

    if (executing) {
      logger.info(`Skipping execution, already executing another trade`);
      return;
    }

    const bestSimulation = simulations
      .map((simulation) => {
        const bestRouteResult = simulation.results.reduce((best, result) =>
          result.profit > best.profit ? result : best,
        );

        return {
          route: simulation.route,
          simulationResult: {
            amountIn: bestRouteResult.amountIn,
            amountOut: bestRouteResult.amountOut,
            profit: bestRouteResult.profit,
            hopAmounts: bestRouteResult.hopAmounts,
          },
        };
      })
      .reduce((best, routeResult) =>
        routeResult.simulationResult.profit > best.simulationResult.profit ? routeResult : best,
      );

    logger.info(
      `Found best route to execute route=${formatRoute(
        bestSimulation.route,
      )} amountIn=${formatUnits(
        bestSimulation.simulationResult.amountIn,
        bestSimulation.route.tokenIn.decimals,
      )} simulatedAmountOut=${formatUnits(
        bestSimulation.simulationResult.amountOut,
        bestSimulation.route.tokenOut.decimals,
      )} expectedProfit=${formatUnits(
        bestSimulation.simulationResult.profit,
        bestSimulation.route.tokenOut.decimals,
      )}`,
    );

    const minProfit = parseUnits(config.minProfit, bestSimulation.route.tokenOut.decimals);

    if (bestSimulation.simulationResult.profit < minProfit) {
      logger.info(`Not executing route, it does not meet the minimum amount of profit`);
      return;
    }

    void executeRoute(
      bestSimulation.route,
      bestSimulation.simulationResult,
      chainState,
      winningProvider,
    );
  }

  const executorInterface = new Interface(EXECUTOR_ABI);
  async function executeRoute(
    route: Route,
    simulationResult: RouteSimulationResult,
    chainState: ChainState,
    winningProvider: string,
  ): Promise<void> {
    executing = true;

    try {
      const executorRoute: ExecutorRoute = {
        amountIn: simulationResult.amountIn,
        profitToken: route.tokenOut.address,
        steps: [],
      };

      for (const hop of route.hops) {
        executorRoute.steps.push({
          stepType: getProtocol(hop.protocol).executorStepType,
          data: AbiCoder.defaultAbiCoder().encode(
            ['address', 'address', 'address'],
            [hop.pool, hop.tokenIn, hop.tokenOut],
          ),
        });
      }

      const data = executorInterface.encodeFunctionData('executeRoute', [executorRoute]);

      const walletAddress = await signer.getAddress();
      const provider = providers[winningProvider];
      const nonce = await provider.getTransactionCount(walletAddress, 'pending');
      const { maxFeePerGas, maxPriorityFeePerGas } = await getTransactionFees(provider);

      let unsignedTx: TransactionRequest = {
        to: config.executorAddress,
        from: walletAddress,
        data,
        maxFeePerGas,
        maxPriorityFeePerGas,
        nonce,
      };

      try {
        // The function populateTransaction will call eth_estimateGas and set gasLimit for the transaction based on the result.
        // This will throw an error if the transaction is invalid, for example if it will revert for an IOA error.
        // The function sets some other required fields like chainId, transaction type and from address as well.
        unsignedTx = await signer.populateTransaction(unsignedTx);
      } catch (err) {
        const data = getErrorData(err);
        let decoded = 'Unknown';

        if (data) {
          try {
            const parsed = executorInterface.parseError(data);
            if (parsed) {
              decoded = parsed.name;
            }
          } catch {
            decoded = `Raw: ${data}`;
          }
        }

        throw withFailReason(new Error(`populateTransaction reverted with ${decoded}`), decoded);
      }

      const signedTx = await signer.signTransaction(unsignedTx);

      const response = await broadcastTransactionToAllProviders(signedTx);
      const receipt = await waitForReceiptFromAnyProvider(response.hash);

      if (receipt.status !== 1) {
        const reason = await decodeExecutorRevertFromReceipt(
          providers[winningProvider],
          receipt.hash,
        );

        throw withFailReason(
          new Error(
            `Transaction mined but reverted (status=0) hash=${receipt.hash} reason=${reason}`,
          ),
          reason ?? '',
        );
      }

      const actualAmountOut = getTokensReceived(
        receipt,
        route.tokenOut.address,
        config.executorAddress,
      );
      const gasCostWei = receipt.gasUsed * receipt.gasPrice;

      const tradeInfo = {
        success: true,
        hash: receipt.hash,
        timestamp: Date.now(),
        block: receipt.blockNumber,
        simulationBlock: chainState.blockNumber,
        amountIn: simulationResult.amountIn,
        expectedAmountOut: simulationResult.amountOut,
        actualAmountOut: actualAmountOut,
        profitGross: actualAmountOut - simulationResult.amountIn,
        profitNet: actualAmountOut - simulationResult.amountIn - gasCostWei,
        routeId: getRouteId(route),
        route: formatRoute(route),
        gasUsed: receipt.gasUsed,
        gasPrice: receipt.gasPrice,
        gasCostWei: gasCostWei,
      };

      logger.info(tradeInfo, 'Successful trade');
      logToFileAsJson(config.logFile, tradeInfo);
      getMailer().sendMail('Successful trade', toJSON(tradeInfo, 4));
    } catch (err) {
      const reason = getFailReason(err);
      const tradeInfo = {
        success: false,
        timestamp: Date.now(),
        reason: reason ?? 'Unknown',
        simulationBlock: chainState.blockNumber,
        amountIn: simulationResult.amountIn,
        expectedAmountOut: simulationResult.amountOut,
        routeId: getRouteId(route),
        route: formatRoute(route),
        error: serializeError(err),
      };

      logger.error(tradeInfo, 'Trade failed');
      logToFileAsJson(config.logFile, tradeInfo);

      if (reason !== 'NoProfit') {
        getMailer().sendMail('Trade failed', toJSON(tradeInfo, 4));
      }
    } finally {
      executing = false;
    }
  }

  async function broadcastTransactionToAllProviders(
    signedTx: string,
  ): Promise<ethers.TransactionResponse> {
    const broadcasts = Object.entries(providers).map(async ([providerId, provider]) => {
      try {
        const response = await provider.broadcastTransaction(signedTx);
        logger.info(
          `Broadcast success provider=${providerId} hash=${response.hash} maxFeePerGas=${response.maxFeePerGas} maxPriorityFeePerGas=${response.maxPriorityFeePerGas}`,
        );

        return response;
      } catch (err) {
        logger.error(
          {
            providerId,
            error: err,
          },
          'Broadcast error',
        );

        throw err;
      }
    });

    try {
      return await Promise.any(broadcasts);
    } catch {
      throw new Error('All broadcasts failed');
    }
  }

  async function waitForReceiptFromAnyProvider(
    hash: string,
    confirmations = 1,
    timeoutMs = 20_000,
  ): Promise<TransactionReceipt> {
    const waiters = Object.entries(providers).map(async ([providerId, provider]) => {
      const receipt = await provider.waitForTransaction(hash, confirmations, timeoutMs);

      if (receipt) {
        logger.info(`Received transaction receipt provider=${providerId}`);
        return receipt;
      }

      throw new Error(`waitForTransaction returned null provider=${providerId}`);
    });

    try {
      return await Promise.any(waiters);
    } catch {
      throw new Error('Received no transaction receipt from any of the providers');
    }
  }

  async function decodeExecutorRevertFromReceipt(
    provider: ethers.Provider,
    txHash: string,
  ): Promise<string | undefined> {
    const tx = await provider.getTransaction(txHash);
    if (!tx || !tx.blockNumber) {
      return undefined;
    }

    try {
      // This call will revert, but it will contain revert data
      await provider.call({
        to: tx.to!,
        from: tx.from!,
        data: tx.data!,
        blockTag: tx.blockNumber,
      });

      return undefined; // no revert, which should not happen
    } catch (err) {
      const data = getErrorData(err);
      if (!data) {
        return asErrorMessage(err) ?? 'Reverted (no data)';
      }

      try {
        const parsed = executorInterface.parseError(data);
        // for example "NoProfit", "InvalidRouteTokenFlow", ...
        if (parsed) {
          return parsed.name;
        } else {
          return 'Reverted (could not parse error)';
        }
      } catch {
        return `Unknown error, raw data: ${data}`;
      }
    }
  }

  return {
    execute,
  };
}

async function getTransactionFees(
  provider: ethers.Provider,
): Promise<{ maxFeePerGas: bigint; maxPriorityFeePerGas: bigint }> {
  const feeData = await provider.getFeeData();

  // Try to get the real baseFeePerGas from the latest block.
  let baseFee: bigint = 0n;
  try {
    const latest = await provider.getBlock('latest');
    if (latest && latest.baseFeePerGas != null) {
      baseFee = latest.baseFeePerGas;
    }
  } catch {
    /* ignore */
  }

  // Fallback if baseFeePerGas is not available
  if (baseFee === 0n) {
    baseFee = feeData.gasPrice ?? 0n;
  }

  const suggestedPriority: bigint = feeData.maxPriorityFeePerGas ?? 1n;
  const priority = suggestedPriority * 3n;

  // Fee cap based on baseFee, add priority fee to that to make sure it's not capped.
  const feeCapFromBase = baseFee * 2n;
  const maxFee = feeCapFromBase + priority;

  const safePriority = priority > 0n ? priority : 1n;
  const safeMaxFee = maxFee >= safePriority ? maxFee : baseFee + safePriority;

  return {
    maxFeePerGas: safeMaxFee,
    maxPriorityFeePerGas: safePriority,
  };
}

function getTokensReceived(
  receipt: TransactionReceipt,
  tokenAddress: string,
  receiverAddress: string,
): bigint {
  const received = receipt.logs.filter(
    (log) => log.address.toLowerCase() === tokenAddress.toLowerCase(),
  );

  let total = 0n;
  for (const log of received) {
    const parsed = erc20Interface.parseLog(log);

    if (
      parsed &&
      parsed.name === 'Transfer' &&
      parsed.args.to.toLowerCase() === receiverAddress.toLowerCase()
    ) {
      total += parsed.args.value;
    }
  }

  return total;
}

function getErrorData(err: unknown): BytesLike | undefined {
  if (!isRecord(err)) return undefined;

  const direct = err.data;
  if (typeof direct === 'string' || direct instanceof Uint8Array) return direct;

  const nested = err.error;
  if (isRecord(nested)) {
    const nestedData = nested.data;
    if (typeof nestedData === 'string' || nestedData instanceof Uint8Array) return nestedData;
  }

  return undefined;
}

function withFailReason<E extends Error>(err: E, reason: string): E & { failReason: string } {
  (err as E & { failReason: string }).failReason = reason;
  return err as E & { failReason: string };
}

function getFailReason(err: unknown): string | undefined {
  if (!isRecord(err)) return undefined;
  const fr = err.failReason;
  return typeof fr === 'string' ? fr : undefined;
}
