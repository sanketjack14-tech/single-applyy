const DEVANAGARI_RE = /[\u0900-\u097F]/;

const HINGLISH_MARKERS = [
  'kya', 'hai', 'hain', 'karo', 'karna', 'kijiye', 'karein', 'mera', 'meri', 'mere',
  'mujhe', 'mujhko', 'hum', 'humein', 'aap', 'batao', 'bataiye', 'bata', 'dijiye',
  'aur', 'chahiye', 'accha', 'achha', 'kitna', 'kitni', 'kaunsa', 'kaunsi', 'kaun',
  'likh', 'likho', 'kaisa', 'kaisi', 'kaise', 'padhai', 'college', 'banao', 'samjhao',
  'soch', 'vichar', 'behtar', 'zyada', 'kam', 'paisa', 'paise', 'parivar', 'beta',
  'beti', 'bache', 'bachche', 'mein', 'nhi', 'nahi', 'nahin', 'yaar', 'bhai',
  'madad', 'baare', 'bare', 'tulna', 'farak', 'fark', 'konsa', 'konsi', 'lagta',
  'lagti', 'chahata', 'chahta', 'chahti', 'bhejo', 'daal', 'dal', 'rakh', 'rakho',
  'wala', 'wali', 'wale', 'sahi', 'galat', 'theek', 'thik', 'shuru', 'baad', 'pehle',
  'milega', 'milegi', 'milta', 'hoga', 'hogi', 'hota', 'hoti', 'sakta', 'sakti'
];

const HINGLISH_PHRASES = [
  'ke liye', 'ke baare', 'ke bare', 'mein save', 'me save', 'draft mein', 'draft me',
  'compare karo', 'compare kr', 'bata do', 'save kar', 'add kar', 'likh lo',
  'fees kitni', 'kitni hai', 'kya hai', 'kaun sa', 'kaun si', 'meri profile', 'mera resume'
];

/**
 * Detect user language: 'hi' (Devanagari Hindi), 'hinglish' (Romanized Hindi), or 'en' (English).
 * If user explicitly picked a language other than 'auto', we still honor clear script switches
 * (e.g. if UI is English but user types in Hindi Devanagari, reply in Hindi!).
 */
export function detectLanguage(text = '', preferredLang = 'auto') {
  const clean = (text || '').trim();
  if (!clean) {
    return preferredLang && preferredLang !== 'auto' ? preferredLang : 'en';
  }

  // 1. Devanagari characters strongly indicate Hindi
  const devMatches = clean.match(/[\u0900-\u097F]/g) || [];
  if (devMatches.length >= 3) {
    return 'hi';
  }

  // 2. Check Hinglish phrases and token density
  const lower = clean.toLowerCase();
  for (const phrase of HINGLISH_PHRASES) {
    if (lower.includes(phrase)) return 'hinglish';
  }

  const tokens = lower.replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  let hinglishHits = 0;
  for (const tok of tokens) {
    if (HINGLISH_MARKERS.includes(tok)) hinglishHits += 1;
  }
  if (hinglishHits >= 2 || (tokens.length <= 5 && hinglishHits >= 1 && ['kya', 'batao', 'karo', 'mera', 'mujhe', 'kitna', 'kitni', 'kaunsa', 'konsa', 'nahi'].some((w) => tokens.includes(w)))) {
    return 'hinglish';
  }

  if (preferredLang && preferredLang !== 'auto') {
    return preferredLang;
  }
  return 'en';
}

export function t(lang, map) {
  return map[lang] || map.en;
}
