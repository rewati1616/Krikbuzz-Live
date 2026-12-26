import { config } from '../config.js';
import { Match } from '../db/models/Match.js';
import { Ball } from '../db/models/Ball.js';
import { buildMatchSnapshot, computeInningsCard, formatOvers } from './scoreboard.js';
import { settleOverPredictions } from './predictions.js';
import { enrichBallCommentaryAsync, generateGroundedCommentary, generateInningsSummary } from './ai.js';
import { pubsub } from './pubsub.js';

const matchLocks = new Map();

function withMatchLock(matchId, task) {
  const prev = matchLocks.get(matchId) || Promise.resolve();
  const next = prev.then(task, task);
  matchLocks.set(matchId, next.catch(() => {}));
  return next;
}

const SHOT_TYPES = {
  0: ['defensive push', 'solid block', 'leave outside off', 'straight bat defence'],
  1: ['flick into mid-wicket', 'gentle push to long-on', 'dab to third man', 'tuck off the hips'],
  2: ['firm drive into the deep', 'whip through square leg', 'punch through extra cover'],
  3: ['timed drive past mid-off', 'glace fine down leg'],
  4: ['crisp cover drive', 'pull shot in front of square', 'cut past point', 'flick off the pads'],
  6: ['clean lofted straight drive', 'slog sweep over mid-wicket', 'pick-up pull over fine leg', 'inside-out loft over extra cover'],
};

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function chooseDeliveryOutcome() {
  const r = Math.random();
  if (r < 0.28) return { extraType: 'none', runsBatter: 0, runsExtras: 0, isWicket: false };
  if (r < 0.60) return { extraType: 'none', runsBatter: 1, runsExtras: 0, isWicket: false };
  if (r < 0.72) return { extraType: 'none', runsBatter: 2, runsExtras: 0, isWicket: false };
  if (r < 0.85) return { extraType: 'none', runsBatter: 4, runsExtras: 0, isWicket: false };
  if (r < 0.92) return { extraType: 'none', runsBatter: 6, runsExtras: 0, isWicket: false };
  if (r < 0.95) return { extraType: 'wide', runsBatter: 0, runsExtras: 1, isWicket: false };
  if (r < 0.97) return { extraType: 'noball', runsBatter: Math.random() < 0.5 ? 1 : 0, runsExtras: 1, isWicket: false };
  if (r < 0.985) return { extraType: 'legbye', runsBatter: 0, runsExtras: 1, isWicket: false };
  const wicketTypes = ['caught', 'bowled', 'lbw', 'caught', 'run out'];
  return { extraType: 'none', runsBatter: 0, runsExtras: 0, isWicket: true, wicketType: pickRandom(wicketTypes) };
}

function deriveCreaseState(inningsBalls, battingPlayers, bowlingPlayers) {
  let striker = battingPlayers[0];
  let nonStriker = battingPlayers[1];
  let nextBatterIdx = 2;
  const outSet = new Set();

  let legalBalls = 0;

  for (const ball of inningsBalls) {
    if (ball.isLegal) legalBalls += 1;

    if (ball.isWicket) {
      const dismissed = ball.dismissedBatter || ball.batter;
      outSet.add(dismissed);
      const replacement = battingPlayers[nextBatterIdx] || `Batter ${nextBatterIdx + 1}`;
      nextBatterIdx += 1;
      if (dismissed === striker) {
        striker = replacement;
      } else {
        nonStriker = replacement;
      }
    }

    // Rotate strike on odd runs
    const runSwap =
      ball.extraType === 'wide'
        ? (ball.runsExtras - 1) % 2 === 1
        : ball.runsTotal % 2 === 1;
    if (runSwap) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    // Swap strike at end of legal over
    if (ball.isLegal && legalBalls % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  const overIndex = Math.floor(legalBalls / 6); // 0-indexed
  // Bowler rotation from the last 5 specialists (indices 6..10)
  const bowlers = bowlingPlayers.slice(6);
  const bowler = bowlers[overIndex % bowlers.length] || bowlingPlayers[bowlingPlayers.length - 1];

  return {
    striker,
    nonStriker,
    bowler,
    legalBalls,
    overNumber: overIndex + 1, // 1-indexed
    ballInOverBefore: legalBalls % 6,
  };
}

export async function simulateNextBall(matchId = 'demo', override = null) {
  return withMatchLock(matchId, async () => {
    let match = await Match.findOne({ id: matchId });
    if (!match) {
      throw new Error(`Match ${matchId} not found`);
    }

    // If match completed, start a fresh loop cycle cleanly while keeping lastSeq strictly monotonic
    if (match.status === 'completed') {
      match.cycle += 1;
      match.status = 'live';
      match.currentInnings = 1;
      match.battingTeamCode = match.teams.home.code;
      match.bowlingTeamCode = match.teams.away.code;
      match.target = null;
      match.inningsSummaries = [];
      match.resultText = '';
      await match.save();

      // Keep the latest 120 balls for replay window while pruning much older cycles
      const stale = await Ball.find({ matchId, cycle: { $lt: match.cycle - 1 } })
        .select('_id')
        .lean();
      if (stale.length > 0) {
        await Ball.deleteMany({ _id: { $in: stale.map((d) => d._id) } });
      }
    }

    if (match.status === 'innings_break') {
      match.status = 'live';
      match.currentInnings = 2;
      const prevBat = match.battingTeamCode;
      match.battingTeamCode = match.bowlingTeamCode;
      match.bowlingTeamCode = prevBat;
      await match.save();
    }

    const cycleBalls = await Ball.find({ matchId, cycle: match.cycle }).sort({ seq: 1 }).lean();
    const inningsBalls = cycleBalls.filter((b) => b.innings === match.currentInnings);

    const battingTeam =
      match.battingTeamCode === match.teams.home.code ? match.teams.home : match.teams.away;
    const bowlingTeam =
      match.bowlingTeamCode === match.teams.home.code ? match.teams.home : match.teams.away;

    const crease = deriveCreaseState(inningsBalls, battingTeam.players, bowlingTeam.players);

    const outcome = override
      ? { extraType: 'none', runsBatter: 0, runsExtras: 0, isWicket: false, ...override }
      : chooseDeliveryOutcome();
    const extraType = outcome.extraType || 'none';
    const isLegal = extraType !== 'wide' && extraType !== 'noball';
    const runsBatter = Number(outcome.runsBatter ?? 0);
    const runsExtras =
      extraType === 'wide' || extraType === 'noball'
        ? Math.max(1, Number(outcome.runsExtras ?? 1))
        : extraType === 'bye' || extraType === 'legbye'
          ? Math.max(1, Number(outcome.runsExtras ?? 1))
          : Number(outcome.runsExtras ?? 0);
    const runsTotal = runsBatter + runsExtras;
    const isWicket = Boolean(outcome.isWicket) && extraType !== 'wide';
    const wicketType = isWicket ? outcome.wicketType || 'caught' : null;
    const batter = outcome.batter || crease.striker;
    const bowler = outcome.bowler || crease.bowler;
    const shotType =
      !isWicket && extraType === 'none' && SHOT_TYPES[runsBatter]
        ? pickRandom(SHOT_TYPES[runsBatter])
        : '';

    const legalAfter = crease.legalBalls + (isLegal ? 1 : 0);
    const ballInOver = isLegal ? ((crease.legalBalls % 6) + 1) : crease.ballInOverBefore;
    const overBall = formatOvers(legalAfter);

    match.lastSeq += 1;
    const seq = match.lastSeq;

    const ballPayload = {
      matchId,
      cycle: match.cycle,
      seq,
      innings: match.currentInnings,
      over: crease.overNumber,
      ballInOver,
      overBall,
      isLegal,
      extraType,
      runsBatter,
      runsExtras,
      runsTotal,
      isWicket,
      wicketType,
      dismissedBatter: isWicket ? batter : null,
      batter,
      nonStriker: crease.nonStriker,
      bowler,
      shotType,
      commentary: '',
      commentarySource: 'grounded',
      timestamp: new Date(),
    };
    ballPayload.commentary = generateGroundedCommentary(ballPayload);

    const createdBall = await Ball.create(ballPayload);
    const ballObj = createdBall.toObject();

    // Recompute current innings card after this ball
    const updatedInningsBalls = [...inningsBalls, ballObj];
    const inningsCard = computeInningsCard(updatedInningsBalls, match.oversPerInnings);

    // Check if this over just completed (6 legal balls in this over)
    const thisOverSummary = inningsCard.overSummaries.find((o) => o.over === crease.overNumber);
    const overCompleted = isLegal && thisOverSummary && thisOverSummary.legalBalls === 6;

    if (overCompleted) {
      const settlement = await settleOverPredictions(
        matchId,
        match.cycle,
        match.currentInnings,
        crease.overNumber,
        thisOverSummary.runs
      );
      if (settlement.settled.length > 0) {
        await pubsub.publish(matchId, {
          type: 'predictions_settled',
          innings: match.currentInnings,
          over: crease.overNumber,
          actualRuns: thisOverSummary.runs,
          actualBucket: settlement.actualBucket,
        });
      }
    }

    // Check innings end conditions
    const maxBalls = match.oversPerInnings * 6;
    const allOut = inningsCard.wickets >= 10;
    const oversDone = inningsCard.legalBalls >= maxBalls;
    const targetChased = match.currentInnings === 2 && match.target && inningsCard.runs >= match.target;

    let inningsEndedSummary = null;

    if (allOut || oversDone || targetChased) {
      // Settle any partial over predictions if innings ended early (all out or chased mid-over)
      if (!overCompleted && thisOverSummary) {
        await settleOverPredictions(
          matchId,
          match.cycle,
          match.currentInnings,
          crease.overNumber,
          thisOverSummary.runs
        );
      }

      inningsEndedSummary = await generateInningsSummary(
        match.currentInnings,
        match.battingTeamCode,
        inningsCard,
        match.target
      );
      match.inningsSummaries.push(inningsEndedSummary);

      if (match.currentInnings === 1) {
        match.target = inningsCard.runs + 1;
        match.status = 'innings_break';
      } else {
        match.status = 'completed';
        if (inningsCard.runs >= match.target) {
          const wicketsLeft = 10 - inningsCard.wickets;
          match.resultText = `${match.battingTeamCode} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
        } else if (inningsCard.runs === match.target - 1) {
          match.resultText = 'Match tied!';
        } else {
          const margin = match.target - 1 - inningsCard.runs;
          match.resultText = `${match.bowlingTeamCode} won by ${margin} run${margin === 1 ? '' : 's'}`;
        }
      }
    }

    await match.save();

    const updatedCycleBalls = [...cycleBalls, ballObj];
    const snapshot = buildMatchSnapshot(match, updatedCycleBalls);

    // Broadcast ball immediately (< 50ms) and enrich commentary asynchronously
    await pubsub.publish(matchId, {
      type: 'ball',
      ...ballObj,
      match: snapshot,
    });

    if (inningsEndedSummary) {
      await pubsub.publish(matchId, {
        type: 'innings_summary',
        summary: inningsEndedSummary,
        match: snapshot,
      });
    }

    // Non-blocking AI commentary polish (M6a)
    enrichBallCommentaryAsync(ballObj);

    return { ball: ballObj, match: snapshot };
  });
}

let simulatorTimer = null;

export async function ensureInitialBalls(matchId = 'demo') {
  const count = await Ball.countDocuments({ matchId });
  if (count === 0) {
    for (let i = 0; i < 3; i += 1) {
      await simulateNextBall(matchId);
    }
  }
}

export function startSimulator(matchId = 'demo') {
  if (!config.simulatorEnabled || simulatorTimer) return;
  let running = false;

  simulatorTimer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await simulateNextBall(matchId);
    } catch (err) {
      console.error('[simulator] Tick failed:', err.message);
    } finally {
      running = false;
    }
  }, config.simulatorIntervalMs);
  simulatorTimer.unref();
  console.log(`[simulator] Live ball simulator started (${config.simulatorIntervalMs}ms interval)`);
}

export function stopSimulator() {
  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }
}
