// "Do No Harm" privacy redaction for public/unauthenticated views
function isPublicView(req) {
  const role = String(req.headers['x-role'] || req.query.role || 'eoc').toLowerCase();
  return role === 'public';
}

function redactForPublic(incident) {
  const sensitive = ['conflict', 'displacement', 'disease'].includes(incident.category);
  const lat = Number(incident.latitude);
  const lng = Number(incident.longitude);
  return {
    ...incident,
    reported_by:
      incident.reporter_type === 'emergency' || incident.reporter_type === 'government'
        ? incident.reporter_organization || 'Official Agency'
        : 'Redacted (Do No Harm)',
    reporter_contact: null,
    reporter_email: null,
    latitude: sensitive && Number.isFinite(lat) ? Number((Math.round(lat * 200) / 200).toFixed(4)) : lat,
    longitude: sensitive && Number.isFinite(lng) ? Number((Math.round(lng * 200) / 200).toFixed(4)) : lng,
    privacy_redacted: true,
  };
}

module.exports = {
  isPublicView,
  redactForPublic,
};
