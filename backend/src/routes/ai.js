const express = require('express');
const router = express.Router();
const pool = require('../database/db');
const { parseFieldMessage } = require('../utils/openrouterParser');

const LANG_NAMES = {
  en: 'English',
  nd: 'IsiNdebele',
  sn: 'ChiShona',
};

function looksLikeIncidentReport(text) {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  if (
    trimmed.endsWith('?') ||
    /^(what|where|which|how|are there|yiziphi|kuphi|kukhona|ndedzipi|kupi|pane)\b/.test(lower)
  ) {
    return false;
  }
  return /\b(flood|fire|cholera|bridge|stranded|trapped|collapsed|burst|outage|urgent|sos|emergency|impophoma|umlilo|ibholoho|phuthuma|bavalelwe|zivalelwe|sidinga|mvura|moto|pombi|chimbi|njodzi|yaputsa|kolera)\b/.test(
    lower
  );
}

const SUBMIT_BUTTON_LABELS = {
  en: 'Submit Emergency Report to EOC',
  nd: 'Thumela Umbiko Ku-EOC Manje',
  sn: 'Tumira Chiziviso Ku-EOC Ikozvino',
};

function buildOfflineReply(lang, message, activeIncidents, draftReport) {
  const langCode = ['en', 'nd', 'sn'].includes(lang) ? lang : 'en';
  const submitLabel = SUBMIT_BUTTON_LABELS[langCode];
  const criticalCount = activeIncidents.filter((i) => i.severity === 'critical').length;
  const totalResponders = activeIncidents.reduce((sum, i) => sum + (Number(i.responders_count) || 0), 0);
  const topThree = activeIncidents
    .slice(0, 3)
    .map((i) => `• ${i.title} (${i.location_name}) [${i.severity.toUpperCase()}]`)
    .join('\n');

  if (draftReport) {
    if (langCode === 'nd') {
      return `Ngizwile umbiko wakho ophuthumayo (${draftReport.category.toUpperCase()} — ${draftReport.location_name}, abantu abathintekileyo: ${draftReport.affected_people}). Cindezela ibhathini elithi "${submitLabel}" ngaphansi ukuze ufike ku-EOC masinyane.`;
    }
    if (langCode === 'sn') {
      return `Ndanzwa chiziviso chenyu chekukurumidza (${draftReport.category.toUpperCase()} — ${draftReport.location_name}, vanhu vakanganisika: ${draftReport.affected_people}). Dzvanyai bhatani rekuti "${submitLabel}" pazasi kuti chionekwe ne-EOC nekukasika.`;
    }
    return `I extracted an emergency report from your message (${draftReport.category.toUpperCase()} at ${draftReport.location_name}, ~${draftReport.affected_people} affected). Click "${submitLabel}" below to log it directly to the EOC.`;
  }

  const lower = String(message || '').trim().toLowerCase();

  const isDispatchQuery =
    /\b(dispatch|ambulance|responder|responders|rescue|paramedic|medic|deploy|thumela|abasizi|i-ambulensi|ambulensi|vabatsiri|amburenzi|chikwata|kutumira)\b/.test(
      lower
    );
  const isLocationQuery =
    /\b(where|location|locations|area|areas|map|place|places|kuphi|indawo|imephu|kupi|nzvimbo|mepu)\b/.test(
      lower
    );
  const isHelpQuery =
    /\b(help|how to|how do i|report|submit|guide|instructions|usizo|njani|bika|rubatsiro|sei|shuma)\b/.test(
      lower
    );
  const isAlertsQuery =
    /\b(active|alert|alerts|status|incident|incidents|emergency|emergencies|critical|happening|update|updates|summary|yiziphi|izehlakalo|izingozi|kukhona|ndedzipi|njodzi|pane)\b/.test(
      lower
    );

  if (isDispatchQuery) {
    if (langCode === 'nd') {
      return `Ukuthumela amaqembu okusiza kumbe i-ambulensi: vula isehlakalo ngasinye kumbe i-Coordination Hub ukuthumela abasizi (${totalResponders} asebesemsebenzini kulezehlakalo ezingu-${activeIncidents.length}), kumbe sebenzisa i-Contact ukuthola inombolo zokuphuthuma. Ungabika njalo isehlakalo esitsha lapha.`;
    }
    if (langCode === 'sn') {
      return `Kutumira zvikwata zvevabatsiri kana amburenzi: vhura njodzi yacho kana Coordination Hub kuti utumire vabatsiri (${totalResponders} vari kushanda panjodzi ${activeIncidents.length} dziri kuitika), kana shandisa Contact kuona nhamba dzekukurumidza. Unogonawo kutumira chiziviso chitsva pano.`;
    }
    return `To dispatch responders or an ambulance: open any incident or the Coordination Hub to deploy units (${totalResponders} responders currently deployed across ${activeIncidents.length} active incidents), or open Emergency Contacts for direct hotline numbers. You can also describe an SOS here for 1-click EOC submission.`;
  }

  if (isLocationQuery) {
    const locations = activeIncidents
      .slice(0, 5)
      .map((i) => `• ${i.location_name} — ${i.title} [${i.severity.toUpperCase()}]`)
      .join('\n');
    if (langCode === 'nd') {
      return `Indawo ezilezehlakalo ezisebenzayo okwakhathesi (${activeIncidents.length}):\n${locations || '• Akulazehlakalo ezibikiweyo.'}\n\nVula i-Live Map ukuze ubone zonke izindawo emephini.`;
    }
    if (langCode === 'sn') {
      return `Nzvimbo dzine njodzi dziri kuitika parizvino (${activeIncidents.length}):\n${locations || '• Hapana njodzi dzakanyorwa.'}\n\nVhura Mepu Yechokwadi kuti uone nzvimbo dzose pamepu.`;
    }
    return `Active incident locations right now (${activeIncidents.length}):\n${locations || '• No active incidents recorded.'}\n\nOpen the Live Map to inspect exact coordinates and coverage.`;
  }

  if (isHelpQuery) {
    if (langCode === 'nd') {
      return `Ngingakusiza ngezinto ezintathu lapha:\n1. Bika isehlakalo esiphuthumayo (bhala indawo, uhlobo lwengozi, labantu abathintekileyo) ngizakulungiselela umbiko wokucindezela kanye.\n2. Buza ngezehlakalo ezisebenzayo kumbe izindawo ezisengozini.\n3. Thola indlela yokuthumela abasizi nge-Coordination Hub kumbe i-Contact.`;
    }
    if (langCode === 'sn') {
      return `Ndinogona kukubatsira nezvinhu zvitatu pano:\n1. Shuma njodzi yekukurumidza (nyora nzvimbo, mhando yenjodzi, nevanhu vakanganisika) ndigadzirire chiziviso chekudzvanya kamwe.\n2. Bvunza nezvenjodzi dziri kuitika kana nzvimbo dzine dambudziko.\n3. Wana mazano ekutumira vabatsiri kuburikidza neCoordination Hub kana Contact.`;
    }
    return `Here is how I can help:\n1. Report an emergency — describe the incident, location, and people affected and I will prepare a 1-click EOC report.\n2. Check live alerts — ask about active incidents or affected locations.\n3. Coordinate response — ask how to dispatch responders or find emergency contacts.`;
  }

  if (isAlertsQuery) {
    if (langCode === 'nd') {
      return `Okwakhathesi kulezehlakalo ezisebenzayo ezingu-${activeIncidents.length} (ezibucayi kakhulu zingu-${criticalCount}):\n${topThree || '• Akulazehlakalo ezibikiweyo.'}\n\nUngangitshela ngesiNdebele uma kuleengozi endaweni yakini, ngizayifaka emephini masinyane.`;
    }
    if (langCode === 'sn') {
      return `Parizvino pane njodzi ${activeIncidents.length} dziri kuitika (${criticalCount} dzakanyanya kuoma):\n${topThree || '• Hapana njodzi dzakanyorwa.'}\n\nMunogona kunyora neChiShona kana paine njodzi mudunhu renyu kuti tiise pamepu nekukasika.`;
    }
    return `Right now there are ${activeIncidents.length} active incidents (${criticalCount} critical):\n${topThree || '• No active incidents recorded.'}\n\nDescribe any emergency in your area (in English, IsiNdebele, or ChiShona) and I will prepare a geotagged report for 1-click submission.`;
  }

  // General question fallback (offline mode aware)
  if (langCode === 'nd') {
    return `Okwakhathesi ngisebenza ngendlela engaxhunywanga ku-inthanethi ye-AI (offline mode), ngakho ngingakuphendula kuphela ngezehlakalo ezisebenzayo (${activeIncidents.length}), izindawo zengozi, ukuthumela abasizi, kumbe ngikulungiselele umbiko ophuthumayo we-EOC. Zama ukubuza ngezehlakalo ezisebenzayo kumbe ubike ingozi.`;
  }
  if (langCode === 'sn') {
    return `Parizvino ndiri kushanda mu-offline mode ye-AI, saka ndinogona kukubatsira nenjodzi dziri kuitika (${activeIncidents.length}), nzvimbo dzine njodzi, kutumira vabatsiri, kana kugadzira chiziviso che-EOC chekukurumidza. Edza kubvunza nezvenjodzi dziri kuitika kana kushuma njodzi.`;
  }
  return `I am currently running in offline assistant mode, so I can best help with live active alerts (${activeIncidents.length} active), affected locations, responder dispatch guidance, or drafting a 1-click SOS report for the EOC. Try asking about active incidents, dispatch steps, or describe an emergency.`;
}

// POST /api/ai/assistant — Multilingual AI Portal chat & instant triage
router.post('/assistant', async (req, res) => {
  try {
    const { message = '', language = 'en' } = req.body || {};
    const text = String(message).trim();
    if (!text) {
      return res.status(400).json({ error: 'Message is required' });
    }

    const langCode = ['en', 'nd', 'sn'].includes(language) ? language : 'en';
    const langName = LANG_NAMES[langCode];

    // Fetch live active incidents context
    const incRes = await pool.query(
      `SELECT id, title, category, severity, status, location_name, affected_people, responders_count
       FROM incidents
       WHERE status != 'resolved'
       ORDER BY CASE severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END, created_at DESC
       LIMIT 8`
    );
    const activeIncidents = incRes.rows || [];

    // Check if the user's message describes an incident so we can offer 1-click submission
    let draftReport = null;
    if (looksLikeIncidentReport(text)) {
      try {
        draftReport = await parseFieldMessage(text);
      } catch {
        draftReport = null;
      }
    }

    const apiKey = (process.env.OPENROUTER_API_KEY || '').trim();
    if (!apiKey) {
      return res.json({
        reply: buildOfflineReply(langCode, text, activeIncidents, draftReport),
        language: langCode,
        engine: 'local_multilingual_assistant',
        model: null,
        draft_report: draftReport,
      });
    }

    const baseUrl = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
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

    const liveContext = activeIncidents
      .map((i) => `- [${i.severity.toUpperCase()}] ${i.title} at ${i.location_name} (${i.category}, status: ${i.status}, affected: ${i.affected_people || 0}, responders: ${i.responders_count || 0})`)
      .join('\n');

    const prompt = `You are the Crisis Mapping Humanitarian AI Portal Assistant for Zimbabwe / Southern Africa.
The user's preferred language is: ${langName} (${langCode}).
You MUST reply warm, clear, concise (under 110 words), and ENTIRELY in ${langName}.

Live Active Incidents in Database:
${liveContext || 'None currently active.'}

${draftReport ? `Note: An emergency report draft has already been extracted from the user's message (${draftReport.category} at ${draftReport.location_name}, severity ${draftReport.severity}). Confirm to the user in ${langName} that their report is ready to submit with the button below.` : ''}

User message:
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
          temperature: 0.3,
        }),
        signal: controller.signal,
      });

      const data = await response.json();
      if (!response.ok || data.status !== 'completed') {
        throw new Error(data?.error?.message || `OpenRouter status ${response.status}`);
      }

      let replyText = '';
      if (Array.isArray(data.output)) {
        for (const item of data.output) {
          if (item.type === 'message' && Array.isArray(item.content)) {
            for (const part of item.content) {
              if (part.type === 'output_text' && part.text) {
                replyText += part.text;
              }
            }
          }
        }
      } else if (typeof data.output_text === 'string') {
        replyText = data.output_text;
      }

      if (!replyText.trim()) {
        throw new Error('Empty reply from OpenRouter');
      }

      return res.json({
        reply: replyText.trim(),
        language: langCode,
        engine: 'openrouter_ai',
        model: data.model || model,
        draft_report: draftReport,
      });
    } catch (aiErr) {
      console.warn('OpenRouter assistant fallback triggered:', aiErr.message);
      return res.json({
        reply: buildOfflineReply(langCode, text, activeIncidents, draftReport),
        language: langCode,
        engine: 'local_multilingual_assistant',
        model: null,
        draft_report: draftReport,
      });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.buildOfflineReply = buildOfflineReply;
router.looksLikeIncidentReport = looksLikeIncidentReport;

module.exports = router;
