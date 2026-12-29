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

function buildOfflineReply(lang, message, activeIncidents, draftReport) {
  const criticalCount = activeIncidents.filter((i) => i.severity === 'critical').length;
  const topThree = activeIncidents
    .slice(0, 3)
    .map((i) => `• ${i.title} (${i.location_name}) [${i.severity.toUpperCase()}]`)
    .join('\n');

  if (draftReport) {
    if (lang === 'nd') {
      return `Ngizwile umbiko wakho ophuthumayo (${draftReport.category.toUpperCase()} — ${draftReport.location_name}, abantu abathintekileyo: ${draftReport.affected_people}). Ungacindezela ibhathini elithi "Thumela Umbiko Manje" ngaphansi ukuze ufike ku-EOC masinyane, kumbe ungene kuhlelo lokusebenza.`;
    }
    if (lang === 'sn') {
      return `Ndanzwa chiziviso chenyu chekukurumidza (${draftReport.category.toUpperCase()} — ${draftReport.location_name}, vanhu vakanganisika: ${draftReport.affected_people}). Dzvanyai bhatani rekuti "Tumira Chiziviso Ikozvino" pazasi kuti chionekwe ne-EOC nekukasika.`;
    }
    return `I extracted an emergency report from your message (${draftReport.category.toUpperCase()} at ${draftReport.location_name}, ~${draftReport.affected_people} affected). Click "Submit This Emergency Report" below to log it directly to the EOC, or enter the full app to edit details.`;
  }

  if (lang === 'nd') {
    return `Sawubona! Ngingumsizi we-AI we-Crisis Mapping. Okwakhathesi kulezehlakalo ezisebenzayo ezingu-${activeIncidents.length} (ezibucayi kakhulu zingu-${criticalCount}):\n${topThree || '• Akulazehlakalo ezibikiweyo.'}\n\nUngangitshela ngesiNdebele uma kuleengozi endaweni yakini, ngizayifaka emephini masinyane!`;
  }
  if (lang === 'sn') {
    return `Mhoroi! Ndiri Mubatsiri we-AI weCrisis Mapping. Parizvino pane njodzi ${activeIncidents.length} dziri kuitika (${criticalCount} dzakanyanya kuoma):\n${topThree || '• Hapana njodzi dzakanyorwa.'}\n\nMunogona kunyora neChiShona kana paine njodzi mudunhu renyu kuti tiise pamepu nekukasika!`;
  }
  return `Hello! I am the Crisis Mapping AI Assistant. Right now there are ${activeIncidents.length} active incidents (${criticalCount} critical):\n${topThree || '• No active incidents recorded.'}\n\nDescribe any emergency in your area (in English, IsiNdebele, or ChiShona) and I will prepare a geotagged report for 1-click submission.`;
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

    const liveContext = activeIncidents
      .map(
        (i) =>
          `- [${i.severity.toUpperCase()}] ${i.title} at ${i.location_name} (${i.category}, status: ${i.status}, affected: ${i.affected_people || 0}, responders: ${i.responders_count || 0})`
      )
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

module.exports = router;
