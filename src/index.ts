import { config } from 'dotenv';

import { bootstrapCircularArbitrageBot } from './bootstrap/circular-arbitrage';
import logger from './utils/logger';

config({ quiet: true });

async function main() {
  const stop = await bootstrapCircularArbitrageBot();

  const shutdown = async (reason: string) => {
    logger.info({ reason }, 'Shutting down ...');
    await stop();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  process.on('unhandledRejection', (err) => {
    logger.error(err, 'Unhandled rejection');
    process.exit(1);
  });

  process.on('uncaughtException', (err) => {
    logger.error(err, 'Uncaught exception');
    process.exit(1);
  });
}

main().catch((err) => {
  logger.error(err, 'Fatal error');
  process.exit(1);
});
