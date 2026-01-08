import pino, { Logger } from 'pino';

import { getLoggerConfig } from '../config';

interface LoggerOptions {
  level?: string;
  toConsole?: boolean;
  toFile?: string | null;
}

function createLogger(options: LoggerOptions = {}): Logger {
  const { level = 'info', toConsole = true, toFile = null } = options;

  const targets: pino.TransportTargetOptions[] = [];

  if (toConsole) {
    targets.push({
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:standard' },
    });
  }

  if (toFile) {
    targets.push({
      target: 'pino/file',
      options: { destination: toFile },
    });
  }

  const baseOptions: pino.LoggerOptions = { level };

  if (targets.length > 0) {
    return pino({ ...baseOptions, transport: { targets } });
  }

  return pino(baseOptions);
}

const logger = createLogger(getLoggerConfig());

export default logger;
