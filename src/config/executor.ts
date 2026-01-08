import path from 'path';

import { asBool, optional, required } from './env';
import { getLogDir } from './logging';

export type ExecutorConfig = {
  executorAddress: string;
  minProfit: string;
  logFile: string; // resolved file path
};

export function getExecutorConfig(): ExecutorConfig | null {
  const executorEnabled = asBool(optional('EXECUTOR_ENABLED'), false);

  if (!executorEnabled) return null;

  const logFile = optional('EXECUTION_LOG_FILE') ?? path.join(getLogDir(), 'executions.jsonl');

  return {
    executorAddress: required('EXECUTOR_ADDRESS'),
    minProfit: required('EXECUTOR_MIN_PROFIT'),
    logFile,
  };
}
