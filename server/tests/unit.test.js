import test from 'node:test';
import assert from 'node:assert/strict';
import { computeInningsCard, formatOvers } from '../src/services/scoreboard.js';
import { getBucketForRuns, scorePrediction, validatePredictionWindow } from '../src/services/predictions.js';
import { SlidingWindowLimiter } from '../src/middleware/rateLimit.js';
import { answerFromMatchFactsDeterministic, buildMatchFacts, generateGroundedCommentary, moderateChatMessage } from '../src/services/ai.js';

test('formatOvers formats legal balls properly', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(3), '0.3');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(11), '1.5');
});

test('computeInningsCard handles wides, noballs, byes, and wickets accurately', () => {
  const balls = [
    { seq: 1, innings: 1, over: 1, ballInOver: 1, overBall: '0.1', isLegal: true, extraType: 'none', runsBatter: 4, runsExtras: 0, runsTotal: 4, isWicket: false, batter: 'R. Sharma', nonStriker: 'Y. Jaiswal', bowler: 'M. Starc' },
    { seq: 2, innings: 1, over: 1, ballInOver: 1, overBall: '0.1', isLegal: false, extraType: 'wide', runsBatter: 0, runsExtras: 1, runsTotal: 1, isWicket: false, batter: 'R. Sharma', nonStriker: 'Y. Jaiswal', bowler: 'M. Starc' },
    { seq: 3, innings: 1, over: 1, ballInOver: 1, overBall: '0.1', isLegal: false, extraType: 'noball', runsBatter: 6, runsExtras: 1, runsTotal: 7, isWicket: false, batter: 'R. Sharma', nonStriker: 'Y. Jaiswal', bowler: 'M. Starc' },
    { seq: 4, innings: 1, over: 1, ballInOver: 2, overBall: '0.2', isLegal: true, extraType: 'legbye', runsBatter: 0, runsExtras: 2, runsTotal: 2, isWicket: false, batter: 'R. Sharma', nonStriker: 'Y. Jaiswal', bowler: 'M. Starc' },
    { seq: 5, innings: 1, over: 1, ballInOver: 3, overBall: '0.3', isLegal: true, extraType: 'none', runsBatter: 0, runsExtras: 0, runsTotal: 0, isWicket: true, wicketType: 'bowled', dismissedBatter: 'R. Sharma', batter: 'R. Sharma', nonStriker: 'Y. Jaiswal', bowler: 'M. Starc' },
  ];

  const card = computeInningsCard(balls, 6);
  assert.equal(card.runs, 14);
  assert.equal(card.wickets, 1);
  assert.equal(card.legalBalls, 3);
  assert.equal(card.overs, '0.3');
  assert.equal(card.extras.total, 4);
  assert.equal(card.extras.wides, 1);
  assert.equal(card.extras.noballs, 1);
  assert.equal(card.extras.legbyes, 2);

  // R. Sharma faced 4 non-wide balls (4 + 6 = 10 runs; wide does not count as ball faced)
  const sharma = card.batters.find((b) => b.name === 'R. Sharma');
  assert.equal(sharma.runs, 10);
  assert.equal(sharma.balls, 4);
  assert.equal(sharma.isOut, true);

  // Bowler conceded 14 - 2 legbyes = 12 runs
  const starc = card.bowlers.find((b) => b.name === 'M. Starc');
  assert.equal(starc.runs, 12);
  assert.equal(starc.wickets, 1);
  assert.equal(starc.overs, '0.3');
});

test('prediction bucket mapping and scoring awards 10 / 3 / 0', () => {
  assert.equal(getBucketForRuns(0), '0-5');
  assert.equal(getBucketForRuns(5), '0-5');
  assert.equal(getBucketForRuns(6), '6-10');
  assert.equal(getBucketForRuns(10), '6-10');
  assert.equal(getBucketForRuns(11), '11+');

  assert.equal(scorePrediction('6-10', '6-10'), 10);
  assert.equal(scorePrediction('0-5', '6-10'), 3);
  assert.equal(scorePrediction('11+', '6-10'), 3);
  assert.equal(scorePrediction('0-5', '11+'), 0);
  assert.equal(scorePrediction('11+', '0-5'), 0);
});

test('validatePredictionWindow locks started overs', () => {
  const snapshot = { oversPerInnings: 6, status: 'live', currentInnings: 1, startedOver: 2 };
  assert.equal(validatePredictionWindow(snapshot, 1, 2).ok, false);
  assert.equal(validatePredictionWindow(snapshot, 1, 1).ok, false);
  assert.equal(validatePredictionWindow(snapshot, 1, 3).ok, true);
  assert.equal(validatePredictionWindow(snapshot, 2, 1).ok, true);
  assert.equal(validatePredictionWindow(snapshot, 1, 7).ok, false);
});

test('SlidingWindowLimiter blocks 6th message within 10s', () => {
  const limiter = new SlidingWindowLimiter(5, 10_000);
  const t0 = 100_000;
  for (let i = 0; i < 5; i += 1) {
    assert.equal(limiter.check('u1', t0 + i * 500).allowed, true);
  }
  const blocked = limiter.check('u1', t0 + 3000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);

  // After 10s window expires, allowed again
  assert.equal(limiter.check('u1', t0 + 10_100).allowed, true);
});

test('moderateChatMessage blocks abuse and allows normal cricket banter', async () => {
  const ok = await moderateChatMessage('What a yorker by Bumrah!');
  assert.equal(ok.allowed, true);

  const bad = await moderateChatMessage('You are an idiot loser');
  assert.equal(bad.allowed, false);

  const spam = await moderateChatMessage('Claim prize at https://bit.ly/free-cash');
  assert.equal(spam.allowed, false);
});

test('grounded commentary uses ball facts and Ask-the-match refuses out-of-scope queries', () => {
  const line = generateGroundedCommentary({
    seq: 4,
    overBall: '0.4',
    batter: 'V. Kohli',
    bowler: 'P. Cummins',
    runsBatter: 4,
    runsExtras: 0,
    extraType: 'none',
    isWicket: false,
    shotType: 'cover drive',
  });
  assert.match(line, /V\. Kohli/);
  assert.match(line, /P\. Cummins/);

  const snapshot = {
    title: 'IND vs AUS',
    format: 'T6 Blitz',
    venue: 'Wankhede',
    status: 'live',
    oversPerInnings: 6,
    tossWinner: 'IND',
    tossDecision: 'bat',
    teams: { home: { code: 'IND' }, away: { code: 'AUS' } },
    currentInnings: 1,
    battingTeamCode: 'IND',
    bowlingTeamCode: 'AUS',
    runs: 22,
    wickets: 1,
    overs: '1.2',
    runRate: 16.5,
    requiredRate: null,
    target: null,
    runsNeeded: null,
    fours: 3,
    sixes: 1,
    dotPct: 12,
    extras: { total: 1, wides: 1, noballs: 0, byes: 0, legbyes: 0 },
    inningsSummaries: [],
    lastBall: null,
    scorecards: {
      1: {
        runs: 22,
        wickets: 1,
        overs: '1.2',
        runRate: 16.5,
        extras: { total: 1, wides: 1, noballs: 0, byes: 0, legbyes: 0 },
        fours: 3,
        sixes: 1,
        batters: [
          { name: 'V. Kohli', runs: 16, balls: 5, fours: 2, sixes: 1, strikeRate: 320, dismissal: 'not out' },
          { name: 'R. Sharma', runs: 5, balls: 3, fours: 1, sixes: 0, strikeRate: 166.7, dismissal: 'b M. Starc' },
        ],
        bowlers: [
          { name: 'M. Starc', overs: '1.0', maidens: 0, runs: 12, wickets: 1, economy: 12.0, legalBalls: 6 },
        ],
        fallOfWickets: [{ wicketNumber: 1, score: '9/1', over: '0.4', batter: 'R. Sharma' }],
        overSummaries: [{ over: 1, runs: 12, wickets: 1, bowler: 'M. Starc' }],
      },
      2: {
        runs: 0, wickets: 0, overs: '0.0', runRate: 0, extras: { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 },
        fours: 0, sixes: 0, batters: [], bowlers: [], fallOfWickets: [], overSummaries: [],
      },
    },
  };

  const facts = buildMatchFacts(snapshot);
  const topScorer = answerFromMatchFactsDeterministic('who is the top scorer?', facts);
  assert.equal(topScorer.refused, false);
  assert.match(topScorer.answer, /V\. Kohli/);
  assert.match(topScorer.answer, /16/);

  const speedRefusal = answerFromMatchFactsDeterministic('what was the ball speed in kmph?', facts);
  assert.equal(speedRefusal.refused, true);

  const weatherRefusal = answerFromMatchFactsDeterministic('what is the weather forecast?', facts);
  assert.equal(weatherRefusal.refused, true);
});
