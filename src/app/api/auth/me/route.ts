import { and, count, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { notifications } from '@/db/schema';
import { jsonOk } from '@/lib/api/http';
import { getCurrentUser, toSafeUser } from '@/lib/auth/session';

export async function GET(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) {
    return jsonOk({ user: null, unreadNotifications: 0 });
  }

  const db = getDb();
  const [unread] = await db
    .select({ value: count() })
    .from(notifications)
    .where(and(eq(notifications.recipientId, user.id), eq(notifications.isRead, false)));

  return jsonOk({
    user: toSafeUser(user),
    unreadNotifications: unread?.value ?? 0,
  });
}
