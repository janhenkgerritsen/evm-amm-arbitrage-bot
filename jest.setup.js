function isDebugging() {
  return (
    process.execArgv.some((arg) => arg.includes('--inspect')) ||
    process.env.NODE_OPTIONS?.includes('--inspect') ||
    !!process.env.VSCODE_INSPECTOR_OPTIONS ||
    process.env.DEBUG === 'true'
  );
}

const DEBUG_TIMEOUT = 300_000; // 5 minutes

if (isDebugging()) {
  jest.setTimeout(DEBUG_TIMEOUT);
  console.log(`Jest timeout increased to ${DEBUG_TIMEOUT / 1000}s (debug mode)`);
}

global.setTestTimeout = function (ms) {
  if (isDebugging()) {
    // Ignore in debug mode
    return;
  }

  jest.setTimeout(ms);
};
