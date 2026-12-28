const QUEUE_KEY = 'crisis_mapping_offline_queue_v1';

export function getOfflineQueue() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineReport(reportData) {
  const queue = getOfflineQueue();
  const entry = {
    ...reportData,
    source_channel: 'offline_sync',
    _queued_at: new Date().toISOString(),
    _local_id: `offline_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  };
  queue.push(entry);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  return entry;
}

export function removeOfflineReport(localId) {
  const next = getOfflineQueue().filter((item) => item._local_id !== localId);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(next));
  return next;
}

export async function syncOfflineQueue() {
  const queue = getOfflineQueue();
  if (queue.length === 0) return { synced: 0, remaining: 0 };

  let synced = 0;
  const remaining = [];

  for (const item of queue) {
    try {
      const formData = new FormData();
      Object.entries(item).forEach(([key, val]) => {
        if (!key.startsWith('_') && val !== undefined && val !== null) {
          formData.append(key, val);
        }
      });

      const response = await fetch('/api/incidents', {
        method: 'POST',
        body: formData,
      });

      if (response.ok) {
        synced += 1;
      } else {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }

  localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  return { synced, remaining: remaining.length };
}
