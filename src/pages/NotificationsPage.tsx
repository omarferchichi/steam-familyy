import { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { NotificationItem } from '../types/steamdrop';
import { apiRequest, timeAgo } from '../lib/api';

export function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([]);

  useEffect(() => {
    apiRequest<{ notifications: NotificationItem[] }>('/api/notifications')
      .then((d) => setItems(d.notifications))
      .catch(() => {});
  }, []);

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 py-6">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#14C8A5]/15 text-[#14C8A5]">
          <Bell className="h-5 w-5" />
        </span>
        <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">Notifications</h1>
      </div>

      <div className="space-y-2.5">
        {items.length === 0 ? (
          <div className="rounded-[20px] border border-slate-200 bg-white p-8 text-center text-xs text-slate-400 dark:border-slate-700/70 dark:bg-[#1E293B]">
            No notifications yet.
          </div>
        ) : (
          items.map((n) => (
            <div key={n.id} className="rounded-[18px] border border-slate-200 bg-white p-4 dark:border-slate-700/70 dark:bg-[#1E293B]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-[#14C8A5]">{n.title}</p>
                <span className="text-[11px] text-slate-400">{timeAgo(n.createdAt)}</span>
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{n.body}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
