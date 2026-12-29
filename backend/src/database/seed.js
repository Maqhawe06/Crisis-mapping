const pool = require('./db');

const demoIncidents = [
  {
    title: 'Flash Flooding Along Khami River Crossing',
    description:
      'Heavy overnight rainfall caused the Khami River low-level bridge to overflow, submerging two access roads and stranding commuters.',
    category: 'flood',
    severity: 'critical',
    status: 'responding',
    latitude: -20.1492,
    longitude: 28.4981,
    location_name: 'Khami / Pumula South, Bulawayo',
    reported_by: 'Thabo Ncube',
    reporter_type: 'emergency',
    reporter_organization: 'Bulawayo Civil Protection Unit',
    reporter_contact: '+263 77 241 8810',
    reporter_email: 't.ncube@cpu-byo.zw',
    responders_count: 14,
    affected_people: 320,
    estimated_damage: '$85,000',
    days_ago: 0,
    responses: [
      {
        responder_name: 'Fire & Rescue Swift Water Team A',
        response_type: 'Search & Rescue',
        resources_deployed: '2 inflatable boats, 1 rescue truck',
        notes: 'Evacuating stranded residents along west bank.',
      },
    ],
  },
  {
    title: 'Major Water Main Burst in Cowdray Park',
    description:
      'A 450mm trunk water main ruptured near the primary school, leaving over 1,200 households without water and flooding adjacent yards.',
    category: 'infrastructure',
    severity: 'high',
    status: 'responding',
    latitude: -20.0885,
    longitude: 28.5162,
    location_name: 'Cowdray Park, Bulawayo',
    reported_by: 'Sipho Dlamini',
    reporter_type: 'government',
    reporter_organization: 'BCC Water Engineering',
    reporter_contact: '+263 71 390 1142',
    reporter_email: 'waterops@bulawayocity.zw',
    responders_count: 9,
    affected_people: 1250,
    estimated_damage: '$42,000',
    days_ago: 1,
    responses: [
      {
        responder_name: 'BCC Pipe Repair Crew #3',
        response_type: 'Infrastructure Repair',
        resources_deployed: 'Excavator, 2 water bowsers',
        notes: 'Valve isolated; excavation underway.',
      },
    ],
  },
  {
    title: 'Grassland Wildfire Approaching Matobo Perimeter',
    description:
      'Fast-moving dry-grass fire driven by southeasterly winds threatening grazing land and three homesteads on the northern edge.',
    category: 'fire',
    severity: 'critical',
    status: 'verified',
    latitude: -20.431,
    longitude: 28.512,
    location_name: 'Matobo Hills North',
    reported_by: 'Nomsa Moyo',
    reporter_type: 'organization',
    reporter_organization: 'Matobo Conservation Rangers',
    reporter_contact: '+263 78 512 9033',
    reporter_email: 'rangers@matobo.org.zw',
    responders_count: 18,
    affected_people: 95,
    estimated_damage: '$110,000',
    days_ago: 1,
    responses: [
      {
        responder_name: 'Forestry & Fire Brigade Unit 2',
        response_type: 'Firefighting',
        resources_deployed: '2 fire tenders, 12 beaters, water tanker',
        notes: 'Cutting eastern firebreak.',
      },
    ],
  },
  {
    title: 'Clinic Emergency Power & Cold-Chain Outage',
    description:
      'Transformer failure disrupted vaccine cold-storage refrigeration at the district clinic. Backup generator fuel is critically low.',
    category: 'disease',
    severity: 'critical',
    status: 'responding',
    latitude: -20.1355,
    longitude: 28.5678,
    location_name: 'Mpilo / Mzilikazi, Bulawayo',
    reported_by: 'Dr. Rumbidzai Chikwanda',
    reporter_type: 'emergency',
    reporter_organization: 'Mpilo Central Health Desk',
    reporter_contact: '+263 77 801 4421',
    reporter_email: 'r.chikwanda@health.zw',
    responders_count: 6,
    affected_people: 480,
    estimated_damage: '$28,000',
    days_ago: 2,
    responses: [
      {
        responder_name: 'ZETDC Rapid Fault Unit',
        response_type: 'Power Restoration',
        resources_deployed: 'Mobile 60kVA generator, diesel drums',
        notes: 'Temporary power connected to cold room.',
      },
    ],
  },
  {
    title: 'Stormwater Culvert Collapse on Luveve Road',
    description:
      'Heavy runoff undermined a concrete culvert, creating a 3-meter sinkhole across the southbound lane near Luveve 5.',
    category: 'infrastructure',
    severity: 'high',
    status: 'verified',
    latitude: -20.1114,
    longitude: 28.5256,
    location_name: 'Luveve, Bulawayo',
    reported_by: 'Mandla Sibanda',
    reporter_type: 'individual',
    reporter_organization: '',
    reporter_contact: '+263 77 443 2190',
    reporter_email: 'msibanda@gmail.com',
    responders_count: 4,
    affected_people: 600,
    estimated_damage: '$35,000',
    days_ago: 3,
    responses: [],
  },
  {
    title: 'Temporary Shelter Needed After Roof Blow-Offs',
    description:
      'Severe wind gusts ripped iron roofing off 18 homes in Nkulumane 12; families are sheltering at the community hall.',
    category: 'displacement',
    severity: 'high',
    status: 'responding',
    latitude: -20.1865,
    longitude: 28.529,
    location_name: 'Nkulumane 12, Bulawayo',
    reported_by: 'Precious Ndlovu',
    reporter_type: 'organization',
    reporter_organization: 'Zimbabwe Red Cross Society',
    reporter_contact: '+263 77 922 6511',
    reporter_email: 'relief@redcross.zw',
    responders_count: 10,
    affected_people: 84,
    estimated_damage: '$52,000',
    days_ago: 4,
    responses: [
      {
        responder_name: 'Red Cross Shelter Team',
        response_type: 'Humanitarian Aid',
        resources_deployed: '20 tarpaulins, 90 blankets, hygiene kits',
        notes: 'Distribution ongoing at Nkulumane Hall.',
      },
    ],
  },
  {
    title: 'Localized Cholera Alert & Borehole Contamination',
    description:
      'Six suspected acute watery diarrhea cases linked to a shallow well near the informal market. Water testing and chlorination initiated.',
    category: 'disease',
    severity: 'high',
    status: 'responding',
    latitude: -20.162,
    longitude: 28.554,
    location_name: 'Makokoba, Bulawayo',
    reported_by: 'Nurse Tariro Moyo',
    reporter_type: 'emergency',
    reporter_organization: 'City Health Surveillance',
    reporter_contact: '+263 71 667 3022',
    reporter_email: 'surveillance@byohealth.zw',
    responders_count: 8,
    affected_people: 210,
    estimated_damage: '$15,000',
    days_ago: 5,
    responses: [],
  },
  {
    title: 'Minor Earth Tremor Reported Near Hillside',
    description:
      'Residents reported a brief 3-second tremor rattling windows; structural engineers inspecting older masonry buildings.',
    category: 'earthquake',
    severity: 'low',
    status: 'resolved',
    latitude: -20.194,
    longitude: 28.6095,
    location_name: 'Hillside, Bulawayo',
    reported_by: 'Kevin Banda',
    reporter_type: 'media',
    reporter_organization: 'Chronicle Desk',
    reporter_contact: '+263 77 310 9981',
    reporter_email: 'newsdesk@chronicle.zw',
    responders_count: 3,
    affected_people: 0,
    estimated_damage: '$2,500',
    days_ago: 7,
    responses: [],
  },
  {
    title: 'Industrial Warehouse Electrical Fire',
    description:
      'Short circuit ignited packaging pallets inside a Belmont storage unit. Contained before spreading to neighboring workshops.',
    category: 'fire',
    severity: 'medium',
    status: 'resolved',
    latitude: -20.1725,
    longitude: 28.5742,
    location_name: 'Belmont Industrial, Bulawayo',
    reported_by: 'Farai Gondo',
    reporter_type: 'emergency',
    reporter_organization: 'Bulawayo Fire Brigade',
    reporter_contact: '+263 77 501 7740',
    reporter_email: 'fireops@bulawayocity.zw',
    responders_count: 12,
    affected_people: 25,
    estimated_damage: '$64,000',
    days_ago: 8,
    responses: [],
  },
  {
    title: 'Umguza Bridge Approach Erosion',
    description:
      'Sustained river flow eroded embankment fill along the northern approach to Umguza bridge; single-lane traffic control in place.',
    category: 'flood',
    severity: 'medium',
    status: 'verified',
    latitude: -20.068,
    longitude: 28.591,
    location_name: 'Umguza Crossing, Victoria Falls Rd',
    reported_by: 'Bhekinkosi Mpofu',
    reporter_type: 'government',
    reporter_organization: 'Ministry of Transport',
    reporter_contact: '+263 71 215 8834',
    reporter_email: 'roads@transport.zw',
    responders_count: 5,
    affected_people: 400,
    estimated_damage: '$48,000',
    days_ago: 10,
    responses: [],
  },
  {
    title: 'Market Stall Dispute & Crowd Congestion',
    description:
      'Localized tension around relocated vendor bays temporarily blocked commuter omnibus exits; municipal police restored calm.',
    category: 'conflict',
    severity: 'low',
    status: 'resolved',
    latitude: -20.1538,
    longitude: 28.5835,
    location_name: 'Egodini / CBD, Bulawayo',
    reported_by: 'Inspector L. Khumalo',
    reporter_type: 'government',
    reporter_organization: 'ZRP Central',
    reporter_contact: '+263 77 119 4500',
    reporter_email: 'ops@zrp-byo.zw',
    responders_count: 6,
    affected_people: 150,
    estimated_damage: '$1,200',
    days_ago: 11,
    responses: [],
  },
  {
    title: 'Substation Feeder Trip in Suburbs & Kumalo',
    description:
      'Lightning strike tripped the 33kV feeder serving Suburbs and Kumalo. Crews replaced the blown surge arrestor and restored power.',
    category: 'infrastructure',
    severity: 'medium',
    status: 'resolved',
    latitude: -20.145,
    longitude: 28.604,
    location_name: 'Suburbs / Kumalo, Bulawayo',
    reported_by: 'ZETDC Control Room',
    reporter_type: 'government',
    reporter_organization: 'ZETDC Western Region',
    reporter_contact: '+263 71 800 3300',
    reporter_email: 'faults@zetdc.zw',
    responders_count: 5,
    affected_people: 780,
    estimated_damage: '$19,000',
    days_ago: 13,
    responses: [],
  },
];

async function seed() {
  // Wait briefly for table initialization in db-sqlite.js
  await new Promise((r) => setTimeout(r, 400));

  const existing = await pool.query('SELECT COUNT(*) as count FROM incidents');
  const count = existing.rows[0]?.count || 0;

  if (count > 0) {
    console.log(`ℹ️ Database already has ${count} incidents. Skipping seed.`);
    process.exit(0);
  }

  console.log(`🌱 Seeding ${demoIncidents.length} crisis incidents...`);

  for (const item of demoIncidents) {
    const createdDate = new Date(Date.now() - item.days_ago * 24 * 60 * 60 * 1000)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19);

    const inserted = await pool.query(
      `INSERT INTO incidents
       (title, description, category, severity, status, latitude, longitude, location_name, reported_by, reporter_type, reporter_organization, reporter_contact, reporter_email, responders_count, affected_people, estimated_damage, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
       RETURNING id`,
      [
        item.title,
        item.description,
        item.category,
        item.severity,
        item.status,
        item.latitude,
        item.longitude,
        item.location_name,
        item.reported_by,
        item.reporter_type,
        item.reporter_organization,
        item.reporter_contact,
        item.reporter_email,
        item.responders_count,
        item.affected_people,
        item.estimated_damage,
        createdDate,
        createdDate,
      ]
    );

    const incidentId = inserted.rows[0].id;

    await pool.query(
      `INSERT INTO activity_log (incident_id, action, details, created_at) VALUES ($1, $2, $3, $4)`,
      [incidentId, 'CREATED', `Incident reported by ${item.reported_by}`, createdDate]
    );

    for (const resp of item.responses) {
      await pool.query(
        `INSERT INTO responses (incident_id, responder_name, response_type, status, resources_deployed, notes, created_at, updated_at)
         VALUES ($1, $2, $3, 'active', $4, $5, $6, $7)`,
        [
          incidentId,
          resp.responder_name,
          resp.response_type,
          resp.resources_deployed,
          resp.notes,
          createdDate,
          createdDate,
        ]
      );
      await pool.query(
        `INSERT INTO activity_log (incident_id, action, details, created_at) VALUES ($1, $2, $3, $4)`,
        [
          incidentId,
          'DISPATCHED',
          `${resp.responder_name} (${resp.response_type}) deployed with ${resp.resources_deployed}`,
          createdDate,
        ]
      );
    }
  }

  console.log('✅ Seed complete!');
  process.exit(0);
}

seed().catch((err) => {
  console.error('❌ Seed failed:', err);
  process.exit(1);
});
