const QUEUE_KEY = 'crisis_mapping_offline_queue_v1';

const FIELD_LABELS = {
  title: 'Incident Title',
  category: 'Category',
  severity: 'Severity',
  latitude: 'Latitude',
  longitude: 'Longitude',
  location_name: 'Location Name',
  reported_by: 'Reported By',
  reporter_type: 'Reporter Type',
  reporter_organization: 'Organization',
  reporter_contact: 'Contact Number',
  reporter_email: 'Email',
};

function formatFieldLabel(field) {
  if (!field) return '';
  if (FIELD_LABELS[field]) return FIELD_LABELS[field];
  return field
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function isClientErrorStatus(status) {
  return typeof status === 'number' && status >= 400 && status < 500;
}

export async function parseApiErrorResponse(response) {
  const status = response?.status ?? 0;
  let data = null;

  try {
    data = await response.json();
  } catch {
    data = null;
  }

  const messages = [];
  const fieldErrors = {};

  if (data?.fieldErrors && typeof data.fieldErrors === 'object') {
    Object.entries(data.fieldErrors).forEach(([field, msg]) => {
      if (field && typeof msg === 'string' && msg.trim()) {
        fieldErrors[field] = msg.trim();
      }
    });
  }

  if (Array.isArray(data?.errors) && data.errors.length > 0) {
    for (const item of data.errors) {
      if (typeof item === 'string' && item.trim()) {
        messages.push(item.trim());
        continue;
      }
      if (item && typeof item === 'object') {
        const rawMsg = typeof item.msg === 'string' ? item.msg.trim() : typeof item.message === 'string' ? item.message.trim() : '';
        const field = item.field || item.path || item.param || '';
        const label = formatFieldLabel(field);
        let resolvedMsg = '';

        if (rawMsg && rawMsg.toLowerCase() !== 'invalid value') {
          resolvedMsg = rawMsg;
        } else if (label) {
          resolvedMsg = `${label} is invalid`;
        } else if (rawMsg) {
          resolvedMsg = rawMsg;
        }

        if (resolvedMsg) {
          messages.push(resolvedMsg);
          if (field && !fieldErrors[field]) {
            fieldErrors[field] = resolvedMsg;
          }
        }
      }
    }
  } else if (typeof data?.error === 'string' && data.error.trim()) {
    messages.push(data.error.trim());
  } else if (typeof data?.message === 'string' && data.message.trim()) {
    messages.push(data.message.trim());
  }

  const uniqueMessages = Array.from(new Set(messages));
  if (uniqueMessages.length === 0) {
    const fallback = status
      ? `Server returned HTTP ${status}${response?.statusText ? ` (${response.statusText})` : ''}`
      : 'Submission rejected by server';
    uniqueMessages.push(fallback);
  }

  return {
    status,
    messages: uniqueMessages,
    summary: uniqueMessages.join('; '),
    fieldErrors,
  };
}

export function getOfflineQueue() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineReport(reportData, options = {}) {
  const queue = getOfflineQueue();
  const entry = {
    ...reportData,
    source_channel: 'offline_sync',
    _queued_at: new Date().toISOString(),
    _local_id: `offline_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ...(options.hadPhoto ? { _had_photo: true } : {}),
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

export async function syncOfflineQueue(options = {}) {
  const { skipClientErrors = false } = options;
  const queue = getOfflineQueue();
  if (queue.length === 0) return { synced: 0, failed: 0, remaining: 0 };

  let synced = 0;
  let failed = 0;
  const remaining = [];

  for (const item of queue) {
    if (skipClientErrors && isClientErrorStatus(item._last_status)) {
      remaining.push(item);
      continue;
    }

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
        const parsedError = await parseApiErrorResponse(response);
        failed += 1;
        remaining.push({
          ...item,
          _last_status: response.status,
          _last_error: parsedError.summary,
        });
      }
    } catch {
      failed += 1;
      remaining.push({
        ...item,
        _last_status: null,
        _last_error: 'Network unreachable — will retry when online',
      });
    }
  }

  localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  return { synced, failed, remaining: remaining.length };
}
