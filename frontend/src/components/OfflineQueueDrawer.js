import React, { useEffect, useRef } from 'react';
import { FiImage } from 'react-icons/fi';
import './OfflineQueueDrawer.css';

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeTime(isoString) {
  if (!isoString) return 'Saved locally';
  const savedMs = new Date(isoString).getTime();
  if (Number.isNaN(savedMs)) return 'Saved locally';
  const diffSec = Math.max(0, Math.floor((Date.now() - savedMs) / 1000));
  if (diffSec < 60) return 'Saved just now';
  const diffMins = Math.floor(diffSec / 60);
  if (diffMins === 1) return 'Saved 1 min ago';
  if (diffMins < 60) return `Saved ${diffMins} mins ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours === 1) return 'Saved 1 hour ago';
  if (diffHours < 24) return `Saved ${diffHours} hours ago`;
  const diffDays = Math.floor(diffHours / 24);
  return diffDays === 1 ? 'Saved 1 day ago' : `Saved ${diffDays} days ago`;
}

function getStatusBadge(status) {
  if (status === 'needs_fix') {
    return { label: 'Needs Fix', className: 'status-badge needs-fix' };
  }
  if (status === 'server_error') {
    return { label: 'Server Error', className: 'status-badge server-error' };
  }
  return { label: 'Pending Sync', className: 'status-badge pending' };
}

function sortItemsForDisplay(items) {
  const priority = { needs_fix: 0, server_error: 1, pending: 2 };
  return [...items].sort((a, b) => {
    const pA = priority[a._status] ?? 2;
    const pB = priority[b._status] ?? 2;
    if (pA !== pB) return pA - pB;
    return new Date(b._queued_at || 0).getTime() - new Date(a._queued_at || 0).getTime();
  });
}

function OfflineQueueDrawer({
  isOpen,
  onClose,
  items = [],
  effectivelyOffline = false,
  retryingId = null,
  onRetry,
  onEdit,
  onDelete,
}) {
  const closeBtnRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    previousFocusRef.current = document.activeElement;
    if (closeBtnRef.current) {
      closeBtnRef.current.focus();
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const prev = previousFocusRef.current;
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        prev.focus();
      }
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sortedItems = sortItemsForDisplay(items);

  return (
    <div
      className="offline-drawer-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-queue-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <aside className="offline-drawer-panel">
        <div className="offline-drawer-header">
          <h2 id="offline-queue-drawer-title">Offline Queue ({items.length})</h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="offline-drawer-close"
            aria-label="Close Offline Queue"
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        <div className="offline-drawer-body">
          {sortedItems.length === 0 ? (
            <div className="offline-drawer-empty">
              <p>No reports queued offline.</p>
            </div>
          ) : (
            sortedItems.map((item) => {
              const badge = getStatusBadge(item._status);
              const hasPhoto = Boolean(item._photo_blob || item._photo_meta);
              const photoSize = item._photo_meta?.size ?? item._photo_blob?.size ?? 0;
              const isRetrying = retryingId === item._local_id;
              const needsAttention = item._status === 'needs_fix' || item._status === 'server_error';

              return (
                <article
                  key={item._local_id}
                  className="queued-report-card"
                  data-local-id={item._local_id}
                >
                  <div className="queued-card-top">
                    <h3 className="queued-card-title">
                      {item.title && item.title.trim() ? item.title : 'Untitled incident'}
                    </h3>
                    <span className={badge.className}>{badge.label}</span>
                  </div>

                  {hasPhoto && (
                    <div className="queued-card-photo">
                      <span className="queued-photo-icon" aria-hidden="true">
                        <FiImage size={14} aria-hidden="true" />
                      </span>
                      <span>Photo attached ({formatBytes(photoSize)})</span>
                    </div>
                  )}

                  {!hasPhoto && item._photo_dropped_reason && (
                    <p className="queued-card-note">{item._photo_dropped_reason}</p>
                  )}

                  {item._last_error && (
                    <p className="queued-card-error" role="alert">
                      {item._last_error}
                    </p>
                  )}

                  <p className="queued-card-time">{formatRelativeTime(item._queued_at)}</p>

                  <div className="queued-card-actions">
                    <button
                      type="button"
                      className={needsAttention ? 'btn-drawer-edit primary' : 'btn-drawer-edit'}
                      onClick={() => onEdit && onEdit(item)}
                    >
                      Edit in Form
                    </button>
                    <button
                      type="button"
                      className="btn-drawer-retry"
                      disabled={effectivelyOffline || isRetrying}
                      onClick={() => onRetry && onRetry(item._local_id)}
                    >
                      {isRetrying ? 'Retrying...' : 'Retry'}
                    </button>
                    <button
                      type="button"
                      className="btn-drawer-delete"
                      disabled={isRetrying}
                      onClick={() => onDelete && onDelete(item._local_id)}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}

export default OfflineQueueDrawer;
