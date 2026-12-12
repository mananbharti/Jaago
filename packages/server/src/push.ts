import webpush from 'web-push';
import { kvGet, kvSet, type DB } from './db.js';

export interface PushSender {
  publicKey: string;
  send(sub: webpush.PushSubscription, payload: object, opts?: { urgency?: 'high' | 'normal'; ttl?: number }): Promise<'ok' | 'gone' | 'error'>;
}

export function webPushSender(db: DB, subject: string): PushSender {
  let pub = kvGet(db, 'vapid_public');
  let priv = kvGet(db, 'vapid_private');
  if (!pub || !priv) {
    const k = webpush.generateVAPIDKeys();
    pub = k.publicKey; priv = k.privateKey;
    kvSet(db, 'vapid_public', pub);
    kvSet(db, 'vapid_private', priv);
  }
  const details = { subject, publicKey: pub, privateKey: priv };
  return {
    publicKey: pub,
    async send(sub, payload, opts = {}) {
      try {
        await webpush.sendNotification(sub, JSON.stringify(payload), { vapidDetails: details, TTL: opts.ttl ?? 600, urgency: opts.urgency ?? 'high' });
        return 'ok';
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        return code === 404 || code === 410 ? 'gone' : 'error';
      }
    },
  };
}

/** Records pushes instead of sending them (tests). */
export function memoryPushSender(): PushSender & { sent: { endpoint: string; payload: any }[] } {
  const sent: { endpoint: string; payload: any }[] = [];
  return {
    publicKey: 'test-public-key',
    sent,
    async send(sub, payload) {
      if (sub.endpoint.includes('gone')) return 'gone';
      sent.push({ endpoint: sub.endpoint, payload });
      return 'ok';
    },
  };
}
