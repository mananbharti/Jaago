import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, type Ctx } from '../context.js';
import type { Conn } from '../hub.js';
import { reportEventStatus } from '../services.js';

const ClientMsg = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ping') }),
  z.object({ type: z.literal('status'), eventId: z.string().max(64), status: z.enum(['rung', 'snoozed', 'dismissed', 'missed']) }),
  z.object({ type: z.literal('alarmStatus'), alarmId: z.string().max(64), status: z.enum(['rung', 'snoozed', 'dismissed', 'missed']) }),
]);

export function wsRoutes(app: FastifyInstance, ctx: Ctx): void {
  app.get('/v1/ws', { websocket: true }, (socket, req) => {
    const tok = (req.query as { token?: string }).token ?? '';
    let conn: Conn;
    try {
      req.headers.authorization = `Bearer ${tok}`;
      const p = authenticate(ctx, req, 'session');
      conn = { userId: p.userId, deviceId: p.deviceId!, ws: socket };
    } catch {
      socket.close(4001, 'unauthorized');
      return;
    }
    ctx.hub.add(conn);
    let alive = true;
    socket.on('pong', () => { alive = true; });
    const beat = setInterval(() => {
      if (!alive) { socket.terminate(); return; }
      alive = false;
      socket.ping();
    }, 30_000);
    socket.send(JSON.stringify({ type: 'hello', deviceId: conn.deviceId, serverTime: ctx.now() }));
    socket.on('message', (raw) => {
      let msg: z.infer<typeof ClientMsg>;
      try { msg = ClientMsg.parse(JSON.parse(String(raw))); } catch { return; }
      if (msg.type === 'ping') socket.send(JSON.stringify({ type: 'pong', serverTime: ctx.now() }));
      else if (msg.type === 'status') reportEventStatus(ctx, conn.userId, msg.eventId, msg.status);
      else if (msg.type === 'alarmStatus' && msg.alarmId.startsWith('w_')) reportEventStatus(ctx, conn.userId, msg.alarmId.slice(2), msg.status);
    });
    socket.on('close', () => { clearInterval(beat); ctx.hub.remove(conn); });
  });
}
