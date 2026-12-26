export function formatOvers(legalBalls) {
  const whole = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${whole}.${rem}`;
}

export function computeInningsCard(balls, maxOvers = 6) {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  let dotBalls = 0;
  const extras = { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 };

  const battersMap = new Map();
  const bowlersMap = new Map();
  const oversMap = new Map();
  const fallOfWickets = [];

  const ensureBatter = (name) => {
    if (!battersMap.has(name)) {
      battersMap.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: 'not out',
      });
    }
    return battersMap.get(name);
  };

  const ensureBowler = (name) => {
    if (!bowlersMap.has(name)) {
      bowlersMap.set(name, {
        name,
        legalBalls: 0,
        overs: '0.0',
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
      });
    }
    return bowlersMap.get(name);
  };

  for (const ball of balls) {
    runs += ball.runsTotal;
    if (ball.isLegal) {
      legalBalls += 1;
      if (ball.runsTotal === 0) dotBalls += 1;
    }

    if (ball.runsBatter === 4) fours += 1;
    if (ball.runsBatter === 6) sixes += 1;

    if (ball.runsExtras > 0) {
      extras.total += ball.runsExtras;
      if (ball.extraType === 'wide') extras.wides += ball.runsExtras;
      else if (ball.extraType === 'noball') extras.noballs += ball.runsExtras;
      else if (ball.extraType === 'bye') extras.byes += ball.runsExtras;
      else if (ball.extraType === 'legbye') extras.legbyes += ball.runsExtras;
    }

    const batter = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    batter.runs += ball.runsBatter;
    if (ball.runsBatter === 4) batter.fours += 1;
    if (ball.runsBatter === 6) batter.sixes += 1;
    batter.strikeRate = batter.balls > 0 ? Number(((batter.runs * 100) / batter.balls).toFixed(1)) : 0;

    const bowler = ensureBowler(ball.bowler);
    if (ball.isLegal) {
      bowler.legalBalls += 1;
      bowler.overs = formatOvers(bowler.legalBalls);
    }
    // Byes and legbyes do not count against the bowler
    const bowlerRuns =
      ball.extraType === 'bye' || ball.extraType === 'legbye'
        ? ball.runsBatter
        : ball.runsTotal;
    bowler.runs += bowlerRuns;
    if (ball.isWicket && ball.wicketType !== 'run out') {
      bowler.wickets += 1;
    }
    bowler.economy =
      bowler.legalBalls > 0 ? Number(((bowler.runs * 6) / bowler.legalBalls).toFixed(2)) : 0;

    if (ball.isWicket) {
      wickets += 1;
      const outName = ball.dismissedBatter || ball.batter;
      const outBatter = ensureBatter(outName);
      outBatter.isOut = true;
      outBatter.dismissal =
        ball.wicketType === 'bowled'
          ? `b ${ball.bowler}`
          : ball.wicketType === 'lbw'
            ? `lbw b ${ball.bowler}`
            : ball.wicketType === 'run out'
              ? `run out (${ball.bowler})`
              : `c & b ${ball.bowler}`;
      fallOfWickets.push({
        wicketNumber: wickets,
        score: `${runs}/${wickets}`,
        over: ball.overBall,
        batter: outName,
        bowler: ball.bowler,
        wicketType: ball.wicketType || 'caught',
      });
    }

    if (!oversMap.has(ball.over)) {
      oversMap.set(ball.over, {
        over: ball.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        bowler: ball.bowler,
        deliveries: [],
      });
    }
    const overEntry = oversMap.get(ball.over);
    overEntry.runs += ball.runsTotal;
    if (ball.isWicket) overEntry.wickets += 1;
    if (ball.isLegal) overEntry.legalBalls += 1;
    overEntry.deliveries.push({
      seq: ball.seq,
      overBall: ball.overBall,
      runsTotal: ball.runsTotal,
      extraType: ball.extraType,
      isWicket: ball.isWicket,
      isLegal: ball.isLegal,
      label: formatBallChip(ball),
    });
  }

  // Maiden overs check
  for (const overEntry of oversMap.values()) {
    if (overEntry.legalBalls === 6 && overEntry.runs === 0) {
      const b = bowlersMap.get(overEntry.bowler);
      if (b) b.maidens += 1;
    }
  }

  const runRate = legalBalls > 0 ? Number(((runs * 6) / legalBalls).toFixed(2)) : 0;
  const dotPct = legalBalls > 0 ? Math.round((dotBalls * 100) / legalBalls) : 0;
  const overList = Array.from(oversMap.values()).sort((a, b) => a.over - b.over);

  // Determine started over & next predictable over (1-indexed)
  const startedOver = overList.length > 0 ? overList[overList.length - 1].over : 0;
  const currentOverEntry = overList.find((o) => o.over === startedOver);
  const currentOverFinished = currentOverEntry ? currentOverEntry.legalBalls >= 6 : false;
  const activeOver = startedOver === 0 ? 1 : currentOverFinished ? startedOver + 1 : startedOver;
  const nextPredictableOver =
    startedOver === 0
      ? 1
      : currentOverFinished
        ? Math.min(maxOvers, startedOver + 2) // Wait: if over 1 just finished, over 2 hasn't started until its 1st ball
        : startedOver + 1;

  // Actually: an over O is open for prediction as long as NO ball of over O has been bowled yet (O > startedOver)
  const firstOpenOver = Math.min(maxOvers, startedOver + 1);
  const ballsLeftInActiveOver = currentOverEntry && !currentOverFinished ? 6 - currentOverEntry.legalBalls : 6;

  const lastBall = balls.length > 0 ? balls[balls.length - 1] : null;
  const batters = Array.from(battersMap.values());
  const bowlers = Array.from(bowlersMap.values());

  return {
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate,
    projectedScore: Math.round(runRate * maxOvers),
    fours,
    sixes,
    dotBalls,
    dotPct,
    extras,
    batters,
    bowlers,
    fallOfWickets,
    overSummaries: overList,
    startedOver,
    activeOver: Math.min(maxOvers, activeOver),
    firstOpenOver,
    hasOpenOver: startedOver < maxOvers,
    nextPredictableOver: Math.min(maxOvers, nextPredictableOver),
    ballsLeftInActiveOver,
    thisOver:
      currentOverEntry && !currentOverFinished
        ? currentOverEntry.deliveries
        : currentOverEntry && currentOverFinished && legalBalls === maxOvers * 6
          ? currentOverEntry.deliveries
          : [],
    activeBatter: lastBall ? battersMap.get(lastBall.batter) || null : null,
    activeBowler: lastBall ? bowlersMap.get(lastBall.bowler) || null : null,
    lastBall,
  };
}

export function formatBallChip(ball) {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return ball.runsTotal > 1 ? `${ball.runsTotal}Wd` : 'Wd';
  if (ball.extraType === 'noball') return ball.runsTotal > 1 ? `${ball.runsTotal}Nb` : 'Nb';
  if (ball.extraType === 'bye') return `${ball.runsExtras}B`;
  if (ball.extraType === 'legbye') return `${ball.runsExtras}Lb`;
  return String(ball.runsTotal);
}

export function buildMatchSnapshot(matchDoc, cycleBalls) {
  const innings1Balls = cycleBalls.filter((b) => b.innings === 1);
  const innings2Balls = cycleBalls.filter((b) => b.innings === 2);

  const innings1 = computeInningsCard(innings1Balls, matchDoc.oversPerInnings);
  const innings2 = computeInningsCard(innings2Balls, matchDoc.oversPerInnings);
  const active = matchDoc.currentInnings === 2 ? innings2 : innings1;

  let requiredRate = null;
  let runsNeeded = null;
  let ballsRemaining = matchDoc.oversPerInnings * 6 - active.legalBalls;
  if (matchDoc.currentInnings === 2 && matchDoc.target) {
    runsNeeded = Math.max(0, matchDoc.target - active.runs);
    requiredRate = ballsRemaining > 0 ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2)) : 0;
  }

  return {
    id: matchDoc.id,
    title: matchDoc.title,
    format: matchDoc.format,
    venue: matchDoc.venue,
    status: matchDoc.status,
    cycle: matchDoc.cycle,
    lastSeq: matchDoc.lastSeq,
    oversPerInnings: matchDoc.oversPerInnings,
    tossWinner: matchDoc.tossWinner,
    tossDecision: matchDoc.tossDecision,
    teams: matchDoc.teams,
    currentInnings: matchDoc.currentInnings,
    battingTeamCode: matchDoc.battingTeamCode,
    bowlingTeamCode: matchDoc.bowlingTeamCode,
    target: matchDoc.target,
    runsNeeded,
    ballsRemaining,
    requiredRate,
    resultText: matchDoc.resultText,
    inningsSummaries: matchDoc.inningsSummaries || [],
    runs: active.runs,
    wickets: active.wickets,
    legalBalls: active.legalBalls,
    overs: active.overs,
    runRate: active.runRate,
    projectedScore: active.projectedScore,
    fours: active.fours,
    sixes: active.sixes,
    dotPct: active.dotPct,
    extras: active.extras,
    thisOver: active.thisOver,
    startedOver: active.startedOver,
    currentOver: active.activeOver,
    nextOver: active.firstOpenOver,
    hasOpenOver: active.hasOpenOver,
    ballsLeftInActiveOver: active.ballsLeftInActiveOver,
    activeBatter: active.activeBatter,
    activeBowler: active.activeBowler,
    lastBall: active.lastBall,
    scorecards: {
      1: innings1,
      2: innings2,
    },
  };
}
