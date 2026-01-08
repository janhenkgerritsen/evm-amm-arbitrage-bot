export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutInMs: number,
  timeoutErrorMessage = 'timeout',
): Promise<T> {
  let timeout: NodeJS.Timeout;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new Error(timeoutErrorMessage)), timeoutInMs);
  });

  try {
    const result = (await Promise.race([promise, timeoutPromise])) as T;

    return result;
  } finally {
    clearTimeout(timeout!);
  }
}

export async function delay(delayInMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayInMs));
}
