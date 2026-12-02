import { test } from "node:test";
import assert from "node:assert/strict";
import { stubBalance, visibleBalances } from "../src/balance-rows.ts";

const rows = [
  {
    id: "deepseek:1:USD",
    accountId: "deepseek:1",
    vendor: "deepseek",
    label: "API balance",
    currency: "USD",
    amount: 0,
    notice: null,
  },
  {
    id: "deepseek:1:CNY",
    accountId: "deepseek:1",
    vendor: "deepseek",
    label: "API balance",
    currency: "CNY",
    amount: 9.92,
    notice: null,
  },
];

test("balance row settings hide and order currencies independently within an account", () => {
  assert.deepEqual(
    visibleBalances(rows).map((r) => r.currency),
    ["USD", "CNY"],
  );
  assert.deepEqual(
    visibleBalances(rows, { rows: [rows[1].id, rows[0].id] }).map(
      (r) => r.currency,
    ),
    ["CNY", "USD"],
  );
  assert.deepEqual(
    visibleBalances(rows, { hiddenRows: [rows[0].id] }).map((r) => r.currency),
    ["CNY"],
  );
  assert.deepEqual(
    visibleBalances(rows, { hiddenRows: rows.map((r) => r.id) }),
    [],
  );
  assert.deepEqual(
    visibleBalances(rows, { hiddenAccounts: ["deepseek:1"] }),
    [],
  );
  assert.deepEqual(
    visibleBalances(rows, {
      rows: ["temporarily-missing"],
      hiddenRows: ["temporarily-missing"],
    }).map((r) => r.currency),
    ["USD", "CNY"],
  );
});

test("DeepSeek's stub prints its balance in whole units, rounded half up", () => {
  const cny = (amount: number) =>
    ({ ...rows[0], id: "d:CNY", currency: "CNY", amount }) as never;
  assert.equal(stubBalance([cny(810.77)], "zh"), "¥811");
  assert.equal(stubBalance([cny(8.49)], "zh"), "¥8");
  assert.equal(stubBalance([], "zh"), null);
});

// DeepSeek's balance on its card, in the same row as the other agents'
// windows (#640): its name, the amount, and when it runs out at this pace.
test("a balance row names it, prints the amount and when it runs out", async () => {
  const { balanceLine } = await import("../src/balance-rows.ts");
  const now = Date.parse("2026-12-02T00:00:00Z");
  const account = {
    ...rows[1],
    label: "API 余额",
    amount: 120.5,
    metrics: {
      periods: {
        day: { runsOutAt: "2026-12-12T03:00:00Z" },
      },
    },
  } as never;
  assert.deepEqual(balanceLine(account, "zh", now), {
    name: "API 余额",
    value: "¥120.50",
    detail: "约 10 天用完",
  });
  assert.equal(
    balanceLine({ ...rows[1], label: "" } as never, "zh", now).name,
    "余额",
  );
  assert.equal(balanceLine(rows[1] as never, "zh", now).detail, null);
  const soon = {
    ...rows[1],
    metrics: { periods: { day: { runsOutAt: "2026-12-02T05:00:00Z" } } },
  } as never;
  assert.equal(balanceLine(soon, "zh", now).detail, "不到 1 天用完");
  assert.equal(balanceLine(account, "en", now).detail, "About 10 days left");
});
