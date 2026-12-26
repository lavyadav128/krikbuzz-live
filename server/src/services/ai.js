import { config } from '../config.js';
import { computeInningsScorecard } from './cricketEngine.js';

/**
 * Call Google Gemini REST API directly as a secondary provider failover.
 */
async function callGeminiDirect(messages, { temperature = 0.2, maxTokens = 220, timeoutMs = 8000 } = {}) {
  if (!config.geminiApiKey) return null;

  const systemParts = messages
    .filter((m) => m.role === 'system')
    .map((m) => ({ text: m.content }));
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      config.geminiModel
    )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(systemParts.length > 0 ? { systemInstruction: { parts: systemParts } } : {}),
        contents,
        generationConfig: { temperature, maxOutputTokens: maxTokens },
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (text) return { text, model: `gemini:${config.geminiModel}` };
  } catch {
    clearTimeout(timer);
  }
  return null;
}

/**
 * Multi-provider LLM caller:
 *   1. OpenRouter primary -> fallback model
 *   2. Google Gemini direct API failover
 *   3. Returns null (caller uses grounded deterministic fallback)
 */
export async function callLLM(messages, { temperature = 0.2, maxTokens = 220, timeoutMs = 8000 } = {}) {
  if (config.openRouterApiKey) {
    const models = [config.openRouterModel, config.openRouterFallbackModel].filter(Boolean);
    for (const model of models) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${config.openRouterApiKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': config.openRouterSiteUrl,
            'X-Title': config.openRouterAppName,
          },
          body: JSON.stringify({
            model,
            temperature,
            max_tokens: maxTokens,
            // Disable chain-of-thought reasoning on hybrid models so JSON/commentary returns in <1s
            reasoning: { enabled: false },
            messages,
          }),
        });
        clearTimeout(timer);
        if (!res.ok) continue;
        const json = await res.json();
        const text = json?.choices?.[0]?.message?.content?.trim();
        if (text) return { text, model: `openrouter:${model}` };
      } catch {
        clearTimeout(timer);
      }
    }
  }

  return callGeminiDirect(messages, { temperature, maxTokens, timeoutMs });
}

// Backwards-compatible alias inside this module
const callOpenRouter = callLLM;

/**
 * Verify that any standalone numbers mentioned in AI commentary actually appear in the ball's allowed set
 * (prevents hallucinated scores, distances like "104m six", or speeds like "148 kmph").
 */
export function commentaryPassesNumberGuardrail(commentary, ball) {
  if (!commentary || typeof commentary !== 'string') return false;
  const nums = commentary.match(/\d+(?:\.\d+)?/g) || [];
  if (nums.length === 0) return true;

  const allowed = new Set([
    String(ball.runsOffBat),
    String(ball.extras),
    String(ball.totalRuns),
    String(ball.over),
    String(ball.ballInOver),
    String(ball.overLabel),
    String(ball.scoreAfter?.runs),
    String(ball.scoreAfter?.wickets),
    String(ball.scoreAfter?.overs),
    String(ball.scoreAfter?.runRate),
    String(ball.scoreAfter?.target ?? ''),
    String(ball.scoreAfter?.requiredRuns ?? ''),
    String(ball.scoreAfter?.ballsRemaining ?? ''),
    String(ball.innings),
    '1',
    '2',
    '3',
    '4',
    '6',
  ]);

  // Block invented units like "105m" or "145 km/h" or "145kph"
  if (/\b\d+\s*(m|meter|meters|metre|metres|kmph|kph|km\/h|mph|yrds|yards)\b/i.test(commentary)) {
    return false;
  }

  for (const n of nums) {
    if (!allowed.has(n)) return false;
  }
  return true;
}

/**
 * Crisp deterministic commentary built strictly from the structured ball event.
 */
export function buildDeterministicCommentary(ball) {
  const { batter, bowler, eventLabel, isWicket, wicketType, fielder, extraType, totalRuns, scoreAfter, overLabel } = ball;
  const score = `${scoreAfter.runs}/${scoreAfter.wickets}`;

  if (isWicket) {
    const how =
      wicketType === 'bowled'
        ? 'clean bowled!'
        : wicketType === 'lbw'
        ? 'trapped LBW!'
        : wicketType === 'caught'
        ? `caught by ${fielder || 'the fielder'}!`
        : wicketType === 'stumped'
        ? `stumped by ${fielder || 'the keeper'}!`
        : `run out by ${fielder || 'the fielder'}!`;
    return `${overLabel} WICKET! ${bowler} strikes — ${ball.dismissedBatter || batter} is ${how} ${ball.battingTeam} ${score}.`;
  }
  if (extraType === 'wide') {
    return `${overLabel} Wide from ${bowler}, ${totalRuns} extra${totalRuns > 1 ? 's' : ''} added. ${ball.battingTeam} ${score}.`;
  }
  if (extraType === 'noball') {
    return `${overLabel} No-ball! ${bowler} oversteps, ${totalRuns} run${totalRuns > 1 ? 's' : ''} added to ${ball.battingTeam} (${score}).`;
  }
  if (ball.runsOffBat === 6) {
    const phrases = [
      `launched straight back over ${bowler} for a huge SIX!`,
      `dispatches ${bowler} high and handsome for SIX!`,
      `crushes ${bowler} over the ropes — SIX runs!`,
    ];
    return `${overLabel} ${batter} ${phrases[ball.seq % phrases.length]} ${ball.battingTeam} ${score}.`;
  }
  if (ball.runsOffBat === 4) {
    const phrases = [
      `threads the gap off ${bowler} for FOUR!`,
      `cracks ${bowler} to the fence — FOUR runs!`,
      `times it sweetly off ${bowler} for a crisp FOUR!`,
    ];
    return `${overLabel} ${batter} ${phrases[ball.seq % phrases.length]} ${ball.battingTeam} ${score}.`;
  }
  if (extraType === 'bye' || extraType === 'legbye') {
    return `${overLabel} ${totalRuns} ${extraType === 'bye' ? 'bye' : 'leg-bye'} taken off ${bowler}. ${ball.battingTeam} ${score}.`;
  }
  if (eventLabel === '0') {
    return `${overLabel} Dot ball from ${bowler}, ${batter} plays it back solidly. ${ball.battingTeam} ${score}.`;
  }
  return `${overLabel} ${batter} works ${bowler} for ${totalRuns} run${totalRuns > 1 ? 's' : ''}. ${ball.battingTeam} ${score}.`;
}

/**
 * M6(a): Generate one line of AI commentary strictly from the ball data JSON.
 * Never throws; always returns a verified string and source ('ai' | 'fallback').
 */
export async function generateBallCommentary(ball) {
  const factPayload = {
    over: ball.overLabel,
    battingTeam: ball.battingTeam,
    bowler: ball.bowler,
    batter: ball.batter,
    event: ball.eventLabel,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    fielder: ball.fielder,
    scoreAfter: `${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}`,
    requiredRuns: ball.scoreAfter.requiredRuns,
    ballsRemaining: ball.scoreAfter.ballsRemaining,
  };

  const result = await callOpenRouter(
    [
      {
        role: 'system',
        content:
          'You are a crisp live cricket commentator. Write EXACTLY ONE punchy sentence (max 22 words) describing ONLY the ball event JSON provided. NEVER invent shot distances, bowling speeds, pitch details, crowd stats, or any number not present in the JSON. Plain text only, no quotes.',
      },
      { role: 'user', content: JSON.stringify(factPayload) },
    ],
    { temperature: 0.45, maxTokens: 60, timeoutMs: 5500 }
  );

  if (result?.text) {
    const cleaned = result.text.replace(/^["']|["']$/g, '').replace(/\s+/g, ' ').trim();
    if (cleaned.length > 8 && cleaned.length <= 220 && commentaryPassesNumberGuardrail(cleaned, ball)) {
      return { commentary: cleaned, source: 'ai' };
    }
  }

  return { commentary: buildDeterministicCommentary(ball), source: 'fallback' };
}

/**
 * Authoritative Match Fact Sheet computed directly from stored MongoDB balls.
 * Used as the SINGLE source of truth for "Ask the match" — the LLM never computes arithmetic!
 */
export function buildMatchFactSheet(match, balls) {
  const cycleBalls = balls
    .filter((b) => b.cycle === match.cycle)
    .sort((a, b) => a.seq - b.seq);

  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const inn1 = computeInningsScorecard(inn1Balls, {
    battingTeam: match.teams.teamA.shortName,
    bowlingTeam: match.teams.teamB.shortName,
    totalOvers: match.totalOvers,
  });

  const target = inn2Balls.length > 0 || match.currentInnings === 2 ? inn1.runs + 1 : null;
  const inn2 = computeInningsScorecard(inn2Balls, {
    battingTeam: match.teams.teamB.shortName,
    bowlingTeam: match.teams.teamA.shortName,
    totalOvers: match.totalOvers,
    target,
  });

  const allBatters = [...inn1.batters, ...inn2.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const allBowlers = [...inn1.bowlers, ...inn2.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);

  return {
    match: {
      matchId: match.matchId,
      title: match.title,
      venue: match.venue,
      format: match.format,
      totalOvers: match.totalOvers,
      status: match.status,
      cycle: match.cycle,
      currentInnings: match.currentInnings,
      toss: match.toss,
      result: match.result || 'Match in progress',
      totalBallsRecorded: cycleBalls.length,
    },
    innings1: {
      team: inn1.battingTeam,
      score: `${inn1.runs}/${inn1.wickets}`,
      runs: inn1.runs,
      wickets: inn1.wickets,
      overs: inn1.overs,
      runRate: inn1.runRate,
      fours: inn1.fours,
      sixes: inn1.sixes,
      extras: inn1.extras,
      topScorer: inn1.topScorer,
      topWicketTaker: inn1.topWicketTaker,
      batters: inn1.batters,
      bowlers: inn1.bowlers,
      fallOfWickets: inn1.fallOfWickets,
      oversBreakdown: inn1.oversBreakdown,
    },
    innings2:
      inn2Balls.length > 0
        ? {
            team: inn2.battingTeam,
            score: `${inn2.runs}/${inn2.wickets}`,
            runs: inn2.runs,
            wickets: inn2.wickets,
            overs: inn2.overs,
            runRate: inn2.runRate,
            target: inn2.target,
            requiredRuns: inn2.requiredRuns,
            ballsRemaining: inn2.ballsRemaining,
            requiredRunRate: inn2.requiredRunRate,
            fours: inn2.fours,
            sixes: inn2.sixes,
            extras: inn2.extras,
            topScorer: inn2.topScorer,
            topWicketTaker: inn2.topWicketTaker,
            batters: inn2.batters,
            bowlers: inn2.bowlers,
            fallOfWickets: inn2.fallOfWickets,
            oversBreakdown: inn2.oversBreakdown,
          }
        : null,
    matchLeaders: {
      topScorer: allBatters[0] || null,
      topWicketTaker: allBowlers[0] || null,
      mostSixes: [...allBatters].sort((a, b) => b.sixes - a.sixes)[0] || null,
      mostFours: [...allBatters].sort((a, b) => b.fours - a.fours)[0] || null,
    },
    lastBalls: cycleBalls.slice(-10).map((b) => ({
      seq: b.seq,
      over: b.overLabel,
      batter: b.batter,
      bowler: b.bowler,
      event: b.eventLabel,
      runs: b.totalRuns,
      isWicket: b.isWicket,
      scoreAfter: `${b.scoreAfter.runs}/${b.scoreAfter.wickets}`,
    })),
    noteOnUnavailableData:
      'NOT stored in database: weather, temperature, humidity, ball speed/kmph, shot distances, DRS/Hawk-Eye, player age/salary/personal life, ticket prices, historical career stats, future match predictions/guarantees.',
  };
}

/**
 * Deterministic grounded Q&A fallback (also used as guardrail validator when OpenRouter is unavailable).
 */
export function deterministicAskAnswer(question, factSheet) {
  const q = String(question || '').toLowerCase();

  // Detect clearly out-of-scope questions first -> honest refusal
  const unanswerablePatterns = [
    /weather|rain|temperature|humidity|wind|forecast/,
    /salary|net worth|age|wife|girlfriend|birthday|height|instagram|career|world cup|ipl history|previous match/,
    /ticket|price|parking|broadcast|tv channel|umpire name|referee|pitch report|speed|kmph|kph|distance|meter|metre|drs|hawk.?eye/,
    /who will win|guarantee|predict the final|stock|bitcoin|prime minister|president/,
  ];
  for (const rx of unanswerablePatterns) {
    if (rx.test(q)) {
      return {
        answer:
          "I don't have that information in the live match database, so I won't guess. Ask me about scores, overs, run rate, top scorers, bowlers, wickets, extras, boundaries, or recent balls.",
        refused: true,
        sources: ['guardrail:out_of_scope'],
      };
    }
  }

  const active = factSheet.innings2 || factSheet.innings1;

  if (factSheet.match.totalBallsRecorded === 0) {
    return {
      answer: 'No balls have been bowled yet in the current match cycle. Ask again once play starts!',
      refused: true,
      sources: ['match.totalBallsRecorded'],
    };
  }

  if (/top scorer|most runs|highest score|leading scorer|best batter|orange cap/.test(q)) {
    const ts = factSheet.matchLeaders.topScorer;
    if (!ts) {
      return { answer: "I don't have batter stats yet.", refused: true, sources: [] };
    }
    return {
      answer: `${ts.name} is the top scorer with ${ts.runs} runs off ${ts.balls} balls (${ts.fours} fours, ${ts.sixes} sixes, SR ${ts.strikeRate}).`,
      refused: false,
      sources: ['matchLeaders.topScorer'],
    };
  }

  if (/top wicket|most wickets|best bowler|leading bowler|purple cap/.test(q)) {
    const tw = factSheet.matchLeaders.topWicketTaker;
    if (!tw || tw.wickets === 0) {
      return { answer: 'No wickets have fallen yet in this match cycle.', refused: false, sources: ['matchLeaders.topWicketTaker'] };
    }
    return {
      answer: `${tw.name} leads the bowling with ${tw.wickets} wicket${tw.wickets > 1 ? 's' : ''} for ${tw.runs} runs in ${tw.overs} overs (econ ${tw.economy}).`,
      refused: false,
      sources: ['matchLeaders.topWicketTaker'],
    };
  }

  if (/score|standing|status|how is|what's happening|live/.test(q)) {
    let ans = `${active.team} are ${active.score} in ${active.overs} overs (RR ${active.runRate}).`;
    if (factSheet.innings2) {
      ans += ` Target: ${factSheet.innings2.target} (need ${factSheet.innings2.requiredRuns} off ${factSheet.innings2.ballsRemaining} balls, RRR ${factSheet.innings2.requiredRunRate ?? 0}).`;
      ans += ` Earlier, ${factSheet.innings1.team} posted ${factSheet.innings1.score} (${factSheet.innings1.overs}).`;
    }
    if (factSheet.match.status === 'completed') ans += ` Result: ${factSheet.match.result}`;
    return { answer: ans, refused: false, sources: ['innings1', ...(factSheet.innings2 ? ['innings2'] : [])] };
  }

  if (/six|sixes|6s/.test(q)) {
    const total6 = factSheet.innings1.sixes + (factSheet.innings2?.sixes || 0);
    const leader = factSheet.matchLeaders.mostSixes;
    return {
      answer: `There have been ${total6} six${total6 === 1 ? '' : 'es'} in the match so far.${leader && leader.sixes > 0 ? ` ${leader.name} leads with ${leader.sixes}.` : ''}`,
      refused: false,
      sources: ['innings1.sixes', 'matchLeaders.mostSixes'],
    };
  }

  if (/four|fours|4s|boundar/.test(q)) {
    const total4 = factSheet.innings1.fours + (factSheet.innings2?.fours || 0);
    const total6 = factSheet.innings1.sixes + (factSheet.innings2?.sixes || 0);
    return {
      answer: `Boundaries so far: ${total4} fours and ${total6} sixes (${total4 + total6} total).`,
      refused: false,
      sources: ['innings1.fours', 'innings1.sixes'],
    };
  }

  if (/extra|wide|no.?ball|bye/.test(q)) {
    const e1 = factSheet.innings1.extras;
    const e2 = factSheet.innings2?.extras;
    const total = e1.total + (e2?.total || 0);
    return {
      answer: `Total extras: ${total}. Innings 1 (${factSheet.innings1.team}): ${e1.total} (wd ${e1.wides}, nb ${e1.noballs}, b ${e1.byes}, lb ${e1.legbyes}).${e2 ? ` Innings 2 (${factSheet.innings2.team}): ${e2.total} (wd ${e2.wides}, nb ${e2.noballs}, b ${e2.byes}, lb ${e2.legbyes}).` : ''}`,
      refused: false,
      sources: ['innings1.extras', ...(e2 ? ['innings2.extras'] : [])],
    };
  }

  if (/last ball|recent|last over/.test(q)) {
    const last = factSheet.lastBalls.slice(-3);
    const summary = last.map((b) => `${b.over}: ${b.event} (${b.batter} vs ${b.bowler})`).join('; ');
    return {
      answer: `Recent deliveries: ${summary}. Current score: ${active.team} ${active.score}.`,
      refused: false,
      sources: ['lastBalls'],
    };
  }

  if (/run rate|crr|rrr|required|target|need/.test(q)) {
    if (factSheet.innings2) {
      return {
        answer: `${factSheet.innings2.team} need ${factSheet.innings2.requiredRuns} runs off ${factSheet.innings2.ballsRemaining} balls (target ${factSheet.innings2.target}). Current RR: ${factSheet.innings2.runRate}, Required RR: ${factSheet.innings2.requiredRunRate ?? 0}.`,
        refused: false,
        sources: ['innings2.runRate', 'innings2.requiredRunRate', 'innings2.target'],
      };
    }
    return {
      answer: `${factSheet.innings1.team}'s current run rate is ${factSheet.innings1.runRate} (${factSheet.innings1.score} in ${factSheet.innings1.overs} overs).`,
      refused: false,
      sources: ['innings1.runRate'],
    };
  }

  if (/wicket|fall of|out/.test(q)) {
    const fow = [...factSheet.innings1.fallOfWickets, ...(factSheet.innings2?.fallOfWickets || [])];
    if (fow.length === 0) return { answer: 'No wickets have fallen yet in this match cycle.', refused: false, sources: ['fallOfWickets'] };
    const list = fow.slice(-5).map((w) => `${w.batter} (${w.score} at ${w.over})`).join(', ');
    return { answer: `Wickets fallen (${fow.length}): ${list}.`, refused: false, sources: ['fallOfWickets'] };
  }

  // Try matching a specific player name in the question
  const allPlayers = [
    ...factSheet.innings1.batters,
    ...(factSheet.innings2?.batters || []),
    ...factSheet.innings1.bowlers,
    ...(factSheet.innings2?.bowlers || []),
  ];
  for (const p of allPlayers) {
    const first = p.name.toLowerCase().split(' ')[0];
    const last = p.name.toLowerCase().split(' ').pop();
    if (q.includes(p.name.toLowerCase()) || (last.length > 3 && q.includes(last)) || (first.length > 4 && q.includes(first))) {
      if ('strikeRate' in p) {
        return {
          answer: `${p.name} has scored ${p.runs} runs off ${p.balls} balls (${p.fours}x4, ${p.sixes}x6, SR ${p.strikeRate}, ${p.dismissal}).`,
          refused: false,
          sources: ['batters'],
        };
      }
      return {
        answer: `${p.name} has bowling figures of ${p.wickets}/${p.runs} in ${p.overs} overs (economy ${p.economy}, dots ${p.dots}).`,
        refused: false,
        sources: ['bowlers'],
      };
    }
  }

  // Safe refusal for anything else we can't verify deterministically
  return {
    answer:
      "I can only answer questions strictly from the stored match data (scores, overs, run rate, batters, bowlers, wickets, extras, boundaries, and recent balls). Try asking 'Who is the top scorer?' or 'What is the required run rate?'.",
    refused: true,
    sources: ['guardrail:insufficient_data'],
  };
}

/**
 * M6(b): Grounded "Ask the match" endpoint logic.
 * Computes an authoritative Match Fact Sheet from DB balls, queries OpenRouter with strict
 * zero-hallucination instructions, and returns { answer, refused, grounded, sources, source }.
 */
export async function answerMatchQuestion(question, match, balls) {
  const factSheet = buildMatchFactSheet(match, balls);

  if (factSheet.match.totalBallsRecorded === 0) {
    return {
      answer: 'No deliveries have been recorded in this match cycle yet. Check back in a few seconds!',
      grounded: true,
      refused: true,
      sources: ['match.totalBallsRecorded'],
      source: 'guardrail',
    };
  }

  if (config.openRouterApiKey || config.geminiApiKey) {
    const result = await callOpenRouter(
      [
        {
          role: 'system',
          content: [
            'You are Krikbuzz Live Match Analyst. Answer the user question using ONLY the JSON Fact Sheet provided.',
            'STRICT RULES:',
            '1. NEVER invent, estimate, or extrapolate ANY statistic, number, player fact, speed, distance, weather, or future outcome not explicitly in the JSON.',
            '2. If the question cannot be fully answered from the JSON, politely refuse by stating you do not have that data in the live match database.',
            '3. Keep the answer concise (1-3 sentences) and cite exact figures from the JSON.',
            '4. Return ONLY valid JSON: {"answer": "...", "refused": true|false, "sources": ["key1", "key2"]}.',
          ].join('\n'),
        },
        {
          role: 'user',
          content: `FACT SHEET:\n${JSON.stringify(factSheet)}\n\nQUESTION: ${question}`,
        },
      ],
      { temperature: 0.0, maxTokens: 200, timeoutMs: 7000 }
    );

    if (result?.text) {
      const jsonMatch = result.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[0]);
          if (typeof parsed.answer === 'string' && parsed.answer.trim().length > 0) {
            return {
              answer: parsed.answer.trim(),
              grounded: true,
              refused: Boolean(parsed.refused),
              sources: Array.isArray(parsed.sources) ? parsed.sources : ['factSheet'],
              source: 'ai',
            };
          }
        } catch {
          // Fall through to deterministic grounded answer
        }
      }
    }
  }

  const fallback = deterministicAskAnswer(question, factSheet);
  return {
    ...fallback,
    grounded: true,
    source: 'deterministic',
  };
}

/**
 * G2: Generate an AI innings summary with EXACTLY 3 grounded highlights when an innings ends.
 */
export async function generateInningsSummary(inningsScorecard, inningsNumber, matchTitle) {
  const summaryFacts = {
    matchTitle,
    innings: inningsNumber,
    battingTeam: inningsScorecard.battingTeam,
    bowlingTeam: inningsScorecard.bowlingTeam,
    score: `${inningsScorecard.runs}/${inningsScorecard.wickets}`,
    overs: inningsScorecard.overs,
    runRate: inningsScorecard.runRate,
    fours: inningsScorecard.fours,
    sixes: inningsScorecard.sixes,
    extras: inningsScorecard.extras.total,
    topScorer: inningsScorecard.topScorer,
    topWicketTaker: inningsScorecard.topWicketTaker,
    bestOver: [...inningsScorecard.oversBreakdown].sort((a, b) => b.runs - a.runs)[0] || null,
  };

  if (config.openRouterApiKey || config.geminiApiKey) {
    const result = await callOpenRouter(
      [
        {
          role: 'system',
          content:
            'Summarize the completed cricket innings using ONLY the provided JSON stats. Do not invent any numbers. Respond ONLY with JSON: {"headline": "short crisp headline", "highlights": ["highlight 1", "highlight 2", "highlight 3"]}.',
        },
        { role: 'user', content: JSON.stringify(summaryFacts) },
      ],
      { temperature: 0.25, maxTokens: 220, timeoutMs: 7000 }
    );
    if (result?.text) {
      const m = result.text.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          const parsed = JSON.parse(m[0]);
          if (parsed.headline && Array.isArray(parsed.highlights) && parsed.highlights.length === 3) {
            return {
              innings: inningsNumber,
              battingTeam: inningsScorecard.battingTeam,
              score: `${inningsScorecard.runs}/${inningsScorecard.wickets}`,
              headline: parsed.headline,
              highlights: parsed.highlights.map(String),
              source: 'ai',
              generatedAt: new Date(),
            };
          }
        } catch {
          // Fall through to deterministic summary
        }
      }
    }
  }

  const ts = inningsScorecard.topScorer;
  const tw = inningsScorecard.topWicketTaker;
  const bestOver = summaryFacts.bestOver;

  return {
    innings: inningsNumber,
    battingTeam: inningsScorecard.battingTeam,
    score: `${inningsScorecard.runs}/${inningsScorecard.wickets}`,
    headline: `${inningsScorecard.battingTeam} finish on ${inningsScorecard.runs}/${inningsScorecard.wickets} in ${inningsScorecard.overs} overs (RR ${inningsScorecard.runRate})`,
    highlights: [
      ts
        ? `Top bat: ${ts.name} smashed ${ts.runs} (${ts.balls}b, ${ts.fours}×4, ${ts.sixes}×6, SR ${ts.strikeRate}).`
        : `${inningsScorecard.battingTeam} totaled ${inningsScorecard.runs} runs.`,
      tw && tw.wickets > 0
        ? `Pick of the bowlers: ${tw.name} took ${tw.wickets}/${tw.runs} in ${tw.overs} overs (econ ${tw.economy}).`
        : `Disciplined batting kept wickets intact with ${inningsScorecard.wickets} lost.`,
      bestOver
        ? `Biggest over: Over ${bestOver.over} yielded ${bestOver.runs} runs; innings featured ${inningsScorecard.fours} fours & ${inningsScorecard.sixes} sixes.`
        : `Boundary tally: ${inningsScorecard.fours} fours and ${inningsScorecard.sixes} sixes (${inningsScorecard.extras.total} extras).`,
    ],
    source: 'fallback',
    generatedAt: new Date(),
  };
}
