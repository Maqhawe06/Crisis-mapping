// Privacy-safe product outcomes tracker (zero PII) for Stitch Loop & grant impact metrics
export function trackOutcome(
  eventName,
  { route = window.location.pathname, durationMs = null, metadata = {} } = {}
) {
  try {
    const payload = JSON.stringify({
      event_name: eventName,
      route,
      duration_ms: durationMs,
      metadata,
    });

    if (navigator.sendBeacon) {
      const blob = new Blob([payload], { type: 'application/json' });
      navigator.sendBeacon('/api/telemetry/event', blob);
    } else {
      fetch('/api/telemetry/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // Telemetry must never break UX
  }
}
