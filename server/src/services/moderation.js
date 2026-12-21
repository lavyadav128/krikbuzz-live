import { config } from '../config.js';
import { callLLM } from './ai.js';

// Fast deterministic blocklist for English & common Hindi/Hinglish abuse, hate speech, threats & slurs.
// Runs before the LLM so obvious abuse is always blocked instantaneously (even without an API key).
const ABUSE_PATTERNS = [
  /\b(fuck|fucker|fucking|fck|fuk|motherfucker|mf)\b/i,
  /\b(shit|bullshit|bitch|btch|bastard|asshole|arsehole|dickhead|dumbass|moron|idiot|retard|retarded|slut|whore|cunt|prick|pussy|cock)\b/i,
  /\b(kill\s+yourself|kys|go\s+die|i\s+will\s+kill\s+you|murder\s+you|hope\s+you\s+die|burn\s+in\s+hell|rape|terrorist)\b/i,
  /\b(nigger|nigga|faggot|fag|kike|chink|spic|paki)\b/i,
  /\b(bhenchod|behenchod|bhosdike|madarchod|mc|bc|chutiya|chutia|harami|kamina|kamine|gandu|lauda|loda|randi|saala\s+kutta|kutta\s+kamina|suar)\b/i,
  /\b(stfu|shut\s+up\s+loser|you\s+are\s+trash|piece\s+of\s+shit|scumbag)\b/i,
];

function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/[3]/g, 'e')
    .replace(/[1!|]/g, 'i')
    .replace(/[0]/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/[7]/g, 't')
    .replace(/[*_.\-~]+/g, '')
    .replace(/(.)\1{2,}/g, '$1$1')
    .trim();
}

export function deterministicModerationCheck(text) {
  const raw = String(text || '');
  const normalized = normalizeText(raw);

  // Also test a space-stripped copy for tricks like "f u c k"
  const compact = raw
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

  for (const rx of ABUSE_PATTERNS) {
    if (rx.test(raw) || rx.test(normalized)) {
      return { blocked: true, reason: 'Message contains abusive or offensive language.', layer: 'rule' };
    }
  }

  // Catch extreme spaced-out profanity
  const compactTerms = ['fuck', 'bitch', 'asshole', 'nigger', 'faggot', 'madarchod', 'bhenchod', 'chutiya', 'killyourself'];
  for (const term of compactTerms) {
    if (compact.includes(term) && term.length >= 4) {
      return { blocked: true, reason: 'Message violates community guidelines.', layer: 'rule' };
    }
  }

  // Spam / excessive shouting check (allow normal cricket hype like "SIX!!!" or "WHAT A SHOT")
  if (/(.)\1{14,}/.test(raw)) {
    return { blocked: true, reason: 'Message flagged as spam (excessive repetition).', layer: 'rule' };
  }

  return { blocked: false, reason: null, layer: 'rule' };
}

/**
 * Two-layer moderation:
 *   1. Deterministic normalized pattern check (0ms, works offline/no key)
 *   2. OpenRouter LLM moderation classifier for subtle harassment, threats, or hate speech
 */
export async function moderateChatMessage(text) {
  const ruleResult = deterministicModerationCheck(text);
  if (ruleResult.blocked) return ruleResult;

  if (!config.openRouterApiKey && !config.geminiApiKey) {
    return { blocked: false, reason: null, layer: 'rule-only' };
  }

  try {
    const llmRes = await callLLM(
      [
        {
          role: 'system',
          content:
            'You are a strict live-sports chat moderator for a cricket app. Block profanity, slurs, harassment, personal attacks, threats, hate speech, sexual content, or coded/obfuscated abuse in English or Hinglish. Allow enthusiastic sports banter like "what a six", "robbed!", "come on bowlers", "easy win". Respond ONLY with compact JSON: {"blocked": true|false, "reason": "short reason or empty string"}.',
        },
        { role: 'user', content: `Message: ${JSON.stringify(text)}` },
      ],
      { temperature: 0, maxTokens: 80, timeoutMs: 4000 }
    );

    const content = llmRes?.text || '';
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) return { blocked: false, reason: null, layer: 'llm-unparsed' };

    const parsed = JSON.parse(match[0]);
    if (parsed.blocked === true) {
      return {
        blocked: true,
        reason: parsed.reason || 'Message blocked by AI moderation for abusive content.',
        layer: 'ai',
      };
    }
    return { blocked: false, reason: null, layer: 'ai' };
  } catch {
    // Fail open to rule layer on LLM network timeout so legitimate fans aren't blocked
    return { blocked: false, reason: null, layer: 'llm-timeout' };
  }
}
