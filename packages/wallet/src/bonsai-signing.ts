declare global {
  var ZAFU_EXPERIMENTAL_BONSAI: boolean | undefined;
}

export interface BonsaiCountStore {
  read(keyId: string): Promise<number>;
  write(keyId: string, next: number): Promise<void>;
}

export interface BonsaiPlanResult {
  countUsed: number;
  next: number;
  budgetWarning: boolean;
}

export interface BonsaiSigningInput<Request, Signed> {
  keyId: string;
  ceiling: number;
  request: Request;
  store: BonsaiCountStore;
  plan: (issued: number, ceiling: number) => BonsaiPlanResult | Promise<BonsaiPlanResult>;
  sign: (input: {
    persistedNext: number;
    issued: number;
    ceiling: number;
    request: Request;
  }) => Signed | Promise<Signed>;
}

const HARD_STOP = 2 ** 20;

function bonsaiEnabled(): boolean {
  return globalThis.ZAFU_EXPERIMENTAL_BONSAI === true;
}

let turn: Promise<void> = Promise.resolve();

function exclusive<T>(run: () => Promise<T>): Promise<T> {
  const result = turn.then(run, run);
  turn = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function checkBudget(issued: number, ceiling: number): void {
  if (!Number.isSafeInteger(issued) || issued < 0) {
    throw new Error('bonsai counter');
  }
  if (!Number.isSafeInteger(ceiling) || ceiling < 1 || ceiling > HARD_STOP) {
    throw new Error('bonsai ceiling must be 1..=2^20');
  }
  if (issued >= ceiling) {
    throw new Error('bonsai signature budget exhausted');
  }
}

/** The count record is gone after the key was created. Returning 0 would reuse a one-time index. */
export class BonsaiCounterLost extends Error {
  constructor() {
    super('bonsai counter file is missing');
    this.name = 'BonsaiCounterLost';
  }
}

/**
 * Set the reserved count to at least `floor`. A lost record takes `floor`
 * as the attested count. A present record never goes down.
 * A store that has never had a record returns 0 from `read`. A store whose
 * record disappeared must reject `read` with {@link BonsaiCounterLost}.
 */
export async function restoreBonsaiCount(
  store: BonsaiCountStore,
  keyId: string,
  floor: number,
): Promise<number> {
  if (!bonsaiEnabled()) {
    throw new Error('experimental bonsai is off');
  }
  if (!Number.isSafeInteger(floor) || floor < 0 || floor > HARD_STOP) {
    throw new Error('bonsai restore floor');
  }
  return exclusive(async () => {
    let current: number | undefined;
    try {
      current = await store.read(keyId);
    } catch (err) {
      if (!(err instanceof BonsaiCounterLost)) {
        throw err;
      }
    }
    if (current !== undefined && !Number.isSafeInteger(current)) {
      throw new Error('bonsai counter');
    }
    const next = current === undefined ? floor : Math.max(current, floor);
    if (current !== next) {
      await store.write(keyId, next);
    }
    return next;
  });
}

/**
 * Persist the next signature count, then sign once.
 * The flag is off unless the extension build set it. The request is opaque
 * to this function; the injected signer decides what it signs.
 */
export async function signWithBonsaiBudget<Request, Signed>(
  input: BonsaiSigningInput<Request, Signed>,
): Promise<Signed> {
  if (!bonsaiEnabled()) {
    throw new Error('experimental bonsai is off');
  }
  return exclusive(async () => {
    const issued = await input.store.read(input.keyId);
    checkBudget(issued, input.ceiling);
    const planned = await input.plan(issued, input.ceiling);
    if (planned.next !== issued + 1) {
      throw new Error('bonsai plan next is not the successor');
    }
    await input.store.write(input.keyId, planned.next);
    return input.sign({
      persistedNext: planned.next,
      issued,
      ceiling: input.ceiling,
      request: input.request,
    });
  });
}
