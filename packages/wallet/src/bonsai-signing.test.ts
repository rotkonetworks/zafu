import { describe, it, expect, afterEach } from "vitest";
import { BonsaiCounterLost, restoreBonsaiCount, signWithBonsaiBudget } from "./bonsai-signing";

afterEach(() => {
  globalThis.ZAFU_EXPERIMENTAL_BONSAI = undefined;
});

describe("signWithBonsaiBudget", () => {
  it("throws and does not write when the flag is off", async () => {
    let writes = 0;
    await expect(
      signWithBonsaiBudget({
        keyId: "key",
        ceiling: 1,
        request: "payload",
        store: {
          async read() {
            return 0;
          },
          async write() {
            writes += 1;
          },
        },
        plan() {
          throw new Error("plan should not run");
        },
        sign() {
          throw new Error("sign should not run");
        },
      }),
    ).rejects.toThrow("experimental bonsai is off");
    expect(writes).toBe(0);
  });

  it("writes the next count before it signs, and stops at ceiling 1", async () => {
    globalThis.ZAFU_EXPERIMENTAL_BONSAI = true;
    let issued = 0;
    const order: string[] = [];
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started: () => void = () => {};
    const writeStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const input = {
      keyId: "key",
      ceiling: 1,
      request: { id: 7 },
      store: {
        async read() {
          order.push("read");
          return issued;
        },
        async write(_keyId: string, next: number) {
          order.push("write");
          started();
          await gate;
          issued = next;
          order.push("write-done");
        },
      },
      async plan(current: number, ceiling: number) {
        order.push("plan");
        if (current >= ceiling) {
          throw new Error("budget");
        }
        return { countUsed: current, next: current + 1, budgetWarning: false };
      },
      async sign(args: { persistedNext: number; request: { id: number } }) {
        order.push("sign");
        expect(args.persistedNext).toBe(1);
        return args.request.id;
      },
    };

    const pending = signWithBonsaiBudget(input);
    await writeStarted;
    expect(order).toEqual(["read", "plan", "write"]);
    release();
    expect(await pending).toBe(7);
    expect(order).toEqual(["read", "plan", "write", "write-done", "sign"]);
    expect(issued).toBe(1);

    await expect(signWithBonsaiBudget(input)).rejects.toThrow(
      "bonsai signature budget exhausted",
    );
    expect(order.filter((step) => step === "write")).toHaveLength(1);
    expect(order.filter((step) => step === "sign")).toHaveLength(1);
    expect(issued).toBe(1);
  });

  it("refuses a plan that is not the successor without writing", async () => {
    globalThis.ZAFU_EXPERIMENTAL_BONSAI = true;
    let writes = 0;
    await expect(
      signWithBonsaiBudget({
        keyId: "key",
        ceiling: 5,
        request: null,
        store: {
          async read() {
            return 2;
          },
          async write() {
            writes += 1;
          },
        },
        plan: () => ({ countUsed: 2, next: 5, budgetWarning: false }),
        sign() {
          throw new Error("sign should not run");
        },
      }),
    ).rejects.toThrow("bonsai plan next is not the successor");
    expect(writes).toBe(0);
  });

  it("does not sign when the counter record is lost", async () => {
    globalThis.ZAFU_EXPERIMENTAL_BONSAI = true;
    let writes = 0;
    await expect(
      signWithBonsaiBudget({
        keyId: "key",
        ceiling: 8,
        request: null,
        store: {
          async read() {
            throw new BonsaiCounterLost();
          },
          async write() {
            writes += 1;
          },
        },
        plan: () => ({ countUsed: 0, next: 1, budgetWarning: false }),
        sign() {
          throw new Error("sign should not run");
        },
      }),
    ).rejects.toBeInstanceOf(BonsaiCounterLost);
    expect(writes).toBe(0);
  });

  it("restores a lost counter and never lowers a stored one", async () => {
    globalThis.ZAFU_EXPERIMENTAL_BONSAI = true;
    let stored: number | undefined;
    const store = {
      async read() {
        if (stored === undefined) {
          throw new BonsaiCounterLost();
        }
        return stored;
      },
      async write(_keyId: string, next: number) {
        stored = next;
      },
    };
    await expect(restoreBonsaiCount(store, "key", 4)).resolves.toBe(4);
    expect(stored).toBe(4);
    await expect(restoreBonsaiCount(store, "key", 2)).resolves.toBe(4);
    expect(stored).toBe(4);
    await expect(restoreBonsaiCount(store, "key", 9)).resolves.toBe(9);
    expect(stored).toBe(9);
  });
});
