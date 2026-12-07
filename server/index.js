import express from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UNIVERSITIES, FORM_SECTIONS } from '../data/universities.js';
import {
  loadState,
  addDraft,
  updateDraft,
  deleteDraft,
  plugDraftIntoSection,
  updateFormSection,
  updateProfile,
  toggleShortlist
} from './storage.js';
import { processChatMessage } from './chatEngine.js';
import { lookupExternalSchool } from './webLookup.js';
import { extractTextFromFile, parseResumeText } from './resumeParser.js';
import { recommendUniversities } from './recommender.js';
import { buildDraftObject } from './thoughtCapture.js';
import { detectLanguage, t } from './language.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUDIO_DIR = path.resolve(__dirname, '../data/audio');
const app = express();
const PORT = process.env.PORT || 3456;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }
});

function normalizeAudioMime(rawMime = '', filename = '') {
  const base = (rawMime || '').toLowerCase().split(';')[0].trim();
  if (base === 'audio/mp4' || base === 'audio/m4a' || base === 'audio/x-m4a' || filename.endsWith('.m4a') || filename.endsWith('.mp4')) {
    return 'audio/mp4';
  }
  if (base === 'audio/ogg' || filename.endsWith('.ogg')) return 'audio/ogg';
  if (base === 'audio/wav' || base === 'audio/x-wav' || filename.endsWith('.wav')) return 'audio/wav';
  if (base === 'audio/mpeg' || filename.endsWith('.mp3') || filename.endsWith('.mpeg')) return 'audio/mpeg';
  return 'audio/webm';
}

async function transcribeAudioWithGemini(buffer, mimeType, lang, apiKey, roughTranscript = '') {
  if (!apiKey || !buffer?.length) return null;
  const cleanMime = normalizeAudioMime(mimeType);
  const langHint = lang === 'hi'
    ? 'Write the polished draft in refined Hindi (Devanagari).'
    : 'Write the polished draft in crisp, natural, authentic English suitable for an Indian undergraduate college application (Ashoka/FLAME/Krea style).';
  const roughNote = roughTranscript ? ` Browser rough transcript (may contain speech-to-text errors): "${roughTranscript}".` : '';
  const payload = JSON.stringify({
    contents: [{
      role: 'user',
      parts: [
        { text: `Listen to this high school student's voice memo for their Indian undergraduate college application.${roughNote} Fix any speech-to-text mishearings (names, places, Indian initiatives, acronyms), remove spoken fillers ("hi", "um", "save this for me"), keep 100% of their authentic facts, and DO NOT add cliché boilerplate intros/outros. ${langHint} Return strict JSON only: {"title": "short 3-6 word title", "transcript": "cleaned verbatim transcript", "polished": "polished natural application-ready paragraph"}` },
        { inline_data: { mime_type: cleanMime, data: buffer.toString('base64') } }
      ]
    }],
    generationConfig: {
      temperature: 0.3,
      maxOutputTokens: 600
    }
  });

  for (const model of ['gemini-2.5-flash', 'gemini-2.0-flash']) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 16000);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          signal: controller.signal
        }
      );
      clearTimeout(timer);
      if (!res.ok) {
        console.warn(`Gemini audio (${model}) failed:`, res.status, await res.text().catch(() => ''));
        continue;
      }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n') || '';
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) return JSON.parse(jsonMatch[0]);
    } catch (err) {
      console.warn(`Gemini audio (${model}) error:`, err.message);
    }
  }
  return null;
}

async function polishTextWithGemini(rawText, lang, apiKey) {
  if (!apiKey || !rawText?.trim()) return null;
  const langHint = lang === 'hi'
    ? 'Write in refined, natural Hindi (Devanagari).'
    : 'Write in crisp, compelling, natural English suitable for a top Indian undergraduate college application (Ashoka, FLAME, Krea style).';
  const payload = JSON.stringify({
    contents: [{
      role: 'user',
      parts: [{
        text: `Transform this rough student voice note / thought into a genuinely polished, distinct 2–4 sentence college-application essay paragraph: "${rawText}". Fix speech-to-text errors, remove greetings and meta-commands, noticeably elevate sentence flow, structure, and vocabulary beyond the raw transcript (do not just copy the raw wording), keep 100% of the student's real facts without inventing details, and avoid generic cliché intros/outros. ${langHint} Return ONLY the polished paragraph.`
      }]
    }],
    generationConfig: {
      temperature: 0.45,
      maxOutputTokens: 450
    }
  });

  for (const model of ['gemini-2.5-flash', 'gemini-2.0-flash']) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          signal: controller.signal
        }
      );
      clearTimeout(timer);
      if (!res.ok) {
        console.warn(`Gemini text polish (${model}) failed:`, res.status);
        continue;
      }
      const data = await res.json();
      const out = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n').trim();
      if (out) return out;
    } catch (err) {
      console.warn(`Gemini text polish (${model}) error:`, err.message);
    }
  }
  return null;
}

app.use(express.json({ limit: '2mb' }));

// Explicit PWA headers for Web App Manifest & Service Worker
app.get('/manifest.webmanifest', (_req, res) => {
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.resolve(__dirname, '../public/manifest.webmanifest'));
});

app.get('/sw.js', (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Service-Worker-Allowed', '/');
  res.sendFile(path.resolve(__dirname, '../public/sw.js'));
});

app.use(express.static(path.resolve(__dirname, '../public')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, ts: Date.now() });
});

// Initial bootstrap state
app.get('/api/bootstrap', async (_req, res) => {
  try {
    const state = await loadState();
    res.json({
      universities: UNIVERSITIES,
      formSectionsMeta: FORM_SECTIONS,
      state,
      hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Universities directory
app.get('/api/universities', (_req, res) => {
  res.json({ universities: UNIVERSITIES });
});

// Live external school lookup (Feature 3)
app.post('/api/lookup-school', async (req, res) => {
  try {
    const { schoolName } = req.body || {};
    if (!schoolName || !schoolName.trim()) {
      return res.status(400).json({ error: 'Please provide a school or university name.' });
    }
    const apiKey = (req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').toString().trim();
    const school = await lookupExternalSchool(schoolName, apiKey);
    res.json({ school });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Multilingual Chatbot endpoint (Features 1, 2, 3, 4 + EN/Hindi/Hinglish)
app.post('/api/chat', async (req, res) => {
  try {
    const { message, lang = 'auto', mode = 'chat' } = req.body || {};
    if (!message || !message.trim()) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }
    const apiKey = (req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').toString().trim();
    const result = await processChatMessage({
      message,
      preferredLang: lang,
      mode,
      apiKey
    });
    const state = await loadState();
    res.json({ ...result, state });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve recorded voice thoughts safely with explicit MIME types for iOS Safari / Android PWA playback
app.get('/api/audio/:filename', async (req, res) => {
  try {
    const safeName = path.basename(req.params.filename || '');
    if (!/^voice-[a-f0-9]+\.(webm|ogg|mp4|m4a|wav|mpeg)$/i.test(safeName)) {
      return res.status(400).json({ error: 'Invalid audio filename.' });
    }
    const fullPath = path.join(AUDIO_DIR, safeName);
    await fs.access(fullPath);
    res.setHeader('Content-Type', normalizeAudioMime('', safeName));
    res.sendFile(fullPath);
  } catch {
    res.status(404).json({ error: 'Audio recording not found.' });
  }
});

// Save a voice-recorded thought directly to Drafts Vault
app.post('/api/drafts/voice', upload.single('audio'), async (req, res) => {
  try {
    const preferredLang = (req.body?.lang || 'en').toString();
    const durationSec = Math.max(0, Math.round(Number(req.body?.durationSec) || 0));
    let transcript = (req.body?.transcript || '').toString().trim();
    const apiKey = (req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').toString().trim();

    let audioFile = null;
    let audioUrl = null;
    let aiPolished = null;

    if (req.file && req.file.buffer?.length) {
      await fs.mkdir(AUDIO_DIR, { recursive: true });
      const cleanMime = normalizeAudioMime(req.file.mimetype, req.file.originalname || '');
      const ext = cleanMime === 'audio/mp4'
        ? 'mp4'
        : cleanMime === 'audio/ogg'
          ? 'ogg'
          : cleanMime === 'audio/wav'
            ? 'wav'
            : cleanMime === 'audio/mpeg'
              ? 'mpeg'
              : 'webm';
      audioFile = `voice-${crypto.randomBytes(6).toString('hex')}.${ext}`;
      await fs.writeFile(path.join(AUDIO_DIR, audioFile), req.file.buffer);
      audioUrl = `/api/audio/${audioFile}`;

      // If Gemini API key is available, always use multimodal Gemini with bare MIME type to transcribe & polish cleanly!
      if (apiKey) {
        const geminiAudio = await transcribeAudioWithGemini(req.file.buffer, cleanMime, preferredLang, apiKey, transcript);
        if (geminiAudio?.transcript) transcript = geminiAudio.transcript.trim();
        if (geminiAudio?.polished) aiPolished = geminiAudio.polished.trim();
      }
    } else if (transcript && apiKey) {
      // Speech-only capture (mobile PWA without simultaneous MediaRecorder): still polish via Gemini if key is set
      aiPolished = await polishTextWithGemini(transcript, preferredLang, apiKey);
    }

    if (!transcript && !audioUrl) {
      return res.status(400).json({ error: 'Please record audio or speak a thought to save.' });
    }

    const effectiveLang = detectLanguage(transcript, preferredLang);
    const fallbackTranscript = t(effectiveLang, {
      en: `Voice thought recorded (${durationSec || 1}s). Play the recording above and edit or expand this transcript anytime before plugging it into your application form.`,
      hinglish: `Voice thought record ho gaya (${durationSec || 1}s). Upar audio play karke aap jab chahein is transcript ko edit karke apne application form mein plug kar sakte hain.`,
      hi: `वॉइस विचार रिकॉर्ड हो गया (${durationSec || 1} सेकंड)। ऊपर ऑडियो सुनकर आप इस टेक्स्ट को कभी भी संपादित कर सकते हैं और आवेदन फॉर्म में जोड़ सकते हैं।`
    });

    const draft = buildDraftObject(transcript || fallbackTranscript, effectiveLang, aiPolished);
    if (!transcript) {
      draft.title = t(effectiveLang, {
        en: `Voice Thought Memo (${durationSec || 1}s)`,
        hinglish: `Voice Thought Note (${durationSec || 1}s)`,
        hi: `वॉइस विचार नोट (${durationSec || 1} सेकंड)`
      });
      draft.polishedDraft = fallbackTranscript;
    }
    draft.isVoiceNote = true;
    draft.audioFile = audioFile;
    draft.audioUrl = audioUrl;
    draft.audioDurationSec = durationSec;
    if (!draft.tags.includes('Voice Note')) {
      draft.tags = ['Voice Note', ...draft.tags].slice(0, 3);
    }

    await addDraft(draft);
    const state = await loadState();
    const sec = FORM_SECTIONS.find((s) => s.id === draft.suggestedSection);
    const secLabel = effectiveLang === 'hi' ? (sec?.labelHi || sec?.label) : (sec?.label || draft.suggestedSection);

    const reply = t(effectiveLang, {
      en: `I've recorded and saved your **voice thought** (${durationSec || 1}s) to your **Single Applyy Drafts Vault**!\n\n- **Suggested Form Section:** ${secLabel}\n- **Draft Title:** ${draft.title}\n\nYou can replay your voice memo anytime and plug the polished draft straight into **${secLabel}** (or any other form section) below.`,
      hinglish: `Maine aapka **voice thought** (${durationSec || 1}s) record karke **Single Applyy Drafts Vault** mein save kar diya hai!\n\n- **Suggested Form Section:** ${secLabel}\n- **Draft Title:** ${draft.title}\n\nAap apna voice note kabhi bhi replay kar sakte hain aur polished draft ko 1 click mein **${secLabel}** (ya kisi bhi form section) mein plug kar sakte hain!`,
      hi: `मैंने आपका **वॉइस विचार** (${durationSec || 1} सेकंड) रिकॉर्ड करके **Single Applyy ड्राफ्ट्स वॉल्ट** में सहेज दिया है!\n\n- **सुझाया गया फॉर्म सेक्शन:** ${secLabel}\n- **ड्राफ्ट शीर्षक:** ${draft.title}\n\nआप अपनी रिकॉर्डिंग कभी भी सुन सकते हैं और इस ड्राफ्ट को सीधे **${secLabel}** या किसी अन्य फॉर्म सेक्शन में जोड़ सकते हैं।`
    });

    res.json({ draft, reply, lang: effectiveLang, state });
  } catch (err) {
    res.status(500).json({ error: `Could not save voice thought: ${err.message}` });
  }
});

// Drafts CRUD & Plug-into-Form (Feature 1)
app.post('/api/drafts', async (req, res) => {
  try {
    const { rawThought, title, polishedDraft, suggestedSection, lang = 'en' } = req.body || {};
    if (!rawThought || !rawThought.trim()) {
      return res.status(400).json({ error: 'Thought text is required.' });
    }
    const draft = buildDraftObject(rawThought, lang, polishedDraft || null, suggestedSection || null);
    if (title && title.trim()) draft.title = title.trim();
    await addDraft(draft);
    const state = await loadState();
    res.json({ draft, state });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/drafts/:id', async (req, res) => {
  try {
    const updated = await updateDraft(req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ error: 'Draft not found.' });
    const state = await loadState();
    res.json({ draft: updated, state });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/drafts/:id', async (req, res) => {
  try {
    const ok = await deleteDraft(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Draft not found.' });
    const state = await loadState();
    res.json({ ok: true, state });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/drafts/:id/repolish', async (req, res) => {
  try {
    const state = await loadState();
    const existing = state.drafts.find((d) => d.id === req.params.id);
    if (!existing) return res.status(404).json({ error: 'Draft not found.' });
    const apiKey = (req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').toString().trim();
    const lang = existing.language || 'en';

    let aiPolished = null;
    if (apiKey) {
      aiPolished = await polishTextWithGemini(existing.rawThought, lang, apiKey);
    }
    const rebuilt = buildDraftObject(existing.rawThought, lang, aiPolished);
    const updated = await updateDraft(existing.id, {
      title: rebuilt.title,
      polishedDraft: rebuilt.polishedDraft,
      suggestedSection: rebuilt.suggestedSection,
      tags: existing.isVoiceNote ? ['Voice Note', ...rebuilt.tags.filter((x) => x !== 'Voice Note')].slice(0, 3) : rebuilt.tags
    });
    const freshState = await loadState();
    res.json({ draft: updated, state: freshState });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/drafts/:id/plug', async (req, res) => {
  try {
    const { sectionId, mode = 'append', usePolished = true } = req.body || {};
    if (!sectionId) return res.status(400).json({ error: 'sectionId is required.' });
    const result = await plugDraftIntoSection(req.params.id, sectionId, mode, usePolished);
    if (!result) return res.status(404).json({ error: 'Draft not found.' });
    const state = await loadState();
    res.json({ ...result, state });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Application Form section update
app.put('/api/form-sections/:sectionId', async (req, res) => {
  try {
    const { content = '' } = req.body || {};
    const section = await updateFormSection(req.params.sectionId, content);
    const state = await loadState();
    res.json({ section, state });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Resume upload & parsing (Feature 4)
app.post('/api/upload-resume', upload.single('resume'), async (req, res) => {
  try {
    let rawText = (req.body?.profileText || '').trim();
    let fileName = 'Pasted Profile';

    if (req.file) {
      rawText = await extractTextFromFile(req.file);
      fileName = req.file.originalname;
    }

    if (!rawText || rawText.length < 15) {
      return res.status(400).json({ error: 'Could not extract enough text from the uploaded file. Please try a text-based PDF, DOCX, or TXT file, or paste your profile summary.' });
    }

    const parsed = parseResumeText(rawText);
    let qualitative = {};
    if (req.body?.qualitative) {
      try {
        qualitative = typeof req.body.qualitative === 'string'
          ? JSON.parse(req.body.qualitative)
          : req.body.qualitative;
      } catch {
        qualitative = {};
      }
    }

    const updatedProfile = await updateProfile({
      fullName: parsed.fullName || undefined,
      email: parsed.email || undefined,
      board: parsed.board,
      grade12Percent: parsed.grade12Percent,
      stream: parsed.stream,
      entranceScores: parsed.entranceScores,
      interests: parsed.interests,
      extracurriculars: parsed.extracurriculars,
      awards: parsed.awards,
      resumeFileName: fileName,
      resumeRawText: rawText.slice(0, 8000),
      qualitative
    });

    const lang = req.body?.lang || 'en';
    const recommendations = recommendUniversities(updatedProfile, updatedProfile.qualitative, lang);
    const state = await loadState();

    res.json({
      parsed,
      profile: updatedProfile,
      recommendations,
      state
    });
  } catch (err) {
    res.status(500).json({ error: `Failed to parse resume: ${err.message}` });
  }
});

// Qualitative & profile-based recommendations (Feature 4)
app.post('/api/recommend', async (req, res) => {
  try {
    const { profile = {}, qualitative = {}, lang = 'en' } = req.body || {};
    const updatedProfile = await updateProfile({
      ...profile,
      qualitative
    });
    const recommendations = recommendUniversities(updatedProfile, updatedProfile.qualitative, lang);
    const state = await loadState();
    res.json({ profile: updatedProfile, recommendations, state });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Shortlist toggle
app.post('/api/shortlist/toggle', async (req, res) => {
  try {
    const { universityId } = req.body || {};
    if (!universityId) return res.status(400).json({ error: 'universityId is required.' });
    const shortlist = await toggleShortlist(universityId);
    const state = await loadState();
    res.json({ shortlist, state });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fallback to SPA index
app.get('*', (_req, res) => {
  res.sendFile(path.resolve(__dirname, '../public/index.html'));
});

app.listen(PORT, () => {
  console.log(`Single Applyy AI Advisor running at http://localhost:${PORT}`);
});
