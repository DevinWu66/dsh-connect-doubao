/**
 * Output throughput, measured per turn.
 *
 * Why this is measured here rather than read from usage: Doubao reports no
 * token counts at all, so every number the host shows is estimated. What CAN be
 * measured exactly is the arrival time of each piece of text, and that is what
 * a reader of "how fast is this model" is actually asking about.
 *
 * Two figures, deliberately different:
 * - `ttftMs` (time to first token) is the wait before anything appears. It is
 *   what a slow prompt or a cold session feels like.
 * - `tps` counts only the span between the FIRST piece and the LAST, so the
 *   initial pause is not averaged into the rate. Dividing by total elapsed
 *   would report a number that gets worse the longer the model thinks and says
 *   nothing about how fast it writes.
 *
 * A live turn is tracked separately from the finished ones: the readout is
 * useful while the answer is still arriving, and a finished-only history would
 * show the previous turn's speed during the current one.
 *
 * @module dsh-connect-doubao/metrics
 */

/** Finished turns retained for the average; a ring, so memory is bounded. */
const HISTORY_LIMIT = 12

/** One entry per finished turn. */
const history = []

/**
 * Estimated tokens for a character count.
 *
 * Matches the shim's estimator so the rate agrees with the token counters
 * shown elsewhere. That estimator is deliberately simple — two characters per
 * token — because Doubao reports no counts of its own, and two figures for one
 * answer that disagree would make both untrustworthy.
 * @param {number} chars
 * @returns {number}
 */
function tokensOf(chars) {
  return chars <= 0 ? 0 : Math.ceil(chars / 2)
}

/** The turn currently streaming, or undefined. */
let live

/**
 * Mark the start of one upstream request.
 *
 * Called before the connection is opened, so `ttftMs` includes the queueing and
 * the round trip — which is what the user waits through.
 * @param {string} model
 */
export function beginTurn(model) {
  live = { model: String(model ?? ''), startedAt: Date.now(), firstAt: null, lastAt: null, pieces: 0, chars: 0 }
}

/**
 * Note that text arrived.
 *
 * Called once per emitted piece. A piece may carry several characters, so the
 * character count is what the rate is computed from, not the piece count.
 * @param {number} chars
 */
export function noteOutput(chars) {
  if (live === undefined) return
  const amount = Number(chars)
  if (!Number.isFinite(amount) || amount <= 0) return
  const now = Date.now()
  if (live.firstAt === null) live.firstAt = now
  live.lastAt = now
  live.pieces += 1
  live.chars += amount
}

/**
 * Close the current turn and file it in the history.
 *
 * A turn that produced no text is dropped rather than recorded as zero: a rate
 * of 0 would read as "this model is stalled" when the truth is that the turn
 * was refused or only made a tool call.
 * @param {{promptTokens?: number, completionTokens?: number}} [totals]
 */
export function endTurn(totals = {}) {
  const turn = live
  live = undefined
  if (turn === undefined || turn.firstAt === null) return
  const span = Math.max(1, (turn.lastAt === null ? turn.firstAt : turn.lastAt) - turn.firstAt)
  // A single piece has no measurable span, so it has no measurable speed.
  const tps = turn.pieces > 1 && span >= 50 ? (tokensOf(turn.chars) / span) * 1000 : null
  history.push({
    model: turn.model,
    promptTokens: Number(totals.promptTokens === undefined ? 0 : totals.promptTokens),
    completionTokens: Number(totals.completionTokens === undefined ? tokensOf(turn.chars) : totals.completionTokens),
    ttftMs: turn.firstAt - turn.startedAt,
    durationMs: (turn.lastAt === null ? turn.firstAt : turn.lastAt) - turn.firstAt,
    tps: tps,
    endedAt: Date.now()
  })
  while (history.length > HISTORY_LIMIT) history.shift()
}

/**
 * The readout: the live turn when one is running, else the last finished turn.
 *
 * The average is taken over finished turns only, so a half-arrived answer never
 * drags it around.
 * @returns {object}
 */
export function rateView() {
  const finished = history.filter((entry) => entry.tps !== null)
  const averageTps = finished.length === 0
    ? null
    : finished.reduce((sum, entry) => sum + entry.tps, 0) / finished.length
  const last = history.length > 0 ? history[history.length - 1] : undefined
  if (live === undefined) {
    return {
      active: false,
      model: last === undefined ? null : last.model,
      ttftMs: last === undefined ? null : last.ttftMs,
      tps: last === undefined || last.tps === null ? null : Math.round(last.tps * 10) / 10,
      averageTps: averageTps === null ? null : Math.round(averageTps * 10) / 10,
      completionTokens: last === undefined ? 0 : last.completionTokens,
      durationMs: last === undefined ? 0 : last.durationMs,
      samples: finished.length
    }
  }
  const span = live.firstAt === null ? 0 : Math.max(0, (live.lastAt === null ? live.firstAt : live.lastAt) - live.firstAt)
  const tps = live.pieces > 1 && span >= 50 ? (tokensOf(live.chars) / span) * 1000 : null
  return {
    active: true,
    model: live.model,
    ttftMs: live.firstAt === null ? null : live.firstAt - live.startedAt,
    tps: tps === null ? null : Math.round(tps * 10) / 10,
    averageTps: averageTps === null ? null : Math.round(averageTps * 10) / 10,
    completionTokens: tokensOf(live.chars),
    durationMs: Date.now() - live.startedAt,
    samples: finished.length
  }
}


/**
 * The most recent measurement per model id.
 *
 * Kept beside the ring rather than derived from it: the ring only holds the
 * last dozen turns and drops the oldest, so a model measured once and then
 * unused would lose its figure to unrelated traffic.
 * @returns {Record<string, {tps: number|null, ttftMs: number|null, at: number}>}
 */
export function perModelRate() {
  const out = {}
  for (const entry of history) {
    const key = entry.model === '' ? 'unknown' : entry.model
    const previous = out[key]
    if (previous === undefined || entry.endedAt >= previous.at) {
      out[key] = {
        tps: entry.tps === null ? null : Math.round(entry.tps * 10) / 10,
        ttftMs: entry.ttftMs,
        at: entry.endedAt
      }
    }
  }
  return out
}

/**
 * Record a measurement taken outside a streamed turn (a speed probe).
 *
 * The probe drives its own request, so it cannot use beginTurn/endTurn without
 * racing a real turn on the same shim. It hands the finished numbers here.
 * @param {string} model
 * @param {{tps: number|null, ttftMs: number|null, tokens: number}} result
 */
export function recordMeasurement(model, result) {
  history.push({
    model: String(model ?? ''),
    promptTokens: 0,
    completionTokens: Number(result.tokens ?? 0),
    ttftMs: result.ttftMs,
    durationMs: 0,
    tps: result.tps,
    endedAt: Date.now()
  })
  while (history.length > HISTORY_LIMIT) history.shift()
}

/** Forget everything; used by tests so one case cannot leak into the next. */
export function resetMetrics() {
  history.length = 0
  live = undefined
}
