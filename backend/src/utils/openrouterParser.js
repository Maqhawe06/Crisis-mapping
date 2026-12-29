// OpenRouter AI + Offline Multilingual (English / IsiNdebele / ChiShona) Crisis Message Parser
// Uses OpenRouter POST https://openrouter.ai/api/v1/responses when OPENROUTER_API_KEY is configured,
// and falls back seamlessly to the local multilingual parser when offline or unconfigured.

const ALLOWED_CATEGORIES = new Set([
  'flood',
  'earthquake',
  'fire',
  'conflict',
  'displacement',
  'disease',
  'infrastructure',
  'other',
]);
const ALLOWED_SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);

// Local gazetteer for Bulawayo, Matabeleland & Zimbabwe
const KNOWN_LOCATIONS = [
  { key: 'khami', name: 'Khami / Pumula South, Bulawayo', lat: -20.1492, lng: 28.4981 },
  { key: 'pumula', name: 'Pumula, Bulawayo', lat: -20.155, lng: 28.49 },
  { key: 'cowdray', name: 'Cowdray Park, Bulawayo', lat: -20.0885, lng: 28.5162 },
  { key: 'luveve', name: 'Luveve, Bulawayo', lat: -20.1114, lng: 28.5256 },
  { key: 'nkulumane', name: 'Nkulumane, Bulawayo', lat: -20.1865, lng: 28.529 },
  { key: 'nketa', name: 'Nketa, Bulawayo', lat: -20.201, lng: 28.541 },
  { key: 'makokoba', name: 'Makokoba, Bulawayo', lat: -20.162, lng: 28.554 },
  { key: 'mpilo', name: 'Mpilo / Mzilikazi, Bulawayo', lat: -20.1355, lng: 28.5678 },
  { key: 'mzilikazi', name: 'Mzilikazi, Bulawayo', lat: -20.142, lng: 28.562 },
  { key: 'matobo', name: 'Matobo Hills, Matabeleland South', lat: -20.431, lng: 28.512 },
  { key: 'umguza', name: 'Umguza Crossing, Victoria Falls Rd', lat: -20.068, lng: 28.591 },
  { key: 'hillside', name: 'Hillside, Bulawayo', lat: -20.194, lng: 28.6095 },
  { key: 'belmont', name: 'Belmont Industrial, Bulawayo', lat: -20.1725, lng: 28.5742 },
  { key: 'egodini', name: 'Egodini / CBD, Bulawayo', lat: -20.1538, lng: 28.5835 },
  { key: 'cbd', name: 'Bulawayo CBD', lat: -20.15, lng: 28.5833 },
  { key: 'kumalo', name: 'Suburbs / Kumalo, Bulawayo', lat: -20.145, lng: 28.604 },
  { key: 'entumbane', name: 'Entumbane, Bulawayo', lat: -20.128, lng: 28.545 },
  { key: 'emakhandeni', name: 'Emakhandeni, Bulawayo', lat: -20.118, lng: 28.514 },
  { key: 'tsholotsho', name: 'Tsholotsho District', lat: -19.77, lng: 27.75 },
  { key: 'gwanda', name: 'Gwanda, Matabeleland South', lat: -20.9333, lng: 29.0 },
  { key: 'lupane', name: 'Lupane, Matabeleland North', lat: -18.9315, lng: 27.807 },
  { key: 'beitbridge', name: 'Beitbridge, Matabeleland South', lat: -22.2167, lng: 30.0 },
  { key: 'hwange', name: 'Hwange, Matabeleland North', lat: -18.3647, lng: 26.5 },
  { key: 'chimanimani', name: 'Chimanimani, Manicaland', lat: -19.8, lng: 32.8667 },
  { key: 'harare', name: 'Harare Metro', lat: -17.8252, lng: 31.0335 },
];

function detectLanguageLocal(lower) {
  if (
    /\b(phuthuma|impophoma|zamanzi|ibholoho|abantwana|imuli|sidinga|izikepe|masinyane|umlilo|amanzi|ogogo)\b/.test(
      lower
    )
  ) {
    return 'IsiNdebele';
  }
  if (
    /\b(chimbi|mvura|yakawanda|yaputsa|pombi|vanhu|madzimai|nevana|avana|njodzi|yekolera|moto|zambuko)\b/.test(
      lower
    )
  ) {
    return 'ChiShona';
  }
  return 'English';
}

function matchGazetteer(text) {
  const lower = text.toLowerCase();
  const coordMatch = text.match(/(-?\d{1,2}\.\d{3,})\s*[,\s]\s*(-?\d{1,3}\.\d{3,})/);
  let latitude = -20.15;
  let longitude = 28.5833;
  let location_name = 'Bulawayo (Unpinned - Verify on Map)';
  let locationMatched = false;

  if (coordMatch) {
    latitude = parseFloat(coordMatch[1]);
    longitude = parseFloat(coordMatch[2]);
    location_name = `GPS (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`;
    locationMatched = true;
  }

  for (const loc of KNOWN_LOCATIONS) {
    if (lower.includes(loc.key)) {
      if (!coordMatch) {
        latitude = loc.lat;
        longitude = loc.lng;
      }
      location_name = loc.name;
      locationMatched = true;
      break;
    }
  }

  return { latitude, longitude, location_name, locationMatched };
}

function parseWithLocalMultilingualFallback(text, fallbackReason = null) {
  const lower = text.toLowerCase();
  const detected_language = detectLanguageLocal(lower);

  // 1. Category detection (English + IsiNdebele + ChiShona)
  let category = 'other';
  if (
    /(flood|water rising|submerged|river|bridge washed|overflow|cyclone|impophoma|ibholoho|zambuko|mafashamu)/.test(
      lower
    )
  ) {
    category = 'flood';
  } else if (
    /(fire|wildfire|veld|burning|flames|smoke|blaze|umlilo|moto|kutsva|iyatsha)/.test(lower)
  ) {
    category = 'fire';
  } else if (
    /(cholera|diarrhea|outbreak|clinic|vaccine|malaria|disease|epidemic|medical|kolera|ikholera|chirwere|umkhuhlane)/.test(
      lower
    )
  ) {
    category = 'disease';
  } else if (
    /(pipe|water main|power|transformer|blackout|culvert|road|sinkhole|substation|outage|pombi|impompi|magetsi|amagezi)/.test(
      lower
    )
  ) {
    category = 'infrastructure';
  } else if (
    /(displaced|shelter|homeless|roof|evacuat|tents|blankets|tarpaulin|izingubo|magumbeze|imba|izindlu)/.test(
      lower
    )
  ) {
    category = 'displacement';
  } else if (/(tremor|earthquake|quake|seismic|kudengenyeka|ukuzamazama)/.test(lower)) {
    category = 'earthquake';
  } else if (
    /(clash|riot|conflict|violence|armed|dispute|crowd|odlakela|mhirizhonga)/.test(lower)
  ) {
    category = 'conflict';
  }

  // 2. Severity detection (English + IsiNdebele + ChiShona)
  let severity = 'medium';
  if (
    /(urgent|critical|sos|emergency|life.?threatening|trapped|stranded|collapsed|fatal|immediately|phuthuma|masinyane|zivalelwe|bavalelwe|chimbi|njodzi)/.test(
      lower
    )
  ) {
    severity = 'critical';
  } else if (
    /(major|heavy|serious|high|hundreds|burst|outbreak|evacuat|need|yaputsa|sidinga|yakawanda)/.test(
      lower
    )
  ) {
    severity = 'high';
  } else if (/(minor|small|contained|resolved|low)/.test(lower)) {
    severity = 'low';
  }

  // 3. Coordinates / Gazetteer
  const { latitude, longitude, location_name, locationMatched } = matchGazetteer(text);

  // 4. Affected people & SADD extraction (handles both "65 families" and Ndebele/Shona "imuli ezingu-50" / "vanhu vanosvika 400")
  let affected_people = 0;
  const engPeople = lower.match(
    /(\d[\d,]*)\s*(people|persons|residents|families|households|stranded|affected|villagers|commuters)/
  );
  const localFamilies = lower.match(/(?:imuli|mhuri)[^\d]{0,18}(\d[\d,]*)/);
  const localPeople = lower.match(/(?:abantu|vanhu)[^\d]{0,18}(\d[\d,]*)/);

  if (engPeople) {
    const n = parseInt(engPeople[1].replace(/,/g, ''), 10);
    affected_people = /(families|households)/.test(engPeople[2]) ? n * 4 : n;
  } else if (localFamilies) {
    affected_people = parseInt(localFamilies[1].replace(/,/g, ''), 10) * 4;
  } else if (localPeople) {
    affected_people = parseInt(localPeople[1].replace(/,/g, ''), 10);
  }

  const numBeforeOrAfter = (beforeRe, afterRe) => {
    const m1 = lower.match(beforeRe);
    if (m1) return parseInt(m1[1], 10);
    const m2 = lower.match(afterRe);
    if (m2) return parseInt(m2[1], 10);
    return 0;
  };

  const affected_children = numBeforeOrAfter(
    /(\d+)\s*(children|kids|infants|pupils|students)/,
    /(?:abantwana|nevana|vana)[^\d]{0,16}(\d+)/
  );
  const affected_women = numBeforeOrAfter(
    /(\d+)\s*(women|mothers|pregnant)/,
    /(?:omama|abesifazana|madzimai|vakadzi)[^\d]{0,16}(\d+)/
  );
  const affected_elderly = numBeforeOrAfter(
    /(\d+)\s*(elderly|seniors|aged)/,
    /(?:ogogo|labogogo|abadala|vakweguru|chembere)[^\d]{0,16}(\d+)/
  );
  const affected_disabilities = numBeforeOrAfter(
    /(\d+)\s*(disabled|disabilities|wheelchair|pwd)/,
    /(?:agogekileyo|vakaremara)[^\d]{0,16}(\d+)/
  );

  if (affected_people === 0) {
    affected_people = affected_children + affected_women + affected_elderly + affected_disabilities;
  }

  // 5. Title & translated summary for non-English reports
  let translated_summary = null;
  let title = '';
  if (detected_language !== 'English') {
    title = `${category.charAt(0).toUpperCase() + category.slice(1)} Alert — ${location_name}`;
    translated_summary = `[Auto-translated from ${detected_language}] ${severity.toUpperCase()} ${category} incident at ${location_name}. Estimated affected: ${affected_people} (Women: ${affected_women}, Children: ${affected_children}, Elderly: ${affected_elderly}, PWD: ${affected_disabilities}).`;
  } else {
    const firstSentence = text.split(/[.!\n]/)[0].trim();
    title =
      firstSentence.length > 72
        ? `${firstSentence.slice(0, 69)}...`
        : firstSentence || `${category.toUpperCase()} Alert at ${location_name}`;
  }

  const description = translated_summary
    ? `${translated_summary}\n\nOriginal Field Message (${detected_language}):\n${text}`
    : text;

  return {
    title,
    description,
    translated_summary,
    detected_language,
    category,
    severity,
    latitude,
    longitude,
    location_name,
    location_matched: locationMatched,
    affected_people,
    affected_women,
    affected_children,
    affected_elderly,
    affected_disabilities,
    source_channel: 'whatsapp',
    parser_engine: 'local_multilingual_fallback',
    parser_model: null,
    fallback_reason: fallbackReason,
  };
}

async function callOpenRouterResponses(text) {
  const apiKey = (process.env.OPENROUTER_API_KEY || '').trim();
  if (!apiKey) {
    return null;
  }

  const baseUrl = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(
    /\/+$/,
    ''
  );
  const model = (process.env.OPENROUTER_MODEL || 'openrouter/free').trim();
  const visibility = (process.env.OPENROUTER_APP_VISIBILITY || 'hidden').trim();

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    'X-OpenRouter-Title': process.env.OPENROUTER_APP_TITLE || 'Crisis Mapping EOC',
    'X-OpenRouter-App-Visibility': visibility,
  };
  if (process.env.OPENROUTER_SITE_URL) {
    headers['HTTP-Referer'] = process.env.OPENROUTER_SITE_URL;
  }

  const prompt = `You are an Emergency Operations Centre (EOC) humanitarian triage parser in Zimbabwe / Southern Africa.
Extract structured crisis incident data from the following unstructured WhatsApp/SMS field message (which may be in English, IsiNdebele, ChiShona, or mixed local slang).

Return ONLY a valid JSON object (no markdown code fences, no extra prose) with these exact keys:
{
  "title": "concise English incident title under 75 chars",
  "detected_language": "English | IsiNdebele | ChiShona | Mixed",
  "translated_summary": "1-2 sentence English operational summary including urgent needs (or empty string if original message is already clear English)",
  "category": "one of: flood, earthquake, fire, conflict, displacement, disease, infrastructure, other",
  "severity": "one of: low, medium, high, critical",
  "location_name": "extracted suburb/district/landmark name in Zimbabwe, or 'Bulawayo (Unpinned)' if unknown",
  "latitude": number_or_null,
  "longitude": number_or_null,
  "affected_people": integer_total_estimated_people (if families/households mentioned without headcount, multiply families by 4),
  "affected_women": integer_or_0,
  "affected_children": integer_or_0,
  "affected_elderly": integer_or_0,
  "affected_disabilities": integer_or_0
}

Field message:
"""
${text}
"""`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(`${baseUrl}/responses`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        input: prompt,
        temperature: 0.1,
      }),
      signal: controller.signal,
    });

    const data = await response.json();

    if (!response.ok || data.status !== 'completed') {
      const errMsg =
        data?.error?.message || `OpenRouter HTTP ${response.status} (${data?.status || 'failed'})`;
      throw new Error(errMsg);
    }

    // Extract text from OpenRouter /api/v1/responses output items
    let outputText = '';
    if (Array.isArray(data.output)) {
      for (const item of data.output) {
        if (item.type === 'message' && Array.isArray(item.content)) {
          for (const part of item.content) {
            if (part.type === 'output_text' && part.text) {
              outputText += part.text;
            }
          }
        }
      }
    } else if (typeof data.output_text === 'string') {
      outputText = data.output_text;
    }

    if (!outputText.trim()) {
      throw new Error(`Empty reply from OpenRouter (id: ${data.id || 'unknown'})`);
    }

    // Strip optional markdown fences if model included them
    const cleaned = outputText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '');
    const parsed = JSON.parse(cleaned);

    const gazetteer = matchGazetteer(`${text} ${parsed.location_name || ''}`);
    const hasAiCoords =
      typeof parsed.latitude === 'number' &&
      typeof parsed.longitude === 'number' &&
      parsed.latitude >= -90 &&
      parsed.latitude <= 90 &&
      parsed.longitude >= -180 &&
      parsed.longitude <= 180 &&
      !(parsed.latitude === 0 && parsed.longitude === 0);

    const latitude = gazetteer.locationMatched
      ? gazetteer.latitude
      : hasAiCoords
        ? parsed.latitude
        : gazetteer.latitude;
    const longitude = gazetteer.locationMatched
      ? gazetteer.longitude
      : hasAiCoords
        ? parsed.longitude
        : gazetteer.longitude;
    const location_name = gazetteer.locationMatched
      ? gazetteer.location_name
      : parsed.location_name || gazetteer.location_name;

    const category = ALLOWED_CATEGORIES.has(parsed.category) ? parsed.category : 'other';
    const severity = ALLOWED_SEVERITIES.has(parsed.severity) ? parsed.severity : 'medium';
    const detected_language = parsed.detected_language || 'English';
    const translated_summary = parsed.translated_summary
      ? String(parsed.translated_summary).trim()
      : null;

    const toNonNegInt = (v) => Math.max(0, parseInt(v, 10) || 0);
    const affected_women = toNonNegInt(parsed.affected_women);
    const affected_children = toNonNegInt(parsed.affected_children);
    const affected_elderly = toNonNegInt(parsed.affected_elderly);
    const affected_disabilities = toNonNegInt(parsed.affected_disabilities);
    let affected_people = toNonNegInt(parsed.affected_people);
    const saddSum = affected_women + affected_children + affected_elderly + affected_disabilities;
    if (affected_people < saddSum) {
      affected_people = saddSum;
    }

    const description =
      translated_summary && detected_language !== 'English'
        ? `[English Triage Summary]: ${translated_summary}\n\n[Original Field Message — ${detected_language}]:\n${text}`
        : text;

    return {
      title: String(parsed.title || `${category.toUpperCase()} Alert — ${location_name}`).slice(
        0,
        120
      ),
      description,
      translated_summary,
      detected_language,
      category,
      severity,
      latitude,
      longitude,
      location_name,
      location_matched: gazetteer.locationMatched || hasAiCoords,
      affected_people,
      affected_women,
      affected_children,
      affected_elderly,
      affected_disabilities,
      source_channel: 'whatsapp',
      parser_engine: 'openrouter_ai',
      parser_model: data.model || model,
      fallback_reason: null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function parseFieldMessage(message) {
  const text = String(message || '').trim();
  if (!text) {
    throw new Error('Message text is required');
  }

  if (!process.env.OPENROUTER_API_KEY) {
    return parseWithLocalMultilingualFallback(
      text,
      'OPENROUTER_API_KEY not configured — using offline multilingual parser'
    );
  }

  try {
    const aiResult = await callOpenRouterResponses(text);
    if (aiResult) return aiResult;
    return parseWithLocalMultilingualFallback(
      text,
      'OpenRouter unavailable — using offline multilingual parser'
    );
  } catch (err) {
    console.warn('OpenRouter parse fallback triggered:', err.message);
    return parseWithLocalMultilingualFallback(text, `OpenRouter fallback (${err.message})`);
  }
}

module.exports = {
  parseFieldMessage,
  parseWithLocalMultilingualFallback,
};
