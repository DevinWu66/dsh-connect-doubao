/**
 * The risk-control circuit breaker.
 *
 * Upstream answers `710022004` with `extra.decision.type: "verify"` when a
 * request arrives without a valid page signature. Retrying cannot succeed — the
 * signature is computed per request by the page — so the useful behaviour is to
 * stop asking for a while and say why, rather than burn the account's budget on
 * requests that are refused before they are read.
 *
 * Kept in its own module so both the provider entry point and the HTTP surface
 * can read it without importing the retired hand-written adapter.
 *
 * @module dsh-connect-doubao/risk
 */

/** How long a risk refusal suspends upstream calls. */
const COOLDOWN_MS = 10 * 60 * 1000

/** Epoch ms until which upstream is left alone; 0 when not cooling. */
let until = 0

/**
 * Remaining cooldown, in milliseconds.
 * @param {number} [now]
 * @returns {number} 0 when no cooldown is active
 */
export function riskRemaining(now = Date.now()) {
  return until > now ? until - now : 0
}

/**
 * Start a cooldown after a risk refusal.
 * @param {number} [now]
 * @returns {number} the cooldown length in milliseconds
 */
export function markRisk(now = Date.now()) {
  until = now + COOLDOWN_MS
  return COOLDOWN_MS
}

/** Clear the cooldown once a verification has been completed. */
export function clearRisk() {
  until = 0
}
