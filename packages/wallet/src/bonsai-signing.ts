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

function bonsaiEnabled(): boolean {
  return globalThis.ZAFU_EXPERIMENTAL_BONSAI === true;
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
    throw new Error("experimental bonsai is off");
  }
  const issued = await input.store.read(input.keyId);
  const planned = await input.plan(issued, input.ceiling);
  if (planned.next !== issued + 1) {
    throw new Error("bonsai plan next is not the successor");
  }
  await input.store.write(input.keyId, planned.next);
  return input.sign({
    persistedNext: planned.next,
    issued,
    ceiling: input.ceiling,
    request: input.request,
  });
}
