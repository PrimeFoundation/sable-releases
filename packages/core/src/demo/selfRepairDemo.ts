/**
 * SELF-REPAIR DEMO FIXTURE — safe to delete.
 *
 * Contains one deliberate, obvious bug so Sable's self-repair loop has a target.
 * The test in `test/selfRepairDemo.test.ts` fails because of it; `self_check`
 * will surface that failure, and the fix is a single-token change.
 */
export function sumTo(n: number): number {
  let total = 0;
  // BUG: this multiplies instead of adding, so the total is always 0.
  // The fix is `total += i`.
  for (let i = 1; i <= n; i++) total *= i;
  return total;
}
