import path from 'path';

import { asBool, optional } from './env';

export type LoggerConfig = {
  level: string;
  toConsole: boolean;
  toFile: string | null; // resolved file path, or null when disabled
};

export function getLogDir() {
  return optional('LOG_DIR') ?? './logs';
}

export function getLoggerConfig(): LoggerConfig {
  const logLevel = asLogLevel(optional('LOG_LEVEL'), 'info');
  const logToConsole = asBool(optional('LOG_TO_CONSOLE'), true);
  const logToFile = asBool(optional('LOG_TO_FILE'), false);
  const logFile = optional('LOG_FILE'); // optional override (only used when logToFile=true)

  const toFile = logToFile ? (logFile ?? path.join(getLogDir(), 'app.log')) : null;

  return {
    level: logLevel,
    toConsole: logToConsole,
    toFile,
  };
}

function asLogLevel(v: string | undefined, defaultValue: string): string {
  return v && v.trim() ? v.trim() : defaultValue;
}
