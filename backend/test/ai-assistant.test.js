const assert = require('assert');

if (!process.env.SQLITE_DB_PATH) {
  process.env.SQLITE_DB_PATH = '/tmp/crisis_ai_unit_test.db';
}

const aiRouter = require('../src/routes/ai');

const { buildOfflineReply, looksLikeIncidentReport } = aiRouter;

const sampleIncidents = [
  {
    id: 1,
    title: 'Flash Flood in Mzilikazi',
    category: 'flood',
    severity: 'critical',
    status: 'active',
    location_name: 'Mzilikazi, Bulawayo',
    affected_people: 120,
    responders_count: 14,
  },
  {
    id: 2,
    title: 'Clinic Power Outage',
    category: 'infrastructure',
    severity: 'high',
    status: 'active',
    location_name: 'Mbare, Harare',
    affected_people: 45,
    responders_count: 6,
  },
];

const sampleDraft = {
  title: 'Bridge Collapse',
  category: 'flood',
  severity: 'critical',
  location_name: 'Mzilikazi',
  affected_people: 30,
};

function runTests() {
  // 1. Dispatch question returns dispatch-specific guidance
  const dispatchEn = buildOfflineReply('en', 'How do I dispatch an ambulance?', sampleIncidents, null);
  assert(dispatchEn.includes('Coordination Hub'), 'English dispatch reply should mention Coordination Hub');
  assert(dispatchEn.includes('20 responders'), 'English dispatch reply should include total deployed responders');
  assert(!dispatchEn.startsWith('Hello! I am the Crisis Mapping AI Assistant.'), 'Should not return generic greeting');

  const dispatchNd = buildOfflineReply('nd', 'Ngithumela njani i-ambulensi?', sampleIncidents, null);
  assert(dispatchNd.includes('Coordination Hub'), 'IsiNdebele dispatch reply should mention Coordination Hub');
  assert(dispatchNd.includes('20'), 'IsiNdebele dispatch reply should include total deployed responders');

  const dispatchSn = buildOfflineReply('sn', 'Ndinotumira sei amburenzi?', sampleIncidents, null);
  assert(dispatchSn.includes('Coordination Hub'), 'ChiShona dispatch reply should mention Coordination Hub');

  // 2. Active alerts question returns live incident summary
  const alertsEn = buildOfflineReply('en', 'What are the active alerts right now?', sampleIncidents, null);
  assert(alertsEn.includes('2 active incidents'), 'Alerts reply should include active incident count');
  assert(alertsEn.includes('Flash Flood in Mzilikazi'), 'Alerts reply should list top active incident');

  // 3. Location query lists active incident locations
  const locationEn = buildOfflineReply('en', 'Where are the incidents located?', sampleIncidents, null);
  assert(locationEn.includes('Mzilikazi, Bulawayo'), 'Location reply should list affected locations');
  assert(locationEn.includes('Live Map'), 'Location reply should direct user to Live Map');

  // 4. Help query lists actionable steps
  const helpEn = buildOfflineReply('en', 'How do I report an emergency?', sampleIncidents, null);
  assert(helpEn.includes('1-click EOC report'), 'Help reply should explain 1-click reporting');

  // 5. General / unrelated question acknowledges offline mode
  const generalEn = buildOfflineReply('en', 'Tell me a joke about bananas', sampleIncidents, null);
  assert(generalEn.toLowerCase().includes('offline'), 'General fallback should acknowledge offline mode');

  const generalNd = buildOfflineReply('nd', 'Kunjani lamuhla?', sampleIncidents, null);
  assert(generalNd.toLowerCase().includes('offline'), 'IsiNdebele fallback should acknowledge offline mode');

  const generalSn = buildOfflineReply('sn', 'Makadii zvenyu?', sampleIncidents, null);
  assert(generalSn.toLowerCase().includes('offline'), 'ChiShona fallback should acknowledge offline mode');

  // 6. Draft report cites exact localized submitDraftBtn labels
  const draftEn = buildOfflineReply('en', 'SOS flood in Mzilikazi', sampleIncidents, sampleDraft);
  assert(
    draftEn.includes('Submit Emergency Report to EOC'),
    `English draft reply should cite exact submit button label, got: ${draftEn}`
  );

  const draftNd = buildOfflineReply('nd', 'Impophoma eMzilikazi', sampleIncidents, sampleDraft);
  assert(
    draftNd.includes('Thumela Umbiko Ku-EOC Manje'),
    `IsiNdebele draft reply should cite exact submit button label, got: ${draftNd}`
  );

  const draftSn = buildOfflineReply('sn', 'Mvura zhinji kuMzilikazi', sampleIncidents, sampleDraft);
  assert(
    draftSn.includes('Tumira Chiziviso Ku-EOC Ikozvino'),
    `ChiShona draft reply should cite exact submit button label, got: ${draftSn}`
  );

  // 7. looksLikeIncidentReport distinguishes questions vs incident reports
  assert.strictEqual(looksLikeIncidentReport('How do I dispatch an ambulance?'), false);
  assert.strictEqual(looksLikeIncidentReport('SOS flood in Mzilikazi 30 people trapped'), true);

  console.log('All backend AI assistant unit tests passed!');
}

runTests();
