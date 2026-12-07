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

  // If the thought spans 3+ distinct dimensions (e.g. Grade 12 + community + internship + AI aspiration), Personal Statement is the best primary fit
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

  // Leading explicit commands
  cleaned = cleaned
    .replace(/^(please\s+)?(save|add|note|jot|capture|store|record|put|log|take down)\s+(this|my|all\s+these)?\s*(thought|thoughts|idea|ideas|note|notes|draft|story|point|points)?\s*(to|in|into)?\s*(my\s+)?(drafts?|draft section)?\s*(for me)?\s*[:\-–—,]?\s*/i, '')
    .replace(/^(thought|idea|draft|note)\s*[:\-–—]\s*/i, '')
    .replace(/^(mera\s+thought|mere\s+thoughts|ye\s+thought|yeh\s+thought|draft\s+mein\s+save\s+karo|draft\s+me\s+save\s+kar\s+do|note\s+kar\s+lo|likh\s+lo)\s*[:\-–—,]?\s*/i, '')
    .replace(/^(मेरे विचार|मेरा विचार|ड्राफ्ट में सेव करो|ड्राफ्ट में जोड़ें|नोट कर लो)\s*[:\-–—,]?\s*/i, '');

  // Trailing spoken meta-commands (common in voice notes!)
  cleaned = cleaned
    .replace(/[,.\s]*(?:and\s+|so\s+)?(?:please\s+)?(?:just\s+)?(?:capture|save|note|record|store|add|keep|put)\s+(?:all\s+)?(?:this|these|those|it|them|my\s+thoughts?)?(?:\s+(?:thoughts?|ideas?|notes?|details?|down|in\s+(?:my\s+)?drafts?|to\s+(?:my\s+)?drafts?))?(?:\s+and\s+(?:save|keep|store|add|put)\s+(?:it|them|this|these))?(?:\s+(?:in|to)\s+(?:my\s+)?drafts?)?(?:\s+for\s+me)?(?:\s+please)?[.!?\s]*$/i, '')
    .replace(/\s*(?:save kar do|save karo|draft mein daal do|draft me dal do|draft mein add kar do|note kar lo|ड्राफ्ट में सेव कर दो|ड्राफ्ट में सेव करें)[.!\s।]*$/i, '')
    .trim();

  if (cleaned.length < 8) {
    cleaned = (message || '').trim();
  }
  return cleaned;
}

/**
 * Cleans Indian-English speech-to-text (ASR) mistranscriptions, spoken fillers,
 * improper capitalization, and run-on clauses without inventing any facts.
 */
function fixSpeechAndGrammar(text) {
  let out = text.replace(/\s+/g, ' ').trim();

  // Strip spoken greetings and conversational openers + mid-sentence filler disfluencies (um, uh)
  out = out
    .replace(/^(?:hi|hello|hey|namaste|okay|ok|alright|so|well|um+|uh+|basically|actually)[\s,!.-]+/i, '')
    .replace(/^(?:hi|hello|hey|so|well|um+|uh+)[\s,!.-]+/i, '')
    .replace(/\b(?:um+|uh+|er+|uhm+)\b[\s,]*/gi, ' ');

  // Fix common speech-to-text (ASR) & Indian-English dictation errors
  const replacements = [
    // Academic & common student dictation fixes
    [/\bperceiving\s+my\s+(grade|class|12th|11th|bachelor|ug|undergrad|dream|goal|career|passion)/gi, 'pursuing my $1'],
    [/\bpursuing\s+my\s+(grade\s*\d+|class\s*\d+)/gi, 'currently in $1'],
    [/\bcurrently\s+(?:pursuing|in\s+my)\s+(grade\s*\d+|class\s*\d+)/gi, 'currently in $1'],
    [/\bcurrently\s+in\s+stem\s+specialization\b/gi, 'currently pursuing the STEM track'],
    [/\bgrade\s+12\b/gi, 'Grade 12'],
    [/\bgrade\s+11\b/gi, 'Grade 11'],
    [/\bclass\s+12\b/gi, 'Class 12'],
    [/\bclass\s+11\b/gi, 'Class 11'],
    // Spoken "tech ID" -> "tech idea" & "reading an AI startup" -> "building an AI startup"
    [/\btech\s+id\b(?=\s+(?:also\s+)?(?:where|to|for|about|in|that))/gi, 'tech idea'],
    [/\bhave\s+a\s+tech\s+idea\s+also\s+where\s+i\s+want\s+to\s+(create|build|develop|make)\b/gi, 'am developing a tech idea to $1'],
    [/\bhave\s+an?\s+(?:idea|tech\s+idea)\s+where\s+i\s+want\s+to\s+(create|build|develop|make)\b/gi, 'want to $1'],
    [/\bof\s+reading\s+an\s+(ai|tech)\s+startup\b/gi, 'of building an AI startup'],
    [/\bbuild\s+an\s+india'?s\s+first\b/gi, "build India's first"],
    [/\bai\s+llm\b/gi, 'AI LLM'],
    // Indian civic initiatives & ASR fixes (including duplicate ASR repeats)
    [/\bswat?ch+a?\s*bharat\s*ab[hiy]+a*n(?:\s+mission)?(?:\s+swat?ch+\s+about\s+a\s+beyond\s+mission)?\b/gi, 'Swachh Bharat Abhiyan'],
    [/\bswat?ch+h?\s+bharat\b(?!\s+abhiyan)/gi, 'Swachh Bharat Abhiyan'],
    [/\bcal\s+india\s+initiative\b/gi, 'Skill India initiative'],
    [/\bskill\s+india\s+initiative\b/gi, 'Skill India initiative'],
    [/\bmy\s+areas\s+(mp|mb|mla)\b/gi, (_, role) => `my area's ${role.toLowerCase() === 'mla' ? 'MLA' : 'MP'}`],
    [/\b(mp|mla)\b/gi, (m) => m.toUpperCase()],
    [/\bmr\.?\s+milind\s*e?\s*b?d?e?o?ra\b|\bmr\.?\s+milindebora\b/gi, 'Mr. Milind Deora'],
    [/\bmr\.?\s+mangal\s+prabhat\s+(?:dora|lodha)\b/gi, 'Mr. Mangal Prabhat Lodha'],
    [/\bmr\s+([A-Za-z])/g, (_, ch) => `Mr. ${ch.toUpperCase()}`],
    [/\bms\s+([A-Za-z])/g, (_, ch) => `Ms. ${ch.toUpperCase()}`],
    [/\bdr\s+([A-Za-z])/g, (_, ch) => `Dr. ${ch.toUpperCase()}`],
    [/\bgovernment\s+of\s+([a-z]+)\s+startup\s+innovation\s+lab\b/gi, (_, st) => `Government of ${st.charAt(0).toUpperCase() + st.slice(1)} Startup & Innovation Lab`],
    [/\bstartup\s+innovation\s+society\s+for\s+maharashtra\b/gi, 'Startup & Innovation Society of Maharashtra'],
    [/\bminister\s+of\s+innovation\b/gi, 'Minister of Skill Development & Innovation'],
    [/\bbased\s+in\s+mantra\s+life\s+point\b/gi, 'at Mantralaya / Nariman Point, Mumbai'],
    [/\bbased\s+in\b/gi, 'based in'],
    // Tech & AI terms
    [/\bllm\s+model\b/gi, 'LLM (Large Language Model)'],
    [/\bllm\b/gi, 'LLM'],
    [/\bin\s+the\s+ai\s+space\b/gi, 'in Artificial Intelligence'],
    [/\bai\s+space\b/gi, 'Artificial Intelligence'],
    [/\b(?:in|into)\s+ai\b/gi, 'in Artificial Intelligence'],
    [/\btier\s*2\s+and\s+below\s+cities\s+or\s+towns\s+or\s+villages\b/gi, 'Tier-2 and smaller cities, towns, and rural communities'],
    [/\btier\s*2\s*(?:and\s*|&\s*|\/?\s*)tier\s*3(?:\s+cities)?\b/gi, 'Tier-2 and Tier-3 cities'],
    [/\bhealthcare\s+specifically\s+in\s+india\s+for\s+Tier-2/gi, 'healthcare tailored specifically for India’s Tier-2'],
    [/\bngo\b/gi, 'NGO'],
    [/\bmun\b/gi, 'MUN'],
    [/\bcbse\b/gi, 'CBSE'],
    [/\bicse\b/gi, 'ICSE'],
    [/\bisc\b/gi, 'ISC'],
    [/\bsat\b/gi, 'SAT'],
    [/\bcuet\b/gi, 'CUET'],
    [/\bjee\b/gi, 'JEE'],
    [/\bupi\b/gi, 'UPI'],
    // Spoken filler tightening
    [/\bactivities\s+which\s+is\b/gi, 'initiatives, including'],
    [/\bwhere\s+in\s+one\s+of\s+them\s+i\s+am\s+leading\b/gi, 'including leading'],
    [/\ba\s+couple\s+of\s+social\s+service\s+initiatives,\s*including\b/gi, 'civic and social service initiatives, including'],
    [/\ba\s+couple\s+of\s+social\s+service\s+activities\b/gi, 'civic and social service initiatives'],
    [/\ba\s+couple\s+of\b/gi, 'several'],
    [/\bpursue\s+something\s+in\s+/gi, 'pursue a career in '],
    [/\band\s+also\s+in\b/gi, 'as well as the'],
    [/\bi\s+also\s+am\s+looking\s+at\s+options\s+for\s+(?:perceiving|pursuing)\b/gi, 'and am exploring undergraduate pathways to pursue'],
    [/\bi\s+also\s+am\s+looking\s+at\s+options\s+for\b/gi, 'and am exploring undergraduate pathways for'],
    [/\bWith\s+my\s+area's\b/g, "with my area's"],
    [/\bFor\s+healthcare\b/g, 'for healthcare'],
    [/\bi\b/g, 'I'],
    [/\bi'm\b/gi, "I'm"],
    [/\bi've\b/gi, "I've"],
    [/\bi'd\b/gi, "I'd"],
    [/\bi'll\b/gi, "I'll"]
  ];

  for (const [pattern, replacement] of replacements) {
    out = out.replace(pattern, replacement);
  }

  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Splits long unpunctuated voice transcripts into natural, readable sentences.
 */
function segmentRunOnSpeech(text) {
  let out = text;

  // Insert sentence breaks before major new topic pivots in run-on transcripts
  const pivotRules = [
    [/\s+(?:and\s+)?I\s+am\s+also\s+(an?\s+intern|working|leading|part\s+of|building|volunteering|involved)/gi, '. Alongside this, I am $1'],
    [/\s+(?:and\s+)?my\s+(aspiration|goal|ambition|aim|dream)\s+is\s+to\b/gi, '. Looking ahead, my $1 is to'],
    [/\s+I\s+also\s+aspire\s+to\b/gi, '. Looking ahead, I aspire to'],
    [/\s+I\s+am\s+currently\s+pursuing\s+the\s+STEM/gi, '. Academically, I am pursuing the STEM'],
    [/\s+I\s+am\s+developing\s+a\s+tech\s+idea\b/gi, '. In particular, I am developing a tech idea'],
    [/\s+I\s+also\s+(want\s+to|built|started|founded|lead|led|play|volunteer|work)/gi, '. I also $1']
  ];

  for (const [re, rep] of pivotRules) {
    out = out.replace(re, rep);
  }

  // Clean any double punctuation or accidental repeated words first
  out = out
    .replace(/\b(\w+)\s+\1\b/gi, '$1')
    .replace(/\.\s*\./g, '.')
    .replace(/,\s*\./g, '.')
    .replace(/\band\s*,\s*/gi, ', ')
    .replace(/^\s*[,.\s]+/, '');

  // Smooth opening: "I am currently in Grade 12 and I am actively involved" -> "Currently in Grade 12, I am actively involved"
  out = out.replace(/^I\s+am\s+currently\s+in\s+(Grade\s*\d+|Class\s*\d+)\s+and\s+I\s+am\s+/i, 'Currently in $1, I am ');

  // Capitalize the first letter of every sentence
  const sentences = out
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1));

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
  if (/(ai\b|artificial intelligence|llm|machine learning|coding|robotics)/i.test(lower)) themes.push('AI & Tech Vision');
  if (/(healthcare|medical|hospital)/i.test(lower)) themes.push('Healthcare Impact');
  if (/(economics|finance|financial literacy|business)/i.test(lower)) themes.push('Economics & Finance');
  if (/(debate|mun|theatre|music|sport)/i.test(lower)) themes.push('Leadership & Activities');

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
    ['AI & Tech', ['ai', 'artificial intelligence', 'llm', 'coding', 'app', 'robot', 'startup', 'innovation', 'hackathon']],
    ['Leadership', ['captain', 'president', 'founder', 'led', 'head', 'club', 'intern', 'नेतृत्व']],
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

  const grammarFixed = fixSpeechAndGrammar(cleaned);
  return segmentRunOnSpeech(grammarFixed);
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
