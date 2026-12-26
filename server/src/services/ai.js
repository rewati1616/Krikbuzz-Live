import { config } from '../config.js';
import { Ball } from '../db/models/Ball.js';
import { pubsub } from './pubsub.js';

function hasLLMKey() {
  return Boolean(config.geminiApiKey || config.groqApiKey || config.openrouterApiKey);
}

async function callLLM({ systemPrompt, userPrompt, maxTokens = 160, temperature = 0.2 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);

  try {
    if (config.geminiApiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.geminiModel}:generateContent?key=${config.geminiApiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature, maxOutputTokens: maxTokens },
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return text;
      }
    }

    if (config.groqApiKey || config.openrouterApiKey) {
      const isGroq = Boolean(config.groqApiKey);
      const endpoint = isGroq
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://openrouter.ai/api/v1/chat/completions';
      const apiKey = isGroq ? config.groqApiKey : config.openrouterApiKey;
      const model = isGroq ? config.groqModel : config.openrouterModel;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          temperature,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text) return text;
      }
    }
  } catch {
    // Timeout or network issue: caller cleanly uses grounded deterministic output
  } finally {
    clearTimeout(timer);
  }
  return null;
}

// Natural, varied, strictly ball-data-grounded commentary templates (no invented stats or clichés)
export function generateGroundedCommentary(ball) {
  const { batter, bowler, runsBatter, runsExtras, extraType, isWicket, wicketType, shotType, overBall } = ball;
  const pick = (options) => options[Math.abs(ball.seq || 0) % options.length];
  const shot = shotType ? ` with a ${shotType}` : '';

  if (isWicket) {
    if (wicketType === 'bowled') {
      return pick([
        `Clean through the gate! ${bowler} knocks over ${batter} at ${overBall}.`,
        `${bowler} hits the timber and ${batter} has to walk back.`,
        `Right past the inside edge — ${bowler} bowls ${batter}.`,
      ]);
    }
    if (wicketType === 'lbw') {
      return pick([
        `Trapped in front! ${bowler} gets ${batter} lbw on ${overBall}.`,
        `Big appeal and the finger goes up — ${batter} falls lbw to ${bowler}.`,
      ]);
    }
    if (wicketType === 'run out') {
      return pick([
        `Mix-up in the middle and ${batter} is run out off ${bowler}'s delivery!`,
        `Direct hit beats ${batter} — run out at ${overBall}.`,
      ]);
    }
    return pick([
      `Gone! ${batter} skies one off ${bowler}${shot} and finds the fielder.`,
      `Wicket! ${bowler} draws the false stroke from ${batter}, caught cleanly.`,
      `${batter} holes out off ${bowler} on ${overBall}.`,
    ]);
  }

  if (extraType === 'wide') {
    const extraNote = runsExtras > 1 ? ` and ${runsExtras} wides added.` : ', called wide.';
    return `${bowler} strays down the leg side to ${batter}${extraNote}`;
  }

  if (extraType === 'noball') {
    const batNote = runsBatter > 0 ? ` — ${batter} takes ${runsBatter} off it` : '';
    return `Overstepped by ${bowler}! No-ball${batNote}, free hit coming up.`;
  }

  if (extraType === 'bye' || extraType === 'legbye') {
    const label = extraType === 'bye' ? 'bye' : 'leg bye';
    return `${bowler} beats ${batter}, they pinch ${runsExtras} ${label}${runsExtras > 1 ? 's' : ''}.`;
  }

  if (runsBatter === 6) {
    return pick([
      `Launched! ${batter} deposits ${bowler} into the stands for six${shot}.`,
      `Clean strike from ${batter}${shot} — sails all the way for 6 off ${bowler}.`,
      `Maximum! ${batter} picks ${bowler} up cleanly for six.`,
    ]);
  }

  if (runsBatter === 4) {
    return pick([
      `Cracked through the gap! ${batter} puts ${bowler} away for four${shot}.`,
      `Four runs — ${batter} times ${bowler}${shot} to the fence.`,
      `Crisp boundary for ${batter} off ${bowler}${shot}.`,
    ]);
  }

  if (runsBatter === 3) {
    return `Well placed by ${batter}${shot} off ${bowler}, they hustle back for three.`;
  }

  if (runsBatter === 2) {
    return pick([
      `${batter} tucks ${bowler} into the outfield${shot} for a sharp brace.`,
      `Good running — ${batter} converts ${bowler}'s ball into two runs.`,
    ]);
  }

  if (runsBatter === 1) {
    return pick([
      `${batter} works ${bowler}${shot} and rotates strike with a single.`,
      `Single taken — ${batter} nudges ${bowler} into the gap.`,
      `Easy one for ${batter} off ${bowler}.`,
    ]);
  }

  return pick([
    `Tight line from ${bowler}, ${batter} defends solidly for no run.`,
    `Dot ball — ${bowler} keeps ${batter} quiet on ${overBall}.`,
    `${batter} lets ${bowler}'s delivery go through to the keeper, no run.`,
  ]);
}

export function enrichBallCommentaryAsync(ball) {
  if (!hasLLMKey()) return;

  const ballFacts = {
    overBall: ball.overBall,
    batter: ball.batter,
    bowler: ball.bowler,
    runsBatter: ball.runsBatter,
    runsExtras: ball.runsExtras,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    shotType: ball.shotType,
  };

  void (async () => {
    const text = await callLLM({
      systemPrompt:
        'You are a natural, understated cricket TV commentator. Write exactly ONE short sentence of live commentary using ONLY the JSON facts provided. Never mention scores, totals, strike rates, crowd size, or prior balls not in the JSON.',
      userPrompt: JSON.stringify(ballFacts),
      maxTokens: 70,
      temperature: 0.4,
    });

    if (!text) return;
    const singleLine = text.replace(/\s+/g, ' ').trim();
    if (!singleLine || singleLine.length > 200) return;

    await Ball.updateOne(
      { matchId: ball.matchId, seq: ball.seq },
      { $set: { commentary: singleLine, commentarySource: 'ai' } }
    );

    await pubsub.publish(ball.matchId, {
      type: 'commentary',
      seq: ball.seq,
      commentary: singleLine,
      commentarySource: 'ai',
    });
  })();
}

// --- M5 Chat Moderation ---
const BLOCKED_PATTERNS = [
  { regex: /\b(fuck|f\*ck|shit|bitch|asshole|bastard|dick|cunt|slut|whore|motherfucker|madarchod|bhenchod|chutiya)\b/i, reason: 'Profanity or abusive language is not allowed in fan chat.' },
  { regex: /\b(kill yourself|kys|go die|i will kill|bomb|terrorist)\b/i, reason: 'Violent threats or self-harm language is blocked.' },
  { regex: /\b(nigger|faggot|retard|chink|paki)\b/i, reason: 'Hate speech or slurs are blocked.' },
  { regex: /\b(idiot|moron|stupid loser|trash human|scum)\b/i, reason: 'Personal abuse or harassment is not allowed.' },
  { regex: /(https?:\/\/\S+|bit\.ly\/\S+|t\.me\/\S+|free\s+money|crypto\s+giveaway)/i, reason: 'External spam or promotional links are blocked.' },
];

export async function moderateChatMessage(rawText) {
  const text = String(rawText || '').trim();
  if (!text) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }
  if (text.length > 280) {
    return { allowed: false, reason: 'Message exceeds the 280-character limit.' };
  }

  for (const rule of BLOCKED_PATTERNS) {
    if (rule.regex.test(text)) {
      return { allowed: false, reason: rule.reason };
    }
  }

  // Optional LLM moderation check for subtle harassment/abuse when API key is configured
  if (hasLLMKey()) {
    const verdict = await callLLM({
      systemPrompt:
        'You moderate live sports fan chat. Friendly banter about cricket teams/players is ALLOWED. Hate speech, slurs, profanity, harassment, threats, sexual content, or spam/scams are BLOCKED. Reply strictly with JSON: {"allowed": true} or {"allowed": false, "reason": "short reason"}.',
      userPrompt: text,
      maxTokens: 60,
      temperature: 0,
    });
    if (verdict) {
      try {
        const cleaned = verdict.replace(/```json|```/g, '').trim();
        const parsed = JSON.parse(cleaned);
        if (parsed && parsed.allowed === false) {
          return {
            allowed: false,
            reason: parsed.reason || 'Message flagged by chat moderation.',
          };
        }
      } catch {
        // Ignore parse failure, deterministic check already passed
      }
    }
  }

  return { allowed: true };
}

// --- M6(b) Grounded "Ask the Match" ---
export function buildMatchFacts(snapshot) {
  const activeCard = snapshot.scorecards[snapshot.currentInnings] || snapshot.scorecards[1];
  const allBatters = [
    ...snapshot.scorecards[1].batters.map((b) => ({ innings: 1, team: snapshot.teams.home.code === snapshot.battingTeamCode && snapshot.currentInnings === 1 ? snapshot.battingTeamCode : undefined, ...b })),
    ...snapshot.scorecards[2].batters.map((b) => ({ innings: 2, ...b })),
  ];
  const allBowlers = [
    ...snapshot.scorecards[1].bowlers.map((b) => ({ innings: 1, ...b })),
    ...snapshot.scorecards[2].bowlers.map((b) => ({ innings: 2, ...b })),
  ];

  return {
    matchTitle: snapshot.title,
    format: snapshot.format,
    venue: snapshot.venue,
    status: snapshot.status,
    toss: `${snapshot.tossWinner} won the toss and chose to ${snapshot.tossDecision}`,
    currentInnings: snapshot.currentInnings,
    battingTeam: snapshot.battingTeamCode,
    bowlingTeam: snapshot.bowlingTeamCode,
    score: `${snapshot.runs}/${snapshot.wickets}`,
    overs: snapshot.overs,
    oversPerInnings: snapshot.oversPerInnings,
    runRate: snapshot.runRate,
    requiredRate: snapshot.requiredRate,
    target: snapshot.target,
    runsNeeded: snapshot.runsNeeded,
    fours: snapshot.fours,
    sixes: snapshot.sixes,
    dotPct: snapshot.dotPct,
    extras: snapshot.extras,
    lastBall: snapshot.lastBall
      ? {
          overBall: snapshot.lastBall.overBall,
          batter: snapshot.lastBall.batter,
          bowler: snapshot.lastBall.bowler,
          runsTotal: snapshot.lastBall.runsTotal,
          isWicket: snapshot.lastBall.isWicket,
          commentary: snapshot.lastBall.commentary,
        }
      : null,
    innings1: {
      runs: snapshot.scorecards[1].runs,
      wickets: snapshot.scorecards[1].wickets,
      overs: snapshot.scorecards[1].overs,
      runRate: snapshot.scorecards[1].runRate,
      extras: snapshot.scorecards[1].extras,
      fours: snapshot.scorecards[1].fours,
      sixes: snapshot.scorecards[1].sixes,
      batters: snapshot.scorecards[1].batters,
      bowlers: snapshot.scorecards[1].bowlers,
      fallOfWickets: snapshot.scorecards[1].fallOfWickets,
      oversBreakdown: snapshot.scorecards[1].overSummaries.map((o) => ({
        over: o.over,
        runs: o.runs,
        wickets: o.wickets,
        bowler: o.bowler,
      })),
    },
    innings2: {
      runs: snapshot.scorecards[2].runs,
      wickets: snapshot.scorecards[2].wickets,
      overs: snapshot.scorecards[2].overs,
      runRate: snapshot.scorecards[2].runRate,
      extras: snapshot.scorecards[2].extras,
      fours: snapshot.scorecards[2].fours,
      sixes: snapshot.scorecards[2].sixes,
      batters: snapshot.scorecards[2].batters,
      bowlers: snapshot.scorecards[2].bowlers,
      fallOfWickets: snapshot.scorecards[2].fallOfWickets,
      oversBreakdown: snapshot.scorecards[2].overSummaries.map((o) => ({
        over: o.over,
        runs: o.runs,
        wickets: o.wickets,
        bowler: o.bowler,
      })),
    },
    activeBattersCount: activeCard.batters.length,
    allBatters,
    allBowlers,
    inningsSummaries: snapshot.inningsSummaries,
  };
}

const OUT_OF_SCOPE_PATTERNS = [
  /\b(weather|rain|temperature|humidity|wind|forecast)\b/i,
  /\b(ball speed|speed|kmph|mph|pace|radar|spin rpm|exit velocity)\b/i,
  /\b(who will win|predict.*winner|chances of winning|win probability|odds|betting)\b/i,
  /\b(career|odi|test match|ipl|world cup|ranking|net worth|salary|age|wife|height)\b/i,
  /\b(umpire|referee|crowd|attendance|ticket|broadcast|channel|pitch report)\b/i,
];

export function answerFromMatchFactsDeterministic(question, facts) {
  const q = String(question || '').trim();
  if (!q) {
    return {
      answer: 'Ask a question about the live match — for example top scorer, best bowler, run rate, or extras.',
      grounded: true,
      refused: false,
    };
  }

  for (const pat of OUT_OF_SCOPE_PATTERNS) {
    if (pat.test(q)) {
      return {
        answer:
          "I can't answer that from the match feed — the stored ball-by-ball data only tracks scores, overs, batters, bowlers, extras, and wickets for this live match (no weather, ball speeds, career stats, or predictions).",
        grounded: true,
        refused: true,
      };
    }
  }

  const lower = q.toLowerCase();
  const batters = facts.allBatters;
  const bowlers = facts.allBowlers;

  if (batters.length === 0 && !/(toss|venue|format|title)/.test(lower)) {
    return {
      answer: 'No deliveries have been recorded yet in this match cycle, so there are no player or scoring stats yet.',
      grounded: true,
      refused: true,
    };
  }

  if (/(top scorer|highest scorer|most runs|leading run|best batter|highest runs)/.test(lower)) {
    const sorted = [...batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
    const top = sorted[0];
    if (!top) {
      return { answer: 'No batter has recorded runs yet.', grounded: true, refused: true };
    }
    const tied = sorted.filter((b) => b.runs === top.runs);
    if (tied.length > 1) {
      const names = tied.map((b) => `${b.name} (${b.runs} off ${b.balls} balls)`).join(' and ');
      return {
        answer: `Current joint top scorers are ${names}.`,
        grounded: true,
        refused: false,
      };
    }
    return {
      answer: `${top.name} is the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`,
      grounded: true,
      refused: false,
    };
  }

  if (/(top bowler|most wickets|leading wicket|best bowler|highest wickets)/.test(lower)) {
    const sorted = [...bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
    const top = sorted[0];
    if (!top) {
      return { answer: 'No bowling figures have been recorded yet.', grounded: true, refused: true };
    }
    return {
      answer: `${top.name} leads the bowling with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runs} runs in ${top.overs} overs (economy ${top.economy}).`,
      grounded: true,
      refused: false,
    };
  }

  if (/(best economy|most economical|lowest economy)/.test(lower)) {
    const eligible = bowlers.filter((b) => b.legalBalls > 0).sort((a, b) => a.economy - b.economy);
    if (eligible.length === 0) {
      return { answer: 'No legal overs have been bowled yet to compute economy.', grounded: true, refused: true };
    }
    const best = eligible[0];
    return {
      answer: `${best.name} has the best economy rate at ${best.economy} (${best.runs} runs in ${best.overs} overs).`,
      grounded: true,
      refused: false,
    };
  }

  if (/(required rate|rrr|needed|target|chase)/.test(lower)) {
    if (!facts.target) {
      return {
        answer: `It is still Innings 1 (${facts.battingTeam} ${facts.score} in ${facts.overs} overs), so no target or required run rate has been set yet.`,
        grounded: true,
        refused: false,
      };
    }
    return {
      answer: `${facts.battingTeam} need ${facts.runsNeeded} more runs to reach the target of ${facts.target} (required rate ${facts.requiredRate} per over).`,
      grounded: true,
      refused: false,
    };
  }

  if (/(run rate|crr)/.test(lower)) {
    return {
      answer: `${facts.battingTeam}'s current run rate in Innings ${facts.currentInnings} is ${facts.runRate} (${facts.score} in ${facts.overs} overs).`,
      grounded: true,
      refused: false,
    };
  }

  if (/(extra|wide|no.?ball|bye)/.test(lower)) {
    const ex = facts.currentInnings === 2 ? facts.innings2.extras : facts.innings1.extras;
    return {
      answer: `In Innings ${facts.currentInnings}, there are ${ex.total} extras (${ex.wides} wides, ${ex.noballs} no-balls, ${ex.byes} byes, ${ex.legbyes} leg byes).`,
      grounded: true,
      refused: false,
    };
  }

  if (/(boundary|boundaries|four|six)/.test(lower)) {
    return {
      answer: `In Innings ${facts.currentInnings}, ${facts.battingTeam} have hit ${facts.fours} fours and ${facts.sixes} sixes (${facts.fours + facts.sixes} boundaries total).`,
      grounded: true,
      refused: false,
    };
  }

  if (/(dot ball|dots)/.test(lower)) {
    return {
      answer: `The dot-ball percentage in Innings ${facts.currentInnings} is ${facts.dotPct}%.`,
      grounded: true,
      refused: false,
    };
  }

  if (/(toss)/.test(lower)) {
    return {
      answer: `${facts.toss} at ${facts.venue}.`,
      grounded: true,
      refused: false,
    };
  }

  if (/(last ball|latest ball|previous ball|what just happened)/.test(lower)) {
    if (!facts.lastBall) {
      return { answer: 'No balls bowled yet.', grounded: true, refused: true };
    }
    return {
      answer: `Last ball (${facts.lastBall.overBall}): ${facts.lastBall.commentary}`,
      grounded: true,
      refused: false,
    };
  }

  const overMatch = lower.match(/\bover\s*(\d+)\b/);
  if (overMatch) {
    const targetOver = Number(overMatch[1]);
    const activeInn = facts.currentInnings === 2 ? facts.innings2 : facts.innings1;
    const found = activeInn.oversBreakdown.find((o) => o.over === targetOver);
    if (!found) {
      return {
        answer: `Over ${targetOver} hasn't been bowled yet in Innings ${facts.currentInnings}.`,
        grounded: true,
        refused: true,
      };
    }
    return {
      answer: `In Over ${found.over} of Innings ${facts.currentInnings} (bowled by ${found.bowler}), ${found.runs} runs were scored and ${found.wickets} wicket${found.wickets === 1 ? '' : 's'} fell.`,
      grounded: true,
      refused: false,
    };
  }

  if (/(last over)/.test(lower)) {
    const activeInn = facts.currentInnings === 2 ? facts.innings2 : facts.innings1;
    const completed = activeInn.oversBreakdown;
    if (completed.length === 0) {
      return { answer: 'No overs have started yet.', grounded: true, refused: true };
    }
    const lastOver = completed[completed.length - 1];
    return {
      answer: `Over ${lastOver.over} (bowled by ${lastOver.bowler}) went for ${lastOver.runs} runs and ${lastOver.wickets} wicket${lastOver.wickets === 1 ? '' : 's'}.`,
      grounded: true,
      refused: false,
    };
  }

  if (/(fall of wicket|wickets|who got out|dismissed)/.test(lower)) {
    const activeInn = facts.currentInnings === 2 ? facts.innings2 : facts.innings1;
    if (activeInn.fallOfWickets.length === 0) {
      return { answer: `No wickets have fallen yet in Innings ${facts.currentInnings}.`, grounded: true, refused: false };
    }
    const list = activeInn.fallOfWickets.map((w) => `${w.score} (${w.batter}, ${w.over} ov)`).join(', ');
    return {
      answer: `Fall of wickets in Innings ${facts.currentInnings}: ${list}.`,
      grounded: true,
      refused: false,
    };
  }

  if (/(score|summary|status|how is the match|what is the score)/.test(lower)) {
    return {
      answer: `${facts.matchTitle}: ${facts.battingTeam} are ${facts.score} after ${facts.overs} overs in Innings ${facts.currentInnings} (run rate ${facts.runRate}).`,
      grounded: true,
      refused: false,
    };
  }

  // Check if user asked about a specific player in the match
  const matchedBatter = batters.find((b) => lower.includes(b.name.toLowerCase()) || lower.includes(b.name.split(' ').pop().toLowerCase()));
  if (matchedBatter) {
    return {
      answer: `${matchedBatter.name} has ${matchedBatter.runs} runs off ${matchedBatter.balls} balls (${matchedBatter.fours} fours, ${matchedBatter.sixes} sixes, SR ${matchedBatter.strikeRate}, ${matchedBatter.dismissal}).`,
      grounded: true,
      refused: false,
    };
  }

  const matchedBowler = bowlers.find((b) => lower.includes(b.name.toLowerCase()) || lower.includes(b.name.split(' ').pop().toLowerCase()));
  if (matchedBowler) {
    return {
      answer: `${matchedBowler.name} has bowled ${matchedBowler.overs} overs for ${matchedBowler.runs} runs and ${matchedBowler.wickets} wicket${matchedBowler.wickets === 1 ? '' : 's'} (economy ${matchedBowler.economy}).`,
      grounded: true,
      refused: false,
    };
  }

  return {
    answer:
      "I couldn't verify that specific detail from the stored ball-by-ball records. Try asking about the live score, top scorer, top bowler, run rate, extras, boundaries, fall of wickets, or a specific over.",
    grounded: true,
    refused: true,
  };
}

export async function answerMatchQuestion(question, snapshot) {
  const facts = buildMatchFacts(snapshot);
  const deterministic = answerFromMatchFactsDeterministic(question, facts);

  // If deterministic check flagged out-of-scope or no data yet, refuse immediately without calling LLM
  if (deterministic.refused && OUT_OF_SCOPE_PATTERNS.some((p) => p.test(String(question || '')))) {
    return deterministic;
  }

  if (hasLLMKey()) {
    const llmAnswer = await callLLM({
      systemPrompt:
        'You are a strict cricket stats assistant. Answer ONLY using exact numbers and names from the MATCH_FACTS JSON. NEVER invent, estimate, or recall external career stats, speeds, weather, or predictions. If the JSON does not contain the answer, say clearly that the recorded match data does not include it. Keep your answer concise (1-2 sentences).',
      userPrompt: `MATCH_FACTS:\n${JSON.stringify(facts)}\n\nQUESTION: ${question}`,
      maxTokens: 140,
      temperature: 0,
    });
    if (llmAnswer) {
      return {
        answer: llmAnswer,
        grounded: true,
        refused: deterministic.refused,
      };
    }
  }

  return deterministic;
}

// --- G2 Innings Summary (3 grounded highlights) ---
export async function generateInningsSummary(inningsNumber, battingTeamCode, inningsCard, target = null) {
  const highlights = [];

  const topBatter = [...inningsCard.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  if (topBatter) {
    highlights.push(
      `${topBatter.name} anchored ${battingTeamCode} with ${topBatter.runs} off ${topBatter.balls} balls (${topBatter.fours} fours, ${topBatter.sixes} sixes).`
    );
  } else {
    highlights.push(`${battingTeamCode} finished at ${inningsCard.runs}/${inningsCard.wickets} in ${inningsCard.overs} overs.`);
  }

  const topBowler = [...inningsCard.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  if (topBowler) {
    highlights.push(
      `${topBowler.name} returned ${topBowler.wickets}/${topBowler.runs} from ${topBowler.overs} overs (econ ${topBowler.economy}).`
    );
  } else {
    highlights.push(`${inningsCard.fours} fours and ${inningsCard.sixes} sixes were struck across the innings.`);
  }

  const bestOver = [...inningsCard.overSummaries].sort((a, b) => b.runs - a.runs)[0];
  if (target && inningsNumber === 2) {
    const chased = inningsCard.runs >= target;
    highlights.push(
      chased
        ? `Chase completed! ${battingTeamCode} reached ${inningsCard.runs}/${inningsCard.wickets} to beat the ${target} target.`
        : `Fell ${target - inningsCard.runs} runs short of ${target} (${inningsCard.runs}/${inningsCard.wickets} in ${inningsCard.overs} ov).`
    );
  } else if (bestOver) {
    highlights.push(
      `Biggest surge came in Over ${bestOver.over}, taking ${bestOver.runs} runs off ${bestOver.bowler}.`
    );
  } else {
    highlights.push(`Run rate finished at ${inningsCard.runRate} with ${inningsCard.extras.total} extras conceded.`);
  }

  let generatedBy = 'grounded';
  if (hasLLMKey()) {
    const llmSummary = await callLLM({
      systemPrompt:
        'Summarize this cricket innings as a JSON array of exactly 3 short bullet strings using ONLY numbers present in the input. Return valid JSON array of 3 strings.',
      userPrompt: JSON.stringify({
        innings: inningsNumber,
        battingTeam: battingTeamCode,
        score: `${inningsCard.runs}/${inningsCard.wickets}`,
        overs: inningsCard.overs,
        topBatter,
        topBowler,
        bestOver,
        target,
      }),
      maxTokens: 180,
      temperature: 0.2,
    });
    if (llmSummary) {
      try {
        const parsed = JSON.parse(llmSummary.replace(/```json|```/g, '').trim());
        if (Array.isArray(parsed) && parsed.length === 3 && parsed.every((s) => typeof s === 'string')) {
          return {
            innings: inningsNumber,
            battingTeam: battingTeamCode,
            score: `${inningsCard.runs}/${inningsCard.wickets}`,
            overs: inningsCard.overs,
            highlights: parsed,
            generatedBy: 'ai',
            createdAt: new Date(),
          };
        }
      } catch {
        // Use deterministic grounded highlights
      }
    }
  }

  return {
    innings: inningsNumber,
    battingTeam: battingTeamCode,
    score: `${inningsCard.runs}/${inningsCard.wickets}`,
    overs: inningsCard.overs,
    highlights,
    generatedBy,
    createdAt: new Date(),
  };
}
