import { ethers, JsonRpcProvider } from 'ethers';

import { getExecutorConfig, getPrivateKey, getRpcConfig, getSimulatorConfig } from '../config';
import { makeExecutor } from '../execute';
import { makeProcessor } from '../processing';
import { getProtocol } from '../protocols';
import { findCircularRoutes, getPoolToRoutesMap } from '../route';
import { makeCircularArbitrageSimulator } from '../simulate';
import { applyLogs, cloneChainState, initializeState, validateChainState } from '../state';
import { ChainState } from '../types';
import logger from '../utils/logger';
import { makeManagedWebsocket, ManagedWebSocket } from '../utils/managed-web-socket';
import { ThrottledJsonRpcProvider } from '../utils/throttled-json-rpc-provider';
import { delay } from '../utils/timing';
import { getToken } from '../utils/tokens';

export async function bootstrapCircularArbitrageBot() {
  const rpcConfig = getRpcConfig();
  const providers: Record<string, ethers.Provider> = Object.fromEntries(
    rpcConfig.providers.map((p) => [
      p.id,
      new JsonRpcProvider(p.httpUrl, {
        name: rpcConfig.chain,
        chainId: rpcConfig.chainId,
      }),
    ]),
  );

  // Retrieving initial state makes a lot of requests,
  // so use a throttled JsonRpcProvider to make these requests
  // to prevent rate limiting errors.
  const initProviderId = rpcConfig.providers[0].id;
  const initProvider = new ThrottledJsonRpcProvider(
    rpcConfig.providers[0].httpUrl,
    { name: rpcConfig.chain, chainId: rpcConfig.chainId },
    {
      maxConcurrent: 10,
      maxRps: 25,
    },
  );

  const websockets: Record<string, ManagedWebSocket> = Object.fromEntries(
    rpcConfig.providers.map((p) => [
      p.id,
      makeManagedWebsocket({
        chain: rpcConfig.chain,
        url: p.wsUrl,
        logger,
        keepAliveIntervalMs: rpcConfig.websocket.keepAliveIntervalMs,
        openTimeoutMs: rpcConfig.websocket.openTimeoutMs,
        probeTimeoutMs: rpcConfig.websocket.probeTimeoutMs,
      }),
    ]),
  );

  const wallet = new ethers.Wallet(getPrivateKey(), initProvider);

  const executorConfig = getExecutorConfig();
  const executor = executorConfig
    ? makeExecutor({
        config: executorConfig,
        signer: wallet,
        providers,
        logger,
      })
    : null;

  for (const websocket of Object.values(websockets)) {
    await websocket.start();
  }

  const protocols = ['BlackholeV2', 'BlackholeV3', 'PharaohV2', 'PharaohV3', 'PangolinV3'].map(
    (p) => getProtocol(p),
  );

  const tokenBlacklist: Set<string> = new Set([
    // FBOMB - Looks like they have some buy/sell tax, which results in errors if included in multi-hop swaps
    '0x5C09A9cE08C4B332Ef1CC5f7caDB1158C32767Ce'.toLowerCase(),
  ]);

  const chainState = await initializeState({
    provider: initProvider,
    protocols,
    tokenBlacklist,
  });

  logger.info(`Initialized state pools=${chainState.pools.size} block=${chainState.blockNumber}`);

  const simulatorConfig = getSimulatorConfig();
  const startToken = await getToken(simulatorConfig.startTokenAddress, initProvider);
  const circularRoutes = findCircularRoutes({
    chain: rpcConfig.chain,
    pools: chainState.pools,
    start: startToken,
    maxHops: 3,
  });

  const routes = [...circularRoutes];
  const poolsToRoutesMap = getPoolToRoutesMap(routes);

  logger.info(
    `Initialized routes chain=${chainState.chain} count=${
      routes.length
    } invalid=${circularRoutes.length - routes.length}`,
  );

  const simulator = makeCircularArbitrageSimulator({
    config: simulatorConfig,
    startToken,
    poolsToRoutesMap,
  });

  const addresses = Array.from(chainState.pools.keys());
  const topics = Array.from(chainState.pools.values()).flatMap((s) => s.topics);
  const processor = makeProcessor({
    filter: {
      addresses,
      topics: Array.from(new Set<string>(topics)),
    },
    providers,
  });

  // --- Block listener (multi-RPC, race-the-block, single-flight loop) ---
  //
  // Overview
  // - Listen to multiple WebSocket providers in parallel.
  // - The first provider that reports a higher block becomes the "winner" for that height.
  // - We always process only the *latest* seen block (no backlog).
  // - Logs are fetched from the winner *if it has accepted the block*; otherwise we fetch from
  //   the first provider that already accepts that block. This avoids cross-provider skew while
  //   still taking the earliest available logs.
  //
  // Head gate (provider-agnostic, no error parsing)
  // - Some providers announce `newHeads` before their logs/indexer are ready.
  // - Before calling `getLogs`, we check "accepted head" per provider via `getBlockNumber()`,
  //   cached/throttled per provider. If `acceptedHead < target`, we skip this iteration.
  // - If the winner isn’t ready yet, we probe the other providers and pick the first that is.
  //   This prevents "unfinalized / last accepted" errors without relying on message strings.
  // - This functionality is implemented in methods in the processing module.
  //
  // Execution model
  // - Tight async `while` loop with a small sleep instead of `setInterval`:
  //   * No overlap/re-entrancy: the next iteration is scheduled after the current finishes.
  //   * Natural backpressure: cadence adapts if an iteration takes longer (no timer pile-ups).
  //   * Lower jitter and simpler reasoning.
  // - Each iteration snapshots `latestSeenBlock` and its `winner`, then calls `processBlocks(winner, target)`.
  // - If a newer block arrives mid-iteration, a quick freshness check drops the in-flight work;
  //   the next loop will prefer the newer block.
  // - New block arrivals abort any in-flight simulation via an `AbortController`.
  //
  // State updates & simulation
  // - Under a short mutex: (1) apply logs to the live ChainState, (2) bump `blockNumber`,
  //   (3) clone a snapshot for simulation/validation.
  // - Simulations run fire-and-forget with their own `.catch` handler and can be cancelled
  //   by the abort signal from the latest head.
  //
  // Validation (periodic)
  // - We keep a snapshot (`validationSnapshot`) and only validate when its `blockNumber` is
  //   <= the initProvider's latest accepted block to avoid "unfinalized data" errors.

  let latestSeenBlock = chainState.blockNumber;
  let lastProcessedBlock = chainState.blockNumber;
  let winnerForLatestBlock: string | null = null;
  let abortController: AbortController | null = null;
  let validationSnapshot: ChainState | null = null;
  let latestInitProviderBlock = chainState.blockNumber;

  // Receive new block numbers through WebSockets
  for (const [providerId, websocket] of Object.entries(websockets)) {
    websocket.provider.on('block', (blockNumber: number) => {
      if (blockNumber > latestSeenBlock) {
        latestSeenBlock = Math.max(latestSeenBlock, blockNumber);
        winnerForLatestBlock = providerId;

        abortController?.abort();
        abortController = null;

        logger.info(`Received block ${blockNumber} provider=${providerId}`);
      }

      // Validation can only run if validationSnapshot.blockNumber <= latestInitProviderBlock.
      // Otherwise there will be "cannot query unfinalized data" RPC errors.
      if (providerId === initProviderId) {
        latestInitProviderBlock = blockNumber;
      }
    });
  }

  let stopped = false;
  async function loop(intervalMs: number): Promise<void> {
    while (!stopped) {
      const loopStart = Date.now();
      const winner = winnerForLatestBlock;
      const blockNumber = latestSeenBlock;

      if (blockNumber > lastProcessedBlock && winner != null) {
        try {
          await processBlocks(winner, blockNumber);
        } catch (err) {
          logger.error(err, `Error while processing block=${blockNumber} provider=${winner}`);

          // Prefer full restart on critical failure (process manager handles restart).
          process.exit(1);
        }
      }

      const elapsed = Date.now() - loopStart;
      await delay(Math.max(0, intervalMs - elapsed));
    }
  }

  function stopLoop(): void {
    stopped = true;
  }

  void loop(15);

  async function processBlocks(winner: string, blockNumber: number): Promise<void> {
    if (blockNumber !== latestSeenBlock) {
      return;
    }

    const fromBlock = lastProcessedBlock ? lastProcessedBlock + 1 : blockNumber;
    if (fromBlock > blockNumber) {
      return;
    }

    const logResult = await processor.getLogs(fromBlock, blockNumber, winner);

    if (logResult === null) {
      // Could not retrieve logs, because none of the providers
      // recognize the blockNumber as an accepted block.
      // Exit and retry on the next tick of the loop.
      return;
    }

    const { source, logs } = logResult;

    logger.info(
      `Retrieved logs chain=${chainState.chain} blockFrom=${fromBlock} blockTo=${blockNumber} source=${source} logCount=${logs.length}`,
    );

    if (blockNumber !== latestSeenBlock) {
      logger.info(`New block arrived while retrieving logs`);
      return;
    }

    const { chainStateCopy, updatedPools } = await chainState.mutex.runExclusive(async () => {
      // chainState.blockNumber must be updated before simulations
      // to ensure the simulator operates on the latest known state
      // and to prevent re-simulating outdated blocks after async delays.
      chainState.blockNumber = lastProcessedBlock = blockNumber;

      const updatedPools = applyLogs(chainState, logs);
      const chainStateCopy = await cloneChainState(chainState);

      return {
        chainStateCopy,
        updatedPools,
      };
    });

    if (updatedPools.size > 0) {
      logger.info(`Found updated pools count=${updatedPools.size}`);

      // Fire-and-forget simulation: run asynchronously without awaiting
      abortController = new AbortController();
      void simulator
        .simulate(chainStateCopy, updatedPools, abortController?.signal)
        .then((simulationsForExecution) => {
          if (simulationsForExecution.length === 0) {
            logger.info(`Found no simulations to execute.`);
            return;
          }

          if (latestSeenBlock > chainStateCopy.blockNumber) {
            logger.info('Skipping execution, new block arrived during simulation');
            return;
          }

          if (executor !== null) {
            // Fire-and-forget execution: run asynchronously without awaiting
            void executor.execute(simulationsForExecution, chainStateCopy, source);
          }
        })
        .catch((error) => {
          // Errors will not be caught by the surrounding try/catch block,
          // because simulate is fire-and-forget and runs in another call stack.
          // So it needs its own error handling.
          logger.error(error, `Error during simulate()`);
          process.exit(1);
        });
    }

    validationSnapshot = chainStateCopy;

    const block = await providers[source].getBlock(blockNumber);

    if (block) {
      logger.info(
        `Processed block=${blockNumber} provider=${source} latency=${(
          Date.now() -
          block.timestamp * 1000
        ).toFixed(0)}ms`,
      );
    }
  }

  // Periodically check if the state is still valid and no drift occurred.
  // This could happen from errors in application logic, missed events,
  // chain reorgs and other unforeseen errors.
  // Runs every 15 minutes and throws an error to force restart if state is incorrect.
  const validationInterval = setInterval(async () => {
    if (validationSnapshot === null) {
      return;
    }

    while (validationSnapshot.blockNumber > latestInitProviderBlock) {
      await delay(250);
    }

    logger.info(
      `Validating pool states chain=${validationSnapshot.chain} block=${validationSnapshot.blockNumber}`,
    );

    await validateChainState(validationSnapshot, initProvider);
  }, 900_000);

  return async function stop() {
    stopLoop();
    clearInterval(validationInterval);

    for (const websocket of Object.values(websockets)) {
      await websocket.stop();
    }
  };
}
