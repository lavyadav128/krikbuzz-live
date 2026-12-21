import webpush from 'web-push';
import { config } from '../config.js';
import { PushSubscription } from '../models/PushSubscription.js';

let publicKey = config.vapidPublicKey;
let privateKey = config.vapidPrivateKey;
let enabled = false;

export function initWebPush() {
  if (!publicKey || !privateKey) {
    // Generate ephemeral VAPID keys so the feature still works out-of-the-box locally
    const generated = webpush.generateVAPIDKeys();
    publicKey = generated.publicKey;
    privateKey = generated.privateKey;
    console.log('[push] Using generated VAPID keys (set VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY for persistence across restarts)');
  }
  try {
    webpush.setVapidDetails(config.vapidSubject, publicKey, privateKey);
    enabled = true;
    return true;
  } catch (err) {
    console.warn('[push] Failed to initialize VAPID:', err.message);
    enabled = false;
    return false;
  }
}

export function getVapidPublicKey() {
  return publicKey;
}

export async function sendWicketPushNotification(matchId, ball) {
  if (!enabled) return { sent: 0 };

  const subs = await PushSubscription.find({ matchId }).lean();
  if (subs.length === 0) return { sent: 0 };

  const payload = JSON.stringify({
    title: `WICKET! ${ball.battingTeam} ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}`,
    body: `${ball.dismissedBatter || ball.batter} out (${ball.wicketType || 'wicket'}) — ${ball.bowler} strikes at ${ball.overLabel}`,
    matchId,
    seq: ball.seq,
    url: `/?match=${encodeURIComponent(matchId)}`,
    tag: `wicket-${matchId}-${ball.seq}`,
  });

  let sent = 0;
  const expiredEndpoints = [];

  await Promise.allSettled(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          payload,
          { TTL: 60 }
        );
        sent += 1;
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          expiredEndpoints.push(sub.endpoint);
        }
      }
    })
  );

  if (expiredEndpoints.length > 0) {
    await PushSubscription.deleteMany({ endpoint: { $in: expiredEndpoints } });
  }

  return { sent, pruned: expiredEndpoints.length };
}
