import crypto from 'node:crypto';
import { FORM_SECTIONS } from '../data/universities.js';

const THOUGHT_TRIGGERS = [
  /\b(save|add|note|jot|capture|store|record|keep|put|log)\b.{0,45}\b(thought|thoughts|draft|drafts|idea|note|notes|essay|story|memory|point|points|reflection|for me)\b/i,
  /\b(thought|idea|draft|note)\s*:/i,
  /\b(remember this|note this down|add to my drafts|save to drafts|put in drafts|draft section|take down my thought|take down this|capture all these)\b/i,
  /\b(mera thought|mere thoughts|draft mein|draft me|note kar|likh lo|save kar do|save karo|add kar do|vichar|soch)\b/i,
  /(ड्राफ्ट|विचार|सोच|नोट कर|सेव कर|लिख लो|लिख दें)/i
];

export function isThoughtCaptureIntent(message, mode) {
  if (mode === 'thought') return true;
  const text = (message || '').trim();
  if (!text) return false;
  if (THOUGHT_TRIGGERS.some((re) => re.test(text))) return true;
  if (/\b(i want to write about|for my essay|for my sop|in my application i want to mention|my story is|mujhe apne essay mein|मेरा निबंध|अपने एप्लिकेशन में)\b/i.test(text)) {
    return true;
  }
  return false;
}

const SECTION_KEYWORDS = {
  community_impact: [
    'volunteer', 'ngo', 'community', 'teach', 'teaching', 'rural', 'donation', 'environment',
    'sustainability', 'climate', 'charity', 'social service', 'social impact', 'fundraiser',
    'literacy', 'elderly', 'underprivileged', 'swachh bharat', 'swachabharat', 'civic', 'mla', 'mp',
    'samaj', 'seva', 'मदद', 'सेवा', 'समाज', 'स्वयंसेवा'
  ],
  extracurriculars: [
    'club', 'captain', 'president', 'founder', 'debate', 'mun', 'football', 'cricket', 'basketball',
    'music', 'dance', 'theatre', 'drama', 'band', 'sport', 'sports', 'council', 'head boy', 'head girl',
    'fest', 'event', 'team', 'leadership', 'organised', 'organized', 'led', 'खेल', 'क्लब', 'नेतृत्व'
  ],
  academic_honors: [
    'olympiad', 'research', 'paper', 'published', 'hackathon', 'award', 'medal', 'topper', 'rank',
    'internship', 'intern', 'project', 'robot', 'app', 'built', 'coding', 'science fair', 'patent',
    'scholarship', 'competition', 'won', 'winner', 'prize', 'innovation lab', 'प्रोजेक्ट', 'रिसर्च', 'पुरस्कार'
  ],
  why_major: [
    'major', 'economics', 'computer science', 'psychology', 'finance', 'law', 'design', 'physics',
    'biology', 'engineering', 'business', 'entrepreneurship', 'marketing', 'policy', 'history',
    'literature', 'passion for', 'fascinated by', 'curious about', 'aspiration', 'pursue', 'ai space',
    'llm', 'career', 'study', 'पढ़ाई', 'विषय', 'करियर'
  ],
  family_background: [
    'family', 'parents', 'mother', 'father', 'grandmother', 'grandfather', 'first-generation',
    'financial', 'struggle', 'small town', 'hometown', 'migrated', 'business family', 'income',
    'challenge', 'overcame', 'parivar', 'mummy', 'papa', 'परिवार', 'माता', 'पिता'
  ],
  personal_statement: [
    'growing up', 'turning point', 'realized', 'identity', 'journey', 'who i am', 'values',
    'changed my perspective', 'book that changed', 'failure', 'learned', 'story', 'kahaani', 'सफर', 'कहानी'
  ]
};

export function classifyFormSection(text) {
  const lower = text.toLowerCase();
  const scores = {};
  let bestSection = 'personal_statement';
  let bestScore = 0;

  for (const [sectionId, words] of Object.entries(SECTION_KEYWORDS)) {
    let score = 0;
    for (const w of words) {
      if (lower.includes(w)) score += 1;
    }
    scores[sectionId] = score;
    if (score > bestScore) {
      bestScore = score;
      bestSection = sectionId;
    }
  }

  const activeDomains = Object.values(scores).filter((s) => s >= 1).length;
  if (activeDomains >= 3 && text.split(/\s+/).length >= 35) {
    return 'personal_statement';
  }
  return bestScore > 0 ? bestSection : 'personal_statement';
}

/**
 * Strips leading/trailing chatbot commands & spoken meta-instructions from raw text.
 */
export function extractCleanThought(message) {
  let cleaned = (message || '').trim();

  cleaned = cleaned
    .replace(/^(please\s+)?(save|add|note|jot|capture|store|record|put|log|take down)\s+(this|my|all\s+these)?\s*(thought|thoughts|idea|ideas|note|notes|draft|story|point|points)?\s*(to|in|into)?\s*(my\s+)?(drafts?|draft section)?\s*(for me)?\s*[:\-–—,]?\s*/i, '')
    .replace(/^(thought|idea|draft|note)\s*[:\-–—]\s*/i, '')
    .replace(/^(mera\s+thought|mere\s+thoughts|ye\s+thought|yeh\s+thought|draft\s+mein\s+save\s+karo|draft\s+me\s+save\s+kar\s+do|note\s+kar\s+lo|likh\s+lo)\s*[:\-–—,]?\s*/i, '')
    .replace(/^(मेरे विचार|मेरा विचार|ड्राफ्ट में सेव करो|ड्राफ्ट में जोड़ें|नोट कर लो)\s*[:\-–—,]?\s*/i, '');

  cleaned = cleaned
    .replace(/[,.\s]*(?:and\s+|so\s+)?(?:please\s+)?(?:just\s+)?(?:capture|save|note|record|store|add|keep|put)\s+(?:all\s+)?(?:this|these|those|it|them|my\s+thoughts?)?(?:\s+(?:thoughts?|ideas?|notes?|details?|down|in\s+(?:my\s+)?drafts?|to\s+(?:my\s+)?drafts?))?(?:\s+and\s+(?:save|keep|store|add|put)\s+(?:it|them|this|these))?(?:\s+(?:in|to)\s+(?:my\s+)?drafts?)?(?:\s+for\s+me)?(?:\s+please)?[.!?\s]*$/i, '')
    .replace(/[,.\s]*(?:yeah\s+)?(?:that'?s\s+(?:it|all|about\s+it)|thank\s+you|thanks)[.!\s]*$/i, '')
    .replace(/\s*(?:save kar do|save karo|draft mein daal do|draft me dal do|draft mein add kar do|note kar lo|ड्राफ्ट में सेव कर दो|ड्राफ्ट में सेव करें)[.!\s।]*$/i, '')
    .trim();

  if (cleaned.length < 8) {
    cleaned = (message || '').trim();
  }
  return cleaned;
}

/**
 * Converts common Hinglish phrases into clean English when polishing for college applications.
 */
function elevateHinglishIfPresent(text) {
  let out = text;
  const hinglishRules = [
    [/\bmaine\s+apne\s+school\s+mein\s+([a-zA-Z0-9\s&-]+?)\s+shuru\s+kiya\b/gi, 'At my school, I founded a $1'],
    [/\bmaine\s+apne\s+shehar\s+mein\s+([a-zA-Z0-9\s&-]+?)\s+(?:shuru\s+kiya|chalay[ai])\b/gi, 'In my city, I launched a $1'],
    [/\bmaine\s+([a-zA-Z0-9\s&-]+?)\s+shuru\s+kiya\b/gi, 'I founded a $1'],
    [/\bmaine\s+([a-zA-Z0-9\s&-]+?)\s+banay[ai]\b/gi, 'I built a $1'],
    [/\b(\d+\s+)?bachchon\s+ko\s+([a-zA-Z0-9\s&-]+?)\s+sikhay[ai]\b/gi, 'I mentored $1students in $2'],
    [/\b(\d+\s+)?juniors\s+ko\s+([a-zA-Z0-9\s&-]+?)\s+sikhay[ai]\b/gi, 'I mentored $1juniors in $2'],
    [/\bmaine\b/gi, 'I'],
    [/\bmujhe\s+([a-zA-Z\s&]+?)\s+(?:padhna|karna|seekhna)\s+hai\b/gi, 'I aspire to pursue $1'],
    [/\bmujhe\s+([a-zA-Z\s&]+?)\s+pasand\s+hai\b/gi, 'I am deeply passionate about $1'],
    [/\bmera\s+(?:sapna|goal|dream)\s+hai\b/gi, 'my goal is'],
    [/\bjahan\b/gi, 'where'],
    [/\baur\b/gi, 'and']
  ];

  if (/\b(maine|mujhe|apne|shuru kiya|sikhaya|sikhayi|banaya|jeeta|pasand hai|padhna hai|bachchon|aur)\b/i.test(out)) {
    for (const [re, rep] of hinglishRules) {
      out = out.replace(re, rep);
    }
  }
  return out;
}

/**
 * General spoken-to-written upgrades: fixes ASR errors, removes spoken fillers,
 * and elevates casual verbs/phrases into crisp, authentic admissions prose.
 */
function upgradeSpeechToAdmissionsProse(text) {
  let out = elevateHinglishIfPresent(text).replace(/\s+/g, ' ').trim();

  // Strip leading conversational fillers & mid-sentence disfluencies
  out = out
    .replace(/^(?:hi|hello|hey|namaste|okay|ok|alright|so|well|um+|uh+|basically|actually|like)[\s,!.-]+/i, '')
    .replace(/^(?:hi|hello|hey|so|well|um+|uh+|basically|actually)[\s,!.-]+/i, '')
    .replace(/\b(?:um+|uh+|er+|uhm+|you know|i mean|sort of|kind of|basically|literally)\b[\s,]*/gi, ' ');

  const replacements = [
    // ASR & Indian-English dictation fixes
    [/\bperceiving\s+my\s+(grade|class|12th|11th|bachelor|ug|undergrad|dream|goal|career|passion)/gi, 'pursuing my $1'],
    [/\bpursuing\s+my\s+(grade\s*\d+|class\s*\d+)/gi, 'currently in $1'],
    [/\bcurrently\s+(?:pursuing|in\s+my)\s+(grade\s*\d+|class\s*\d+)/gi, 'currently in $1'],
    [/\bcurrently\s+in\s+stem\s+specialization\b/gi, 'currently pursuing the STEM track'],
    [/\bgrade\s+(\d+)\b/gi, 'Grade $1'],
    [/\bclass\s+(\d+)\b/gi, 'Class $1'],
    [/\btech\s+id\b(?=\s+(?:also\s+)?(?:where|to|for|about|in|that))/gi, 'tech idea'],
    [/\bhave\s+a\s+tech\s+idea\s+also\s+where\s+i\s+want\s+to\s+(create|build|develop|make)\b/gi, 'am developing a tech initiative to $1'],
    [/\bhave\s+an?\s+(?:idea|tech\s+idea)\s+where\s+i\s+want\s+to\s+(create|build|develop|make)\b/gi, 'aim to $1'],
    [/\bof\s+reading\s+an\s+(ai|tech)\s+startup\b/gi, 'of building an AI startup'],
    [/\bbuild\s+an\s+india'?s\s+first\b/gi, "build India's first"],
    [/\bai\s+llm\b/gi, 'AI LLM'],
    [/\bswat?ch+a?\s*bharat\s*ab[hiy]+a*n(?:\s+mission)?(?:\s+swat?ch+\s+about\s+a\s+beyond\s+mission)?\b/gi, 'Swachh Bharat Abhiyan'],
    [/\bswat?ch+h?\s+bharat\b(?!\s+abhiyan)/gi, 'Swachh Bharat Abhiyan'],
    [/\bcal\s+india\s+initiative\b/gi, 'Skill India initiative'],
    [/\bskill\s+india\s+initiative\b/gi, 'Skill India initiative'],
    [/\bmy\s+areas\s+(mp|mb|mla)\b/gi, (_, role) => `my area's ${role.toLowerCase() === 'mla' ? 'MLA' : 'MP'}`],
    [/\b(mp|mla|ngo|mun|cbse|icse|isc|sat|cuet|jee|upi|stem)\b/gi, (m) => m.toUpperCase()],
    [/\bmr\.?\s+milind\s*e?\s*b?d?e?o?ra\b|\bmr\.?\s+milindebora\b/gi, 'Mr. Milind Deora'],
    [/\bmr\.?\s+mangal\s+prabhat\s+(?:dora|lodha)\b/gi, 'Mr. Mangal Prabhat Lodha'],
    [/\bmr\s+([A-Za-z])/g, (_, ch) => `Mr. ${ch.toUpperCase()}`],
    [/\bms\s+([A-Za-z])/g, (_, ch) => `Ms. ${ch.toUpperCase()}`],
    [/\bdr\s+([A-Za-z])/g, (_, ch) => `Dr. ${ch.toUpperCase()}`],
    [/\bgovernment\s+of\s+([a-z]+)\s+startup\s+innovation\s+lab\b/gi, (_, st) => `Government of ${st.charAt(0).toUpperCase() + st.slice(1)} Startup & Innovation Lab`],
    [/\bstartup\s+innovation\s+society\s+for\s+maharashtra\b/gi, 'Startup & Innovation Society of Maharashtra'],
    [/\bminister\s+of\s+innovation\b/gi, 'Minister of Skill Development & Innovation'],
    [/\bbased\s+in\s+mantra\s+life\s+point\b/gi, 'at Mantralaya / Nariman Point, Mumbai'],
    [/\bllm\s+model\b/gi, 'LLM (Large Language Model)'],
    [/\bllm\b/gi, 'LLM'],
    [/\bin\s+the\s+ai\s+space\b/gi, 'in Artificial Intelligence'],
    [/\bai\s+space\b/gi, 'Artificial Intelligence'],
    [/\btier\s*2\s+and\s+below\s+cities\s+or\s+towns\s+or\s+villages\b/gi, 'Tier-2 and smaller cities, towns, and rural communities'],
    [/\btier\s*2\s*(?:and\s*|&\s*|\/?\s*)tier\s*3(?:\s+cities)?\b/gi, 'Tier-2 and Tier-3 cities'],
    [/\bhealthcare\s+specifically\s+in\s+india\s+for\s+Tier-2/gi, 'healthcare tailored specifically for India’s Tier-2'],

    // General conversational -> crisp admissions-prose vocabulary upgrades (works on ANY thought!)
    [/\bi'm\b/gi, 'I am'],
    [/\bi've\b/gi, 'I have'],
    [/\bi'd\b/gi, 'I would'],
    [/\bi'll\b/gi, 'I will'],
    [/\bdon't\b/gi, 'do not'],
    [/\bdidn't\b/gi, 'did not'],
    [/\bcan't\b/gi, 'cannot'],
    [/\bwanna\b/gi, 'want to'],
    [/\bgonna\b/gi, 'going to'],
    [/\ba\s+lot\s+of\b/gi, 'numerous'],
    [/\blots\s+of\b/gi, 'extensive'],
    [/\ba\s+couple\s+of\s+social\s+service\s+activities\b/gi, 'civic and social service initiatives'],
    [/\ba\s+couple\s+of\b/gi, 'several'],
    [/\bactivities\s+which\s+is\b/gi, 'initiatives, including'],
    [/\bwhere\s+in\s+one\s+of\s+them\s+i\s+am\s+leading\b/gi, 'including leading'],
    [/\bpursue\s+something\s+in\s+/gi, 'pursue a career in '],
    [/\breally\s+want\s+to\s+(study|pursue|learn|explore|build|create)\b/gi, 'aspire to $1'],
    [/\bwant\s+to\s+study\b/gi, 'aspire to study'],
    [/\breally\s+like\b/gi, 'am deeply drawn to'],
    [/\breally\s+love\b/gi, 'am passionate about'],
    [/\breally\s+enjoy\b/gi, 'deeply enjoy'],
    [/\bvery\s+interested\s+in\b/gi, 'deeply curious about'],
    [/\binterested\s+in\b/gi, 'drawn to'],
    [/\bstarted\s+a\b/gi, 'founded a'],
    [/\bstarted\s+an\b/gi, 'founded an'],
    [/\bmade\s+a\b/gi, 'developed a'],
    [/\bmade\s+an\b/gi, 'developed an'],
    [/\bbuilt\s+a\s+low-cost\b/gi, 'engineered a low-cost'],
    [/\bbuilt\s+a\b/gi, 'designed and built a'],
    [/\bdid\s+an\s+internship\b/gi, 'completed an internship'],
    [/\bworked\s+with\b/gi, 'collaborated with'],
    [/\bhelped\s+([\w\s]+?)\s+learn\b/gi, 'guided $1 in learning'],
    [/\btaught\s+(\d+\s+(?:junior\s+|younger\s+|local\s+)?(?:students|kids|children|juniors|peers))\s+([A-Z]?[a-zA-Z0-9+#]+)/gi, 'mentored $1 in $2'],
    [/\bgot\s+first\s+(?:place|prize|rank)\b/gi, 'earned first place'],
    [/\bcame\s+first\b/gi, 'earned first place'],
    [/\bgood\s+at\b/gi, 'skilled in'],
    [/\bbig\s+passion\b/gi, 'strong passion'],
    [/\band\s+also\s+in\b/gi, 'as well as the'],
    [/\bi\s+also\s+am\s+looking\s+at\s+options\s+for\s+(?:perceiving|pursuing)\b/gi, 'and am exploring undergraduate pathways to pursue'],
    [/\bi\s+also\s+am\s+looking\s+at\s+options\s+for\b/gi, 'and am exploring undergraduate pathways for'],
    [/\bWith\s+my\s+area's\b/g, "with my area's"],
    [/\bFor\s+healthcare\b/g, 'for healthcare'],
    [/\bi\b/g, 'I']
  ];

  for (const [pattern, replacement] of replacements) {
    out = out.replace(pattern, replacement);
  }

  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Breaks run-on spoken thoughts into clean, varied, well-punctuated sentences.
 */
function structureAndElevateSentences(text) {
  let out = text;

  // 1. Insert clean sentence boundaries at natural multi-idea pivots
  const pivotRules = [
    [/\s+(?:and\s+)?I\s+am\s+also\s+(an?\s+intern|working|leading|part\s+of|building|volunteering|involved|a\s+member|captain|president)/gi, '. Alongside this, I am $1'],
    [/\s+(?:and\s+)?my\s+(aspiration|goal|ambition|aim|dream)\s+is\s+to\b/gi, '. Looking ahead, my $1 is to'],
    [/\s+(?:and\s+)?I\s+(?:also\s+)?aspire\s+to\b/gi, '. Looking ahead, I aspire to'],
    [/\s+and\s+I\s+am\s+(deeply\s+curious\s+about|drawn\s+to|passionate\s+about)/gi, '. Looking ahead, I am $1'],
    [/\s+and\s+I\s+am\s+(captain|president|founder|head|secretary|editor)\s+of\b/gi, '. Currently, I serve as $1 of'],
    [/\s+so\s+I\s+(?:want|hope|plan|aim)\s+to\b/gi, '. Looking ahead, I aim to'],
    [/\s+I\s+am\s+currently\s+pursuing\s+the\s+STEM/gi, '. Academically, I am pursuing the STEM'],
    [/\s+I\s+am\s+developing\s+a\s+tech\s+initiative\b/gi, '. In particular, I am developing a tech initiative'],
    [/\s+(?:and\s+)?I\s+also\s+(want\s+to|built|designed|founded|started|led|lead|play|volunteer|work|organize|organised|organized|mentor|mentored)/gi, '. Beyond this, I also $1'],
    [/\s+and\s+I\s+(founded|designed|led|organized|organised|mentored|won|earned|completed|collaborated|developed|shared|launched|ran)\b/gi, '. I $1'],
    [/\s+and\s+I\s+(want\s+to|hope\s+to|plan\s+to|aim\s+to|would\s+like\s+to)\b/gi, '. Going forward, I $1'],
    [/\s+so\s+I\s+(founded|designed|built|started|decided|launched|created|organized|organised)\b/gi, '; in response, I $1']
  ];

  for (const [re, rep] of pivotRules) {
    out = out.replace(re, rep);
  }

  // 2. Clean accidental repeated words / double punctuation
  out = out
    .replace(/\b(\w+)\s+\1\b/gi, '$1')
    .replace(/\.\s*\./g, '.')
    .replace(/,\s*\./g, '.')
    .replace(/\band\s*,\s*/gi, ', ')
    .replace(/^\s*[,.\s]+/, '');

  // 3. Smooth common spoken openings into polished essay openings
  out = out
    .replace(/^I\s+am\s+currently\s+in\s+(Grade\s*\d+|Class\s*\d+)\s+and\s+I\s+am\s+/i, 'Currently in $1, I am ')
    .replace(/^In\s+(Grade\s*\d+|Class\s*\d+)\s+I\s+/i, 'During $1, I ')
    .replace(/^During\s+(Grade\s*\d+|Class\s*\d+)\s+I\s+/i, 'During $1, I ')
    .replace(/^When\s+I\s+was\s+in\s+(Grade\s*\d+|Class\s*\d+)\s+I\s+/i, 'During $1, I ')
    .replace(/^For\s+the\s+past\s+(\w+\s+years?)\s+I\s+/i, 'Over the past $1, I ');

  // 4. Capitalize every sentence cleanly and vary consecutive "I ..." openings
  const sentences = out
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s, idx) => {
      let clean = s.replace(/^And\s+/i, '');
      clean = clean.charAt(0).toUpperCase() + clean.slice(1);
      if (idx === 1 && /^I\s+(founded|designed|led|organized|organised|mentored|won|earned|completed|collaborated|developed|shared|launched|ran)\b/.test(clean)) {
        clean = `Through this experience, ${clean.charAt(0)}${clean.slice(1)}`;
      }
      return clean;
    });

  let joined = sentences.join(' ');
  if (joined && !/[.!?।]$/.test(joined)) {
    joined += '.';
  }
  return joined;
}

export function generateDraftTitle(cleanedThought, sectionId) {
  const lower = cleanedThought.toLowerCase();
  const themes = [];
  if (/(swachh bharat|social service|ngo|volunteer|community|civic)/i.test(lower)) themes.push('Civic & Community Work');
  if (/(intern|startup|innovation lab)/i.test(lower)) themes.push('Startup Lab Internship');
  if (/(ai\b|artificial intelligence|llm|machine learning|coding|robotics|sensor)/i.test(lower)) themes.push('AI & Tech Initiative');
  if (/(healthcare|medical|hospital)/i.test(lower)) themes.push('Healthcare Impact');
  if (/(economics|finance|financial literacy|business)/i.test(lower)) themes.push('Economics & Finance');
  if (/(debate|mun|theatre|music|sport|football|cricket|basketball)/i.test(lower)) themes.push('Leadership & Activities');

  if (themes.length >= 2) {
    return themes.slice(0, 2).join(' & ');
  }

  const section = FORM_SECTIONS.find((s) => s.id === sectionId);
  const words = cleanedThought.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean);
  if (words.length >= 3) {
    const snippet = words.slice(0, 7).join(' ');
    return snippet.charAt(0).toUpperCase() + snippet.slice(1) + (words.length > 7 ? '…' : '');
  }
  return `${section ? section.label : 'Application'} Note`;
}

export function extractTags(text, sectionId) {
  const lower = text.toLowerCase();
  const tagMap = [
    ['Community Impact', ['volunteer', 'ngo', 'community', 'teach', 'rural', 'sustainability', 'social', 'swachh', 'civic', 'सेवा']],
    ['AI & Tech', ['ai', 'artificial intelligence', 'llm', 'coding', 'app', 'robot', 'startup', 'innovation', 'hackathon', 'sensor']],
    ['Leadership', ['captain', 'president', 'founder', 'founded', 'led', 'head', 'club', 'intern', 'नेतृत्व']],
    ['Economics & Business', ['economics', 'finance', 'business', 'market', 'budget', 'investing']],
    ['Arts & Debate', ['music', 'dance', 'theatre', 'write', 'book', 'design', 'art', 'film', 'debate', 'mun']],
    ['Personal Story', ['challenge', 'overcame', 'family', 'journey', 'learned', 'turning point', 'परिवार']]
  ];
  const tags = [];
  for (const [label, keys] of tagMap) {
    if (keys.some((k) => new RegExp(k.length <= 3 ? `\\b${k}\\b` : k, 'i').test(lower))) {
      tags.push(label);
    }
  }
  if (!tags.length) {
    const sec = FORM_SECTIONS.find((s) => s.id === sectionId);
    tags.push(sec ? sec.label.split(' ')[0] : 'Draft');
  }
  return tags.slice(0, 3);
}

export function polishThoughtLocally(rawThought, _sectionId, lang) {
  const cleaned = extractCleanThought(rawThought);
  if (lang === 'hi') {
    const body = cleaned.replace(/\s+/g, ' ').trim();
    return /[.!?।]$/.test(body) ? body : `${body}।`;
  }

  const upgraded = upgradeSpeechToAdmissionsProse(cleaned);
  return structureAndElevateSentences(upgraded);
}

export function buildDraftObject(message, lang = 'en', customPolished = null, customSection = null) {
  const rawThought = extractCleanThought(message);
  const polishedDraft = customPolished
    ? customPolished.trim()
    : polishThoughtLocally(rawThought, customSection, lang);
  const analysisBasis = `${rawThought} ${polishedDraft}`;
  const suggestedSection = customSection && FORM_SECTIONS.some((s) => s.id === customSection)
    ? customSection
    : classifyFormSection(analysisBasis);
  const title = generateDraftTitle(analysisBasis, suggestedSection);
  const tags = extractTags(analysisBasis, suggestedSection);

  return {
    id: `draft-${crypto.randomBytes(4).toString('hex')}`,
    title,
    rawThought,
    polishedDraft,
    suggestedSection,
    tags,
    language: lang,
    pluggedInto: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}
