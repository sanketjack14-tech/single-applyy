# Single Applyy Buddy — Multilingual AI Admissions Chatbot

An interactive undergraduate admissions companion designed in the official visual identity of **[Single Applyy](https://www.singleapplyy.in/)** (`#007940` emerald green, `#1184bd` ocean blue, Playfair Display + Quicksand + Noto Sans Devanagari typography, warm paper surfaces) for Indian students and their families.

## Key Capabilities

1. **Thoughts → Drafts Vault → One-Click Form Plug-in**
   - Share raw ideas, stories, extracurricular highlights, or essay thoughts in chat (in English, Hinglish, or Hindi).
   - Single Applyy Buddy saves your original thought alongside an application-ready polished draft, classifies it into the best Common Application Form section (`Personal Statement / SOP`, `Why This Major`, `Extracurriculars & Leadership`, `Community Impact`, `Academic Honors & Projects`, `Family & Aid Notes`, `Additional Info`), and lets you **plug any draft into any form section** (append or replace) with one click.
2. **25 Top Undergraduate Schools of India (Official Website Details)**
   - Verified database covering Ashoka, FLAME, Krea, Plaksha, O.P. Jindal Global University, Shiv Nadar IoE, Azim Premji, Ahmedabad University, Atria, MESA School of Business, BITS Pilani, IIIT Hyderabad, Symbiosis Pune, Christ University, NMIMS Mumbai, Manipal (MAHE), VIT Vellore, Thapar (TIET), SRMIST, Amrita, Mahindra University, ATLAS SkillTech, St. Stephen's, SRCC, and St. Xavier's Mumbai.
   - Side-by-side comparison tables across annual tuition & hostel fees, scholarships/financial aid, entrance exams, deadlines, flagship programs, placements, and student/family insights.
3. **Out-of-Database School Comparison via Live Public Web & Reviews**
   - Ask about or compare any Indian school outside the 25-school database (e.g., *Woxsen University*, *Bennett University*, *BML Munjal*, *Shoolini*, *IIT Bombay*, *Loyola College*, *Sai University*).
   - Automatically fetches live public data from official websites, Wikipedia, and review platforms (Shiksha, Collegedunia, Careers360) with clickable source links — and supports optional **Gemini 2.5 Flash + Google Search Grounding** if a Gemini API key is configured.
4. **Resume / Profile Upload + Qualitative School Recommendations**
   - Upload `.pdf`, `.docx`, `.txt`, or `.md` resumes (or paste a profile summary) and combine with qualitative preferences (annual family budget, financial aid need, learning style, region, campus vibe, family priority) to get **Reach, Match, and Safety** university recommendations with match scores and tailored rationales.
5. **Multilingual: English, Hinglish & हिन्दी (Hindi)**
   - Auto-detects language from user messages and provides an instant `EN | Hinglish | हिन्दी` switcher with IME-safe input handling for Devanagari typing.
6. **Voice Thought Recording + Smart Polish**
   - Record voice memos directly inside Chat or Drafts Vault (`MediaRecorder` + `en-IN` / `hi-IN` live speech-to-text + optional Gemini 2.5 Flash multimodal audio transcription).
7. **Installable Progressive Web App (PWA)**
   - Includes a complete `manifest.webmanifest` (with stable `id`, standalone display, 192px/512px/maskable/Apple touch icons, and app shortcuts), a caching Service Worker (`sw.js`) for offline access to cached schools & drafts, an offline status banner, and an in-page **Install app** button (`navigator.install()` with `beforeinstallprompt` fallback).

## Run Locally

```bash
npm install
npm start
```

Open [http://localhost:3456](http://localhost:3456) in your browser.

*(Optional)* Set `GEMINI_API_KEY=your_key` in your environment or paste it in the **AI Mode** dialog inside the app to enable live Gemini 2.5 Flash + Google Search Grounding. Without a key, the app runs 100% out-of-the-box using its Built-in Smart Engine + Live Web Lookup.
