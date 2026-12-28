const PUBLIC_INCIDENT_COLUMNS_LIST = [
  'id',
  'title',
  'description',
  'category',
  'severity',
  'status',
  'latitude',
  'longitude',
  'location_name',
  'reported_by',
  'reporter_type',
  'reporter_organization',
  'photo_url',
  'responders_count',
  'affected_people',
  'affected_women',
  'affected_children',
  'affected_elderly',
  'affected_disabilities',
  'estimated_damage',
  'source_channel',
  'created_at',
  'updated_at',
];

const PUBLIC_INCIDENT_COLUMNS = PUBLIC_INCIDENT_COLUMNS_LIST.join(', ');

function getPublicIncidentColumns(tableAlias) {
  if (!tableAlias) return PUBLIC_INCIDENT_COLUMNS;
  return PUBLIC_INCIDENT_COLUMNS_LIST.map((col) => `${tableAlias}.${col}`).join(', ');
}

module.exports = {
  PUBLIC_INCIDENT_COLUMNS_LIST,
  PUBLIC_INCIDENT_COLUMNS,
  getPublicIncidentColumns,
};
