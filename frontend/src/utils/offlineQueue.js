import {
  getAllQueuedReports,
  getQueuedReport,
  putQueuedReport,
  deleteQueuedReport,
  MAX_PHOTO_SIZE_BYTES,
  LEGACY_QUEUE_KEY,
} from './offlineStore';

export { MAX_PHOTO_SIZE_BYTES, LEGACY_QUEUE_KEY };

const FIELD_FRIENDLY_MESSAGES = {
  title: 'Incident title is required.',
  category: 'Please select a valid category.',
  severity: 'Please select a valid severity level.',
  latitude: 'Latitude must be between -90 and 90.',
  longitude: 'Longitude must be between -180 and 180.',
  location_name: 'Location name is required.',
  reported_by: 'Reporter name is required.',
  reporter_type: 'Please select a valid reporter type.',
  reporter_contact: 'Contact number must be 20 characters or fewer.',
  reporter_email: 'Email address is invalid.',
};

const FIELD_LABELS = {
  title: 'Incident Title',
  category: 'Category',
  severity: 'Severity',
  latitude: 'Latitude',
  longitude: 'Longitude',
  location_name: 'Location Name',
  reported_by: 'Reported By',
  reporter_type: 'Reporter Type',
  reporter_contact: 'Contact Number',
  reporter_email: 'Email',
};

export function parseServerErrors(status, payload) {
  const fieldErrors = {};

  if (payload && Array.isArray(payload.errors) && payload.errors.length > 0) {
    payload.errors.forEach((err) => {
      const field = err.path || err.param || '';
      const rawMsg = typeof err.msg === 'string' ? err.msg.trim() : '';
      const message =
        rawMsg && rawMsg.toLowerCase() !== 'invalid value'
          ? rawMsg
          : FIELD_FRIENDLY_MESSAGES[field] || rawMsg || 'Invalid value.';

      if (field) {
        if (!fieldErrors[field]) {
          fieldErrors[field] = message;
        }
      }
    });

    const messages = Object.values(fieldErrors);
    const fieldKeys = Object.keys(fieldErrors);

    if (messages.length === 1) {
      return {
        fieldErrors,
        summaryMessage: messages[0],
      };
    }

    if (messages.length > 1) {
      const labels = fieldKeys.map((key) => FIELD_LABELS[key] || key);
      return {
        fieldErrors,
        summaryMessage: `Please fix the highlighted fields: ${labels.join(', ')}.`,
      };
    }

    const fallbackMsg = payload.errors
      .map((err) => err.msg)
      .filter(Boolean)
      .join('; ');
    return {
      fieldErrors,
      summaryMessage: fallbackMsg || 'Please check your input and try again.',
    };
  }

  const serverMsg =
    (payload && (payload.error || payload.message)) ||
    (status >= 500
      ? `Server error (${status}). Please retry or save this report offline.`
      : `Submission rejected (${status}). Please check your inputs and try again.`);

  return {
    fieldErrors,
    summaryMessage: String(serverMsg),
  };
}

export function buildIncidentFormData(item) {
  const formData = new FormData();
  Object.entries(item).forEach(([key, val]) => {
    if (!key.startsWith('_') && val !== undefined && val !== null) {
      formData.append(key, val);
    }
  });

  if (item._photo_blob) {
    const filename = (item._photo_meta && item._photo_meta.name) || 'incident-photo.jpg';
    formData.append('photo', item._photo_blob, filename);
  }

  return formData;
}

export async function getOfflineQueue() {
  return getAllQueuedReports();
}

export async function enqueueOfflineReport(reportData, photoFile = null, options = {}) {
  const localId =
    options.localId ||
    `offline_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const entry = {
    ...reportData,
    source_channel: reportData.source_channel || 'offline_sync',
    _queued_at: options.queuedAt || new Date().toISOString(),
    _local_id: localId,
    _status: options.status || 'pending',
    _last_error: options.lastError ?? null,
    _field_errors: options.fieldErrors ?? null,
  };

  const result = await putQueuedReport(entry, photoFile);
  const queue = await getAllQueuedReports();

  return {
    entry: result.entry,
    queue,
    photoDropped: result.photoDropped,
    photoDropReason: result.photoDropReason,
  };
}

export async function removeOfflineReport(localId) {
  return deleteQueuedReport(localId);
}

async function submitQueuedItem(item) {
  try {
    const formData = buildIncidentFormData(item);
    const response = await fetch('/api/incidents', {
      method: 'POST',
      body: formData,
    });

    if (response.ok) {
      await deleteQueuedReport(item._local_id);
      return { ok: true, status: response.status, localId: item._local_id };
    }

    const payload = await response.json().catch(() => ({}));
    const { fieldErrors, summaryMessage } = parseServerErrors(response.status, payload);
    const nextStatus = response.status >= 400 && response.status < 500 ? 'needs_fix' : 'server_error';

    await putQueuedReport({
      ...item,
      _status: nextStatus,
      _last_error: summaryMessage,
      _field_errors: Object.keys(fieldErrors).length > 0 ? fieldErrors : null,
    });

    return {
      ok: false,
      status: response.status,
      syncStatus: nextStatus,
      error: summaryMessage,
      fieldErrors,
      localId: item._local_id,
    };
  } catch {
    const networkMsg = 'Network unreachable — will retry when connectivity returns.';
    await putQueuedReport({
      ...item,
      _status: item._status === 'needs_fix' ? 'needs_fix' : 'pending',
      _last_error: networkMsg,
    });

    return {
      ok: false,
      networkError: true,
      error: networkMsg,
      localId: item._local_id,
    };
  }
}

export async function syncSingleOfflineReport(localId) {
  const item = await getQueuedReport(localId);
  if (!item) {
    const queue = await getAllQueuedReports();
    return { ok: false, notFound: true, queue };
  }

  const result = await submitQueuedItem(item);
  const queue = await getAllQueuedReports();
  return { ...result, queue };
}

export async function syncOfflineQueue({ includeNeedsFix = false } = {}) {
  const queue = await getAllQueuedReports();
  if (queue.length === 0) {
    return { synced: 0, remaining: 0, skippedNeedsFix: 0, failed: 0, queue: [] };
  }

  let synced = 0;
  let skippedNeedsFix = 0;
  let failed = 0;

  for (const item of queue) {
    if (!includeNeedsFix && item._status === 'needs_fix') {
      skippedNeedsFix += 1;
      continue;
    }

    const res = await submitQueuedItem(item);
    if (res.ok) {
      synced += 1;
    } else {
      failed += 1;
    }
  }

  const updatedQueue = await getAllQueuedReports();
  return {
    synced,
    remaining: updatedQueue.length,
    skippedNeedsFix,
    failed,
    queue: updatedQueue,
  };
}
