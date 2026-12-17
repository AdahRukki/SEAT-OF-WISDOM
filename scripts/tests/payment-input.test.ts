import assert from "node:assert/strict";
import { test } from "node:test";
import { lagosPaymentDateKey, toPaymentCents, isValidPaymentAmount } from "../../shared/payment-input";
import { recordFeePaymentSchema } from "../../shared/schema";
test("payment date uses Lagos midnight rather than UTC midnight", () => {
  assert.equal(lagosPaymentDateKey(new Date("2026-12-17T23:30:00Z")), "2026-12-18");
});
test("payment amounts are positive, bounded and cent precise", () => {
  assert.equal(toPaymentCents(0.1) + toPaymentCents(0.2), toPaymentCents(0.3));
  for (const n of [0.01, 0.29, 49500, 9999999999.99]) assert.ok(isValidPaymentAmount(n));
  for (const n of [0, -1, Infinity, NaN, 0.001, 10000000000]) assert.equal(isValidPaymentAmount(n), false);
});
test("record payment rejects future Lagos dates and permits today", () => {
  const date = recordFeePaymentSchema.shape.paymentDate;
  assert.ok(date.safeParse(lagosPaymentDateKey()).success);
  assert.equal(date.safeParse("9999-12-31").success, false);
  assert.equal(date.safeParse("2026-02-30").success, false);
});
