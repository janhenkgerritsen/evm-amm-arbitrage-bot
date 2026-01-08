import { FetchRequest, JsonRpcProvider, Networkish } from 'ethers';

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function createSemaphore(max: number) {
  let available = max;
  const queue: Array<() => void> = [];

  async function acquire() {
    if (available > 0) {
      available--;
      return;
    }
    await new Promise<void>((resolve) => queue.push(resolve));
    available--;
  }

  function release() {
    available++;
    const next = queue.shift();
    if (next) next();
  }

  return { acquire, release };
}

// Simple "leaky bucket" rate limiter: enforce minimum interval between starts
function createSpacer(minIntervalMs: number) {
  let nextAllowedAt = 0;

  return async function waitTurn() {
    const now = Date.now();
    const waitMs = Math.max(0, nextAllowedAt - now);
    // Reserve the next slot *before* sleeping to serialize properly
    nextAllowedAt = Math.max(nextAllowedAt, now) + minIntervalMs;
    if (waitMs > 0) await sleep(waitMs);
  };
}

export class ThrottledJsonRpcProvider extends JsonRpcProvider {
  private sem;
  private waitTurn;

  constructor(
    httpUrl: string,
    network?: Networkish,
    options?: { maxConcurrent: number; maxRps: number },
  ) {
    const req = new FetchRequest(httpUrl);

    req.setThrottleParams({ slotInterval: 250, maxAttempts: 12 });

    super(req, network);

    this.sem = createSemaphore(options?.maxConcurrent ?? 4);
    this.waitTurn = createSpacer(Math.ceil(1000 / (options?.maxRps ?? 10)));
  }

  override async send(method: string, params: Array<unknown>): Promise<unknown> {
    // First rate-limit on "start", then concurrency gate
    await this.waitTurn();
    await this.sem.acquire();
    try {
      return await super.send(method, params);
    } finally {
      this.sem.release();
    }
  }
}
