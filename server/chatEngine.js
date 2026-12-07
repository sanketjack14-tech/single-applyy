import { UNIVERSITIES, FORM_SECTIONS, findUniversityMatches } from '../data/universities.js';
import { detectLanguage, t } from './language.js';
import { isThoughtCaptureIntent, buildDraftObject } from './thoughtCapture.js';
import { extractExternalSchoolNames, lookupExternalSchool } from './webLookup.js';
import { parseResumeText } from './resumeParser.js';
import { recommendUniversities } from './recommender.js';
import { addDraft, loadState, updateProfile } from './storage.js';

async function callGeminiOptional(prompt, apiKey, useSearch = false) {
  if (!apiKey) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const body = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        thinkingConfig: { thinkingBudget: 0 },
        temperature: 0.4,
        maxOutputTokens: 512
      }
    };
    if (useSearch) body.tools = [{ google_search: {} }];

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n').trim();
    return text || null;
  } catch {
    return null;
  }
}

function getSectionLabel(sectionId, lang) {
  const sec = FORM_SECTIONS.find((s) => s.id === sectionId);
  if (!sec) return sectionId;
  if (lang === 'hi') return sec.labelHi;
  if (lang === 'hinglish') return sec.labelHinglish;
  return sec.label;
}

function isCompareIntent(msg, totalSchools) {
  if (totalSchools >= 2) return true;
  return /\b(compare|vs\.?|versus|v\/s|better|difference|differ|comparison|tulna|fark|farak)\b|(तुलना|अंतर|बेहतर|बनाम)/i.test(msg);
}

function isRecommendIntent(msg) {
  return /\b(recommend|suggest|shortlist|best colleges for me|which college|which university|my profile|my resume|based on my|kaunsa college|kaunsi university|konsa college|meri profile|mera resume|colleges batao|suggest karo)\b|(सुझाएं|सिफारिश|मेरे लिए कौन|मेरी प्रोफाइल|मेरा रिज्यूमे)/i.test(msg);
}

function detectTopicFocus(msg) {
  const lower = msg.toLowerCase();
  if (/(fee|fees|cost|tuition|hostel|budget|kharcha|kitni fee|फीस|खर्च)/i.test(lower)) return 'fees';
  if (/(scholarship|financial aid|waiver|loan|aid|स्कॉलरशिप|छात्रवृत्ति)/i.test(lower)) return 'aid';
  if (/(deadline|last date|round|when to apply|application date|अंतिम तिथि|डेडलाइन)/i.test(lower)) return 'deadlines';
  if (/(exam|entrance|sat|jee|cuet|feat|kat|jsat|bitsat|eligibility|admission process|परीक्षा|प्रवेश)/i.test(lower)) return 'admissions';
  if (/(placement|package|salary|ctc|job|career|grad school|प्लेसमेंट|पैकेज)/i.test(lower)) return 'placements';
  if (/(campus|hostel|life|vibe|faculty|city|location|कैंपस|हॉस्टल)/i.test(lower)) return 'campus';
  return 'overview';
}

function formatSingleSchoolReply(uni, topic, lang) {
  const extNote = uni.isExternal
    ? t(lang, {
        en: `\n\n> **Note:** *${uni.name}* is outside our curated 25-school database, so I fetched live public information from its official website and public review platforms (Shiksha, Collegedunia, Wikipedia).`,
        hinglish: `\n\n> **Note:** *${uni.name}* humare 25-school database mein nahi tha, isliye maine official website aur public review platforms (Shiksha, Collegedunia, Wikipedia) se live public info nikaali hai.`,
        hi: `\n\n> **नोट:** *${uni.name}* हमारे 25 विश्वविद्यालयों के डेटाबेस में नहीं है, इसलिए मैंने इसकी आधिकारिक वेबसाइट और पब्लिक रिव्यू प्लेटफॉर्म (Shiksha, Collegedunia, Wikipedia) से लाइव जानकारी जुटाई है।`
      })
    : '';

  if (topic === 'fees') {
    return t(lang, {
      en: `Here is the latest fee & scholarship breakdown for **${uni.name}** (${uni.city}):\n\n- **Annual Cost:** ${uni.feesSummary}\n- **Financial Aid & Scholarships:** ${uni.financialAid}\n- **Official Website:** ${uni.website}${extNote}`,
      hinglish: `**${uni.name}** (${uni.city}) ki fees aur scholarship details yahan hain:\n\n- **Annual Fees:** ${uni.feesSummary}\n- **Financial Aid & Scholarships:** ${uni.financialAid}\n- **Official Website:** ${uni.website}${extNote}`,
      hi: `**${uni.name}** (${uni.city}) की फीस और स्कॉलरशिप विवरण:\n\n- **वार्षिक फीस:** ${uni.feesSummary}\n- **स्कॉलरशिप व वित्तीय सहायता:** ${uni.financialAid}\n- **आधिकारिक वेबसाइट:** ${uni.website}${extNote}`
    });
  }

  if (topic === 'aid') {
    return t(lang, {
      en: `**Financial Aid & Scholarships at ${uni.name}:**\n\n- **Aid Policy:** ${uni.financialAid}\n- **Sticker Cost Before Aid:** ${uni.feesSummary}\n- **Tip for Families:** Apply in Early Rounds (Round 1 / Round 2) for the strongest need-based and merit scholarship pool.${extNote}`,
      hinglish: `**${uni.name} mein Financial Aid aur Scholarships:**\n\n- **Scholarship Policy:** ${uni.financialAid}\n- **Regular Fees:** ${uni.feesSummary}\n- **Family Tip:** Early Rounds (Round 1 / 2) mein apply karne se need-based aur merit scholarship milne ke chances sabse zyada hote hain.${extNote}`,
      hi: `**${uni.name} में स्कॉलरशिप और वित्तीय सहायता:**\n\n- **सहायता नीति:** ${uni.financialAid}\n- **कुल अनुमानित फीस:** ${uni.feesSummary}\n- **अभिभावकों के लिए सुझाव:** शुरुआती राउंड (Round 1 / 2) में आवेदन करने से स्कॉलरशिप मिलने की संभावना सबसे अधिक होती है।${extNote}`
    });
  }

  if (topic === 'deadlines' || topic === 'admissions') {
    return t(lang, {
      en: `**Admissions & Deadlines for ${uni.name}:**\n\n- **Accepted Entrance Tests:** ${(uni.entranceExams || []).join(', ')}\n- **Admission Process:** ${uni.admissionProcess || 'Online application, assessment & interaction (check official portal)'}\n- **Key Deadlines:** ${uni.deadlines}\n- **Selectivity:** ${uni.selectivity}${extNote}`,
      hinglish: `**${uni.name} ka Admission Process aur Deadlines:**\n\n- **Entrance Exams:** ${(uni.entranceExams || []).join(', ')}\n- **Process:** ${uni.admissionProcess || 'Online application, assessment aur interview'}\n- **Deadlines:** ${uni.deadlines}\n- **Selectivity:** ${uni.selectivity}${extNote}`,
      hi: `**${uni.name} की प्रवेश प्रक्रिया और अंतिम तिथियाँ:**\n\n- **स्वीकृत प्रवेश परीक्षाएँ:** ${(uni.entranceExams || []).join(', ')}\n- **प्रवेश प्रक्रिया:** ${uni.admissionProcess || 'ऑनलाइन आवेदन, मूल्यांकन और साक्षात्कार'}\n- **मुख्य तिथियाँ:** ${uni.deadlines}\n- **चयन स्तर:** ${uni.selectivity}${extNote}`
    });
  }

  if (topic === 'placements') {
    return t(lang, {
      en: `**Placements & Career Outcomes at ${uni.name}:**\n\n- **Outcomes:** ${uni.placementsAndOutcomes}\n- **Flagship Programs:** ${(uni.flagshipPrograms || []).slice(0, 4).join(', ')}\n- **Student & Family Takeaway:** ${uni.studentAndFamilyHighlights || uni.reviewConsensus || uni.campusVibe}${extNote}`,
      hinglish: `**${uni.name} ke Placements aur Career Outcomes:**\n\n- **Placements:** ${uni.placementsAndOutcomes}\n- **Top Courses:** ${(uni.flagshipPrograms || []).slice(0, 4).join(', ')}\n- **Family Takeaway:** ${uni.studentAndFamilyHighlights || uni.reviewConsensus || uni.campusVibe}${extNote}`,
      hi: `**${uni.name} के प्लेसमेंट और करियर अवसर:**\n\n- **प्लेसमेंट विवरण:** ${uni.placementsAndOutcomes}\n- **प्रमुख पाठ्यक्रम:** ${(uni.flagshipPrograms || []).slice(0, 4).join(', ')}\n- **छात्र व परिवार के लिए निष्कर्ष:** ${uni.studentAndFamilyHighlights || uni.reviewConsensus || uni.campusVibe}${extNote}`
    });
  }

  return t(lang, {
    en: `Here is a complete overview of **${uni.name}** (${uni.city}) from official & verified data:\n\n- **Category:** ${uni.category}\n- **Flagship UG Programs:** ${(uni.flagshipPrograms || []).slice(0, 4).join(', ')}\n- **Fees:** ${uni.feesSummary}\n- **Financial Aid:** ${uni.financialAid}\n- **Entrance Route:** ${(uni.entranceExams || []).join(', ')}\n- **Deadlines:** ${uni.deadlines}\n- **Outcomes:** ${uni.placementsAndOutcomes}\n- **Why Students & Families Choose It:** ${uni.studentAndFamilyHighlights || uni.reviewConsensus || uni.campusVibe}${extNote}`,
    hinglish: `**${uni.name}** (${uni.city}) ki poori jankari yahan hai:\n\n- **Type:** ${uni.category}\n- **Top UG Courses:** ${(uni.flagshipPrograms || []).slice(0, 4).join(', ')}\n- **Fees:** ${uni.feesSummary}\n- **Financial Aid:** ${uni.financialAid}\n- **Entrance Exams:** ${(uni.entranceExams || []).join(', ')}\n- **Deadlines:** ${uni.deadlines}\n- **Placements / Outcomes:** ${uni.placementsAndOutcomes}\n- **Students & Parents ke liye Khaas:** ${uni.studentAndFamilyHighlights || uni.reviewConsensus || uni.campusVibe}${extNote}`,
    hi: `**${uni.name}** (${uni.city}) का पूरा विवरण:\n\n- **श्रेणी:** ${uni.category}\n- **प्रमुख स्नातक पाठ्यक्रम:** ${(uni.flagshipPrograms || []).slice(0, 4).join(', ')}\n- **अनुमानित फीस:** ${uni.feesSummary}\n- **वित्तीय सहायता / स्कॉलरशिप:** ${uni.financialAid}\n- **प्रवेश परीक्षा:** ${(uni.entranceExams || []).join(', ')}\n- **महत्वपूर्ण तिथियाँ:** ${uni.deadlines}\n- **प्लेसमेंट व परिणाम:** ${uni.placementsAndOutcomes}\n- **छात्रों और परिवारों के लिए खास:** ${uni.studentAndFamilyHighlights || uni.reviewConsensus || uni.campusVibe}${extNote}`
  });
}

function buildComparisonNarrative(schools, lang) {
  const names = schools.map((s) => `**${s.shortName || s.name}**`).join(' vs ');
  const hasExternal = schools.some((s) => s.isExternal);
  const extLine = hasExternal
    ? t(lang, {
        en: `\n\n*Live Web Lookup Active:* Schools marked **Live Public Web & Reviews** are outside the 25-school database and were fetched live from official websites, Wikipedia, and review platforms (Shiksha, Collegedunia, Careers360).`,
        hinglish: `\n\n*Live Web Lookup Active:* Jin colleges par **Live Public Web & Reviews** badge hai, woh 25-school database se bahar hain — unka data maine live official websites aur review platforms (Shiksha, Collegedunia, Wikipedia) se nikaala hai.`,
        hi: `\n\n*लाइव वेब खोज सक्रिय:* जिन कॉलेजों पर **Live Public Web & Reviews** बैज है, वे 25 विश्वविद्यालयों के डेटाबेस से बाहर हैं — उनकी जानकारी आधिकारिक वेबसाइट और रिव्यू प्लेटफॉर्म (Shiksha, Collegedunia, Wikipedia) से लाइव ली गई है।`
      })
    : '';

  // Highlight quick family takeaway comparing fees / aid / style
  const dbWithFees = schools.filter((s) => typeof s.totalAnnualLakhs === 'number');
  let feeTakeaway = '';
  if (dbWithFees.length >= 2) {
    const cheapest = [...dbWithFees].sort((a, b) => a.totalAnnualLakhs - b.totalAnnualLakhs)[0];
    const highestAid = [...dbWithFees].sort((a, b) => (b.aidGenerosity || 0) - (a.aidGenerosity || 0))[0];
    feeTakeaway = t(lang, {
      en: `\n\n**Quick Family Takeaway:** **${cheapest.shortName}** has the lowest total annual sticker cost (~₹${cheapest.totalAnnualLakhs}L/yr), while **${highestAid.shortName}** offers among the strongest financial aid support in this group.`,
      hinglish: `\n\n**Family Takeaway:** Sabse kam annual cost **${cheapest.shortName}** (~₹${cheapest.totalAnnualLakhs}L/yr) ki hai, aur financial aid support mein **${highestAid.shortName}** kaafi strong hai.`,
      hi: `\n\n**परिवार के लिए मुख्य निष्कर्ष:** इनमें सबसे कम वार्षिक लागत **${cheapest.shortName}** (~₹${cheapest.totalAnnualLakhs} लाख/वर्ष) की है, जबकि वित्तीय सहायता/स्कॉलरशिप में **${highestAid.shortName}** सबसे मजबूत विकल्प है।`
    });
  }

  return t(lang, {
    en: `Here is a side-by-side comparison of ${names} across fees, scholarships, entrance routes, deadlines, flagship programs, and student/family outcomes:${feeTakeaway}${extLine}`,
    hinglish: `${names} ka side-by-side comparison yahan hai — fees, scholarships, entrance exams, deadlines, flagship courses aur placements ke hisaab se:${feeTakeaway}${extLine}`,
    hi: `${names} की विस्तृत तुलना नीचे दी गई है — फीस, स्कॉलरशिप, प्रवेश परीक्षा, अंतिम तिथियाँ, प्रमुख पाठ्यक्रम और प्लेसमेंट के आधार पर:${feeTakeaway}${extLine}`
  });
}

function handleCategoryQuery(message, lang) {
  const lower = message.toLowerCase();
  let filtered = [...UNIVERSITIES];
  let titleEn = '';
  let titleHinglish = '';
  let titleHi = '';

  if (/(liberal arts|humanities|interdisciplinary|psychology|लिबरल आर्ट्स)/i.test(lower)) {
    filtered = filtered.filter((u) => u.streams.includes('Liberal Arts'));
    titleEn = 'Top Liberal Arts & Interdisciplinary Universities in India';
    titleHinglish = 'India ke Top Liberal Arts & Interdisciplinary Universities';
    titleHi = 'भारत के शीर्ष लिबरल आर्ट्स और बहु-विषयक विश्वविद्यालय';
  } else if (/(computer science|ai\b|coding|b\.?tech|engineering|stem|इंजीनियरिंग|कंप्यूटर)/i.test(lower)) {
    filtered = filtered.filter((u) => u.streams.includes('Computer Science & AI') || u.streams.includes('Engineering'));
    titleEn = 'Top Undergraduate Tech, CS & Engineering Universities';
    titleHinglish = 'Top B.Tech, Computer Science & AI Universities';
    titleHi = 'शीर्ष कंप्यूटर साइंस, AI और इंजीनियरिंग विश्वविद्यालय';
  } else if (/(bba|business|management|commerce|finance|entrepreneurship|बिज़नेस|कॉमर्स)/i.test(lower)) {
    filtered = filtered.filter((u) => u.streams.includes('Business & Management') || u.streams.includes('Finance'));
    titleEn = 'Top Undergraduate Business, Finance & Entrepreneurship Schools';
    titleHinglish = 'Top BBA, Finance & Entrepreneurship Colleges';
    titleHi = 'शीर्ष बिज़नेस (BBA), फाइनेंस और उद्यमिता कॉलेज';
  } else if (/(law|llb|clat|लॉ|कानून)/i.test(lower)) {
    filtered = filtered.filter((u) => u.streams.includes('Law'));
    titleEn = 'Top Undergraduate Law Programs in our Database';
    titleHinglish = 'Top Law (BA LLB / BBA LLB) Universities';
    titleHi = 'शीर्ष लॉ (BA LLB / BBA LLB) विश्वविद्यालय';
  } else if (/(design|b\.?des|creative|डिज़ाइन)/i.test(lower)) {
    filtered = filtered.filter((u) => u.streams.includes('Design'));
    titleEn = 'Top Design & Creative Undergraduate Programs';
    titleHinglish = 'Top B.Des aur Design Universities';
    titleHi = 'शीर्ष डिज़ाइन (B.Des) विश्वविद्यालय';
  } else if (/(scholarship|financial aid|affordable|budget|cheap|low fee|under 5|under 6|कम फीस|स्कॉलरशिप)/i.test(lower)) {
    filtered = filtered.filter((u) => u.aidGenerosity >= 4 || u.totalAnnualLakhs <= 6.0)
      .sort((a, b) => a.totalAnnualLakhs - b.totalAnnualLakhs);
    titleEn = 'Best Value & High Financial-Aid Universities in India';
    titleHinglish = 'Affordable & Best Financial Aid / Scholarship Universities';
    titleHi = 'किफायती और सर्वाधिक स्कॉलरशिप देने वाले शीर्ष विश्वविद्यालय';
  } else if (/\bsat\b/i.test(lower)) {
    filtered = filtered.filter((u) => u.entranceExams.some((e) => /sat/i.test(e)));
    titleEn = 'Top Indian Universities Accepting SAT Scores';
    titleHinglish = 'India ki Top Universities jo SAT Score Accept Karti Hain';
    titleHi = 'SAT स्कोर स्वीकार करने वाले भारत के शीर्ष विश्वविद्यालय';
  } else if (/(pune|bengaluru|bangalore|mumbai|delhi|ncr|hyderabad|chennai|पुणे|बेंगलुरु|मुंबई|दिल्ली|हैदराबाद)/i.test(lower)) {
    const cityTerm = lower.match(/(pune|bengaluru|bangalore|mumbai|delhi|ncr|hyderabad|chennai|पुणे|बेंगलुरु|मुंबई|दिल्ली|हैदराबाद)/i)?.[1] || '';
    const normMap = { bangalore: 'bengaluru', 'पुणे': 'pune', 'बेंगलुरु': 'bengaluru', 'मुंबई': 'mumbai', 'दिल्ली': 'delhi', 'हैदराबाद': 'hyderabad' };
    const normCity = normMap[cityTerm] || cityTerm;
    filtered = filtered.filter((u) => `${u.city} ${u.state}`.toLowerCase().includes(normCity));
    titleEn = `Top Universities in / near ${normCity.charAt(0).toUpperCase() + normCity.slice(1)}`;
    titleHinglish = `${normCity.charAt(0).toUpperCase() + normCity.slice(1)} ke paas Top Universities`;
    titleHi = `${normCity.charAt(0).toUpperCase() + normCity.slice(1)} क्षेत्र के शीर्ष विश्वविद्यालय`;
  } else {
    return null;
  }

  const top = filtered.slice(0, 5);
  if (!top.length) return null;

  const heading = t(lang, { en: titleEn, hinglish: titleHinglish, hi: titleHi });
  const bullets = top
    .map((u) => `- **${u.name}** (${u.city}) — ~₹${u.totalAnnualLakhs}L/yr total • ${u.entranceExams[0]} • ${u.singleApplyyReady ? 'Single Applyy Ready' : u.category}`)
    .join('\n');

  const followUp = t(lang, {
    en: `\n\nWant me to compare any 2 or 3 of these side-by-side (or compare with a school outside our 25-school list)?`,
    hinglish: `\n\nKya aap inmein se kisi 2–3 colleges ka side-by-side comparison dekhna chahte hain (ya kisi aur college ke saath compare karna hai)?`,
    hi: `\n\nक्या आप इनमें से किन्हीं 2–3 विश्वविद्यालयों की तुलना करना चाहते हैं (या किसी अन्य बाहरी कॉलेज से तुलना करना चाहते हैं)?`
  });

  return {
    reply: `**${heading}**\n\n${bullets}${followUp}`,
    comparison: top.length >= 2 ? top.slice(0, 3) : null,
    suggestedPrompts: [
      `Compare ${top[0].shortName} vs ${top[1]?.shortName || 'FLAME'}`,
      t(lang, { en: 'Recommend schools for my profile', hinglish: 'Meri profile ke hisaab se colleges suggest karo', hi: 'मेरी प्रोफाइल के अनुसार कॉलेज सुझाएं' })
    ]
  };
}

export async function processChatMessage({ message, preferredLang = 'auto', mode = 'chat', apiKey = '' }) {
  const cleanMsg = (message || '').trim();
  const lang = detectLanguage(cleanMsg, preferredLang);
  const effectiveKey = (apiKey || process.env.GEMINI_API_KEY || '').trim();
  const state = await loadState();

  // =========================================================================
  // 1. THOUGHT CAPTURE → ADD TO DRAFTS VAULT (Feature 1)
  // =========================================================================
  if (isThoughtCaptureIntent(cleanMsg, mode)) {
    let aiPolished = null;
    if (effectiveKey) {
      const langInstr = lang === 'hi' ? 'Write in refined Hindi (Devanagari).' : lang === 'hinglish' ? 'Write in polished English suitable for Indian college application essays.' : 'Write in authentic, polished English suitable for an Indian UG application essay (Ashoka/FLAME/Krea style).';
      aiPolished = await callGeminiOptional(
        `A high school student shared this raw thought/dictation for their Indian undergraduate college application: "${cleanMsg}". Remove any greetings or meta-commands ("hi", "save this for me"), fix any speech-to-text typos, and rewrite it into crisp, natural, authentic application-ready sentences preserving 100% of their real facts without adding cliché boilerplate intros/outros. ${langInstr} Return only the polished paragraph.`,
        effectiveKey,
        false
      );
    }

    const draft = buildDraftObject(cleanMsg, lang, aiPolished);
    await addDraft(draft);
    const secLabel = getSectionLabel(draft.suggestedSection, lang);

    const reply = t(lang, {
      en: `I've captured your thought and saved it to your **Single Applyy Drafts Vault**!\n\n- **Suggested Form Section:** ${secLabel}\n- **Draft Title:** ${draft.title}\n\nYou can plug this draft straight into **${secLabel}** (or any other form section) using the button below—and keep sharing raw thoughts anytime!`,
      hinglish: `Maine aapka thought capture karke **Single Applyy Drafts Vault** mein save kar diya hai!\n\n- **Suggested Form Section:** ${secLabel}\n- **Draft Title:** ${draft.title}\n\nAap neeche diye gaye **"Plug into Form"** button se ise seedha **${secLabel}** (ya kisi bhi form section) mein insert kar sakte hain. Jab bhi koi naya idea aaye, bas yahan likh dijiye!`,
      hi: `मैंने आपका विचार सहेजकर **Single Applyy ड्राफ्ट्स वॉल्ट** में जोड़ दिया है!\n\n- **सुझाया गया फॉर्म सेक्शन:** ${secLabel}\n- **ड्राफ्ट शीर्षक:** ${draft.title}\n\nआप नीचे दिए गए **"फॉर्म में जोड़ें"** बटन से इसे सीधे **${secLabel}** या किसी भी अन्य सेक्शन में डाल सकते हैं।`
    });

    return {
      lang,
      intent: 'thought_capture',
      reply,
      savedDraft: draft,
      suggestedPrompts: t(lang, {
        en: ['Save another extracurricular thought', 'Compare Ashoka vs FLAME', 'Recommend schools for my profile'],
        hinglish: ['Ek aur extracurricular thought save karo', 'Ashoka aur FLAME compare karo', 'Meri profile ke liye colleges batao'],
        hi: ['एक और गतिविधि ड्राफ्ट में सेव करें', 'अशोका और फ्लेम की तुलना करें', 'मेरी प्रोफाइल के आधार पर कॉलेज सुझाएं']
      })
    };
  }

  // =========================================================================
  // 2. DETECT SCHOOLS (IN-DATABASE + OUT-OF-DATABASE LIVE WEB LOOKUP)
  // =========================================================================
  const dbMatches = findUniversityMatches(cleanMsg);
  const externalNames = extractExternalSchoolNames(cleanMsg, dbMatches);

  let externalSchools = [];
  if (externalNames.length > 0) {
    externalSchools = await Promise.all(
      externalNames.map((name) => lookupExternalSchool(name, effectiveKey))
    );
  }

  const allMentionedSchools = [...dbMatches, ...externalSchools].slice(0, 4);

  // =========================================================================
  // 3. SCHOOL COMPARISON (Features 2 & 3 — works for DB & non-DB schools!)
  // =========================================================================
  if (isCompareIntent(cleanMsg, allMentionedSchools.length) && allMentionedSchools.length >= 2) {
    let reply = buildComparisonNarrative(allMentionedSchools, lang);

    if (effectiveKey) {
      const summaryData = allMentionedSchools.map((s) => ({
        name: s.name,
        city: s.city,
        fees: s.feesSummary,
        aid: s.financialAid,
        exams: s.entranceExams,
        outcomes: s.placementsAndOutcomes,
        external: !!s.isExternal
      }));
      const langLabel = lang === 'hi' ? 'Hindi (Devanagari)' : lang === 'hinglish' ? 'natural warm Hinglish (Roman Hindi + English)' : 'warm clear English';
      const aiComp = await callGeminiOptional(
        `You are Simple Applyy Buddy, a warm Indian undergraduate admissions counselor helping students and parents. Respond in ${langLabel}. User asked: "${cleanMsg}". Based on this verified & live-fetched data: ${JSON.stringify(summaryData)}, write a concise, practical 4-bullet comparative verdict for Indian students and their families (academic fit, ROI/scholarships, campus culture, who should pick which). Keep it under 150 words.`,
        effectiveKey,
        false
      );
      if (aiComp) reply = `${aiComp}\n\n${reply}`;
    }

    return {
      lang,
      intent: 'compare_schools',
      reply,
      comparison: allMentionedSchools,
      suggestedPrompts: t(lang, {
        en: [
          `Compare ${allMentionedSchools[0].shortName} vs Woxsen University`,
          'Which has better scholarships & financial aid?',
          'Recommend schools based on my resume'
        ],
        hinglish: [
          `${allMentionedSchools[0].shortName} aur Bennett University compare karo`,
          'Inmein se scholarship kisme zyada milti hai?',
          'Meri profile ke hisaab se best colleges batao'
        ],
        hi: [
          `${allMentionedSchools[0].shortName} और वूक्सन यूनिवर्सिटी की तुलना करें`,
          'इनमें सबसे अच्छी स्कॉलरशिप किसमें मिलती है?',
          'मेरी प्रोफाइल के अनुसार कॉलेज सुझाएं'
        ]
      })
    };
  }

  // =========================================================================
  // 4. SINGLE SCHOOL QUERY (DB OR EXTERNAL LIVE WEB LOOKUP)
  // =========================================================================
  if (allMentionedSchools.length === 1) {
    const uni = allMentionedSchools[0];
    const topic = detectTopicFocus(cleanMsg);
    const reply = formatSingleSchoolReply(uni, topic, lang);

    return {
      lang,
      intent: uni.isExternal ? 'external_school_query' : 'school_query',
      reply,
      schoolCard: uni,
      suggestedPrompts: t(lang, {
        en: [
          `Compare ${uni.shortName} vs ${uni.id === 'ashoka' ? 'FLAME' : 'Ashoka'}`,
          `What scholarships does ${uni.shortName} offer?`,
          `Compare ${uni.shortName} vs Bennett University`
        ],
        hinglish: [
          `${uni.shortName} aur ${uni.id === 'ashoka' ? 'FLAME' : 'Ashoka'} compare karo`,
          `${uni.shortName} mein financial aid kaise milta hai?`,
          `${uni.shortName} vs Woxsen University compare karo`
        ],
        hi: [
          `${uni.shortName} और ${uni.id === 'ashoka' ? 'फ्लेम' : 'अशोका'} की तुलना करें`,
          `${uni.shortName} में स्कॉलरशिप कैसे मिलती है?`,
          `${uni.shortName} की प्रवेश प्रक्रिया और अंतिम तिथि बताएं`
        ]
      })
    };
  }

  // =========================================================================
  // 5. PROFILE / RESUME RECOMMENDATION IN CHAT (Feature 4)
  // =========================================================================
  if (isRecommendIntent(cleanMsg)) {
    // Check if user also wrote profile info directly inside their chat message
    const inlineParsed = parseResumeText(cleanMsg);
    const hasInlineAcademics = Boolean(inlineParsed.grade12Percent || inlineParsed.entranceScores || cleanMsg.length > 90);
    let profileToUse = state.studentProfile;

    if (hasInlineAcademics) {
      profileToUse = await updateProfile({
        ...(inlineParsed.grade12Percent ? { grade12Percent: inlineParsed.grade12Percent } : {}),
        ...(inlineParsed.board ? { board: inlineParsed.board } : {}),
        ...(inlineParsed.stream && inlineParsed.stream !== 'Interdisciplinary' ? { stream: inlineParsed.stream } : {}),
        ...(inlineParsed.entranceScores ? { entranceScores: inlineParsed.entranceScores } : {}),
        ...(inlineParsed.interests.length ? { interests: inlineParsed.interests } : {}),
        ...(inlineParsed.extracurriculars.length ? { extracurriculars: [...new Set([...(state.studentProfile.extracurriculars || []), ...inlineParsed.extracurriculars])].slice(0, 6) } : {})
      });
    }

    const hasProfileData = Boolean(
      profileToUse.resumeRawText ||
      profileToUse.grade12Percent ||
      (profileToUse.interests && profileToUse.interests.length > 0)
    );

    if (!hasProfileData) {
      return {
        lang,
        intent: 'prompt_profile_upload',
        reply: t(lang, {
          en: `I'd love to recommend your personalized **Reach, Match, and Safety** schools! To tailor recommendations accurately, please either:\n\n1. **Upload your resume/CV** (PDF, DOCX, or TXT) using the **📎 Upload Resume** button below or in the **Profile & Fit** panel on the right, **OR**\n2. **Tell me right here** about your Class 12 marks/stream, favourite subjects/majors, extracurriculars, annual budget, and what matters most to your family (e.g., financial aid, placements, small seminar classes, or safe residential campus).`,
          hinglish: `Main aapke liye personalized **Reach, Match aur Safety** colleges recommend kar sakta hoon! Iske liye bas yeh karein:\n\n1. Neeche **📎 Upload Resume** button (ya right side ke **Profile & Fit** panel) se apna resume (PDF/DOCX/TXT) upload karein, **YA**\n2. Yahin chat mein apna **Class 12 %/stream, pasandida subjects, extracurriculars, annual budget** aur family priorities (jaise financial aid, placements, ya safe residential campus) bata dein!`,
          hi: `मैं आपके लिए व्यक्तिगत **Reach, Match और Safety** विश्वविद्यालयों की सूची तैयार कर सकता हूँ! कृपया इनमें से कोई एक करें:\n\n1. नीचे दिए गए **📎 Upload Resume** बटन (या दाईं ओर **Profile & Fit** पैनल) से अपना रिज्यूमे (PDF/DOCX/TXT) अपलोड करें, **या**\n2. यहीं चैट में अपने **कक्षा 12 के अंक/स्ट्रीम, पसंदीदा विषय, गतिविधियां, वार्षिक बजट** और परिवार की प्राथमिकताएँ बताएं।`
        }),
        openProfilePanel: true,
        suggestedPrompts: t(lang, {
          en: ['93% CBSE Commerce, Economics & Debate, budget 7L, need financial aid, love seminar classes'],
          hinglish: ['92% CBSE PCM, coding aur robotics pasand hai, budget 8L, scholarship chahiye'],
          hi: ['91% सीबीएसई कॉमर्स, इकोनॉमिक्स और डिबेट पसंद है, बजट 6 लाख, स्कॉलरशिप चाहिए']
        })
      };
    }

    const recs = recommendUniversities(
      profileToUse,
      { ...(profileToUse.qualitative || {}), notes: cleanMsg },
      lang
    );

    const summaryLine = t(lang, {
      en: `Based on your profile (**${profileToUse.board || 'High School'}**${profileToUse.grade12Percent ? ` • ${profileToUse.grade12Percent}%` : ''}${profileToUse.interests?.length ? ` • Interests: ${profileToUse.interests.join(', ')}` : ''}) and your qualitative preferences (Budget ~₹${profileToUse.qualitative?.budgetLakhs || 10}L/yr • Financial Aid: ${profileToUse.qualitative?.needFinancialAid || 'Important'}), here are your top **Reach / Match / Safety** recommendations:`,
      hinglish: `Aapki profile (**${profileToUse.board || 'High School'}**${profileToUse.grade12Percent ? ` • ${profileToUse.grade12Percent}%` : ''}${profileToUse.interests?.length ? ` • Interests: ${profileToUse.interests.join(', ')}` : ''}) aur qualitative preferences (Budget ~₹${profileToUse.qualitative?.budgetLakhs || 10}L/yr • Financial Aid: ${profileToUse.qualitative?.needFinancialAid || 'Important'}) ke hisaab se aapke best **Reach / Match / Safety** colleges yeh hain:`,
      hi: `आपकी प्रोफाइल (**${profileToUse.board || 'हाई स्कूल'}**${profileToUse.grade12Percent ? ` • ${profileToUse.grade12Percent}%` : ''}${profileToUse.interests?.length ? ` • रुचियाँ: ${profileToUse.interests.join(', ')}` : ''}) और प्राथमिकताओं (बजट ~₹${profileToUse.qualitative?.budgetLakhs || 10} लाख/वर्ष) के आधार पर आपके लिए सर्वश्रेष्ठ **Reach / Match / Safety** विश्वविद्यालय:`
    });

    return {
      lang,
      intent: 'recommendations',
      reply: summaryLine,
      recommendations: recs,
      suggestedPrompts: t(lang, {
        en: [`Compare ${recs[0].university.shortName} vs ${recs[1].university.shortName}`, 'Save a thought for my Personal Statement'],
        hinglish: [`${recs[0].university.shortName} aur ${recs[1].university.shortName} compare karo`, 'Personal Statement ke liye ek thought save karo'],
        hi: [`${recs[0].university.shortName} और ${recs[1].university.shortName} की तुलना करें`, 'पर्सनल स्टेटमेंट के लिए विचार ड्राफ्ट में सेव करें']
      })
    };
  }

  // =========================================================================
  // 6. CATEGORY / FILTERED DISCOVERY QUERIES (Liberal Arts, CS, Aid, City...)
  // =========================================================================
  const categoryResult = handleCategoryQuery(cleanMsg, lang);
  if (categoryResult) {
    return {
      lang,
      intent: 'category_discovery',
      ...categoryResult
    };
  }

  // =========================================================================
  // 7. OPTIONAL GEMINI AI GENERAL ADMISSIONS COUNSELING OR HELPFUL FALLBACK
  // =========================================================================
  if (effectiveKey) {
    const langLabel = lang === 'hi' ? 'Hindi (Devanagari)' : lang === 'hinglish' ? 'friendly natural Hinglish (Roman Hindi + English)' : 'warm clear English';
    const aiReply = await callGeminiOptional(
      `You are Simple Applyy Buddy, the official AI admissions companion for Single Applyy (https://www.singleapplyy.in/) helping Indian high school students and their parents with undergraduate university applications (like Ashoka, FLAME, Krea, Plaksha, JGU, Shiv Nadar, Azim Premji, BITS, Symbiosis, Christ, NMIMS, etc.). Reply in ${langLabel}. Keep it warm, practical, accurate, and concise (under 180 words). User question: "${cleanMsg}"`,
      effectiveKey,
      true
    );
    if (aiReply) {
      return {
        lang,
        intent: 'ai_counseling',
        reply: aiReply,
        suggestedPrompts: t(lang, {
          en: ['Compare Ashoka vs FLAME vs Krea', 'Save a thought to my Drafts Vault', 'Compare Plaksha vs Bennett University'],
          hinglish: ['Ashoka, FLAME aur Krea compare karo', 'Mera ek thought draft mein save karo', 'Plaksha vs Bennett University compare karo'],
          hi: ['अशोका, फ्लेम और क्रेया की तुलना करें', 'मेरा एक विचार ड्राफ्ट में सेव करें', 'प्लक्षा और बेनेट यूनिवर्सिटी की तुलना करें']
        })
      };
    }
  }

  // Warm multilingual guide response
  return {
    lang,
    intent: 'general_help',
    reply: t(lang, {
      en: `Namaste! I'm **Simple Applyy Buddy**, your admissions advisor for Indian undergraduate universities (in **English, Hinglish & हिन्दी**). Here is how I can help you and your family right now:\n\n1. **Capture Thoughts → Drafts Vault:** Tell me any life story, achievement, or essay idea (e.g., *"Save this thought: I built a solar water sensor for my science fair..."*) and I'll save & polish it so you can plug it into any Single Applyy form section in 1 click.\n2. **Compare 25 Top Indian Universities:** Ask about Ashoka, FLAME, Krea, Plaksha, JGU, Shiv Nadar, Azim Premji, BITS Pilani, IIIT-H, Symbiosis, Christ, NMIMS, Manipal, SRCC, St. Stephen's & more.\n3. **Compare ANY External School (Live Web):** Even if a college isn't in our 25-school list (like *Woxsen*, *Bennett*, *BML Munjal*, *Shoolini*, or *IIT Bombay*), ask me to compare it and I'll pull live public info & reviews!\n4. **Resume → Personalized Recommendations:** Upload your resume/CV + qualitative preferences to get **Reach, Match & Safety** schools tailored for you.`,
      hinglish: `Namaste! Main hoon **Simple Applyy Buddy** — students aur unke parents ke liye Indian UG admissions guide (**English, Hinglish aur हिन्दी** mein). Main aapki 4 tarah se madad kar sakta hoon:\n\n1. **Thoughts → Drafts Vault:** Apne essay ideas ya achievements share karein (jaise *"Draft mein save karo: Maine school mein robotics club shuru kiya..."*) — main use polish karke Drafts mein save kar doonga jise aap 1 click mein kisi bhi form section mein plug kar sakte hain.\n2. **25 Top Indian Colleges Compare Karein:** Ashoka, FLAME, Krea, Plaksha, JGU, Shiv Nadar, Azim Premji, BITS, Symbiosis, Christ, NMIMS, Manipal, SRCC wagairah ki fees, scholarships aur deadlines compare karein.\n3. **Database ke Bahar ke Colleges bhi Compare Karein:** Chahe *Woxsen*, *Bennett*, *Shoolini*, *BML Munjal* ya *IIT Bombay* ho — main live public websites aur reviews (Shiksha/Collegedunia) se compare karke dikhaunga!\n4. **Resume se School Recommendations:** Apna resume upload karein aur qualitative preferences chunein — main aapko **Reach, Match & Safety** colleges suggest karunga.`,
      hi: `नमस्ते! मैं **Simple Applyy Buddy** हूँ — भारतीय स्नातक (UG) विश्वविद्यालयों के लिए छात्रों और परिवारों का मार्गदर्शक (**English, Hinglish और हिन्दी** में)। मैं आपकी इन 4 तरीकों से मदद कर सकता हूँ:\n\n1. **विचार → ड्राफ्ट्स वॉल्ट:** अपने निबंध के विचार, उपलब्धियां या कहानी लिखें (जैसे *"ड्राफ्ट में सेव करें: मैंने अपने स्कूल में पर्यावरण क्लब शुरू किया..."*) — मैं इसे सहेजकर फॉर्म सेक्शन में जोड़ने के लिए तैयार कर दूँगा।\n2. **भारत के 25 शीर्ष विश्वविद्यालयों की तुलना:** अशोका, फ्लेम, क्रेया, प्लक्षा, जिंदल, शिव नादर, अज़ीम प्रेमजी, बिट्स पिलानी, सिम्बायोसिस, क्राइस्ट, एनएमआईएमएस आदि की तुलना करें।\n3. **डेटाबेस से बाहर के कॉलेजों की लाइव तुलना:** यदि कोई कॉलेज सूची में नहीं है (जैसे *Woxsen*, *Bennett*, *Shoolini*, *IIT Bombay*), तो मैं आधिकारिक वेबसाइट और पब्लिक रिव्यू (Shiksha, Collegedunia) से लाइव तुलना करूँगा।\n4. **रिज्यूमे से कॉलेज सुझाव:** अपना रिज्यूमे अपलोड करें और अपनी प्राथमिकताएँ चुनें — मैं आपके लिए **Reach, Match और Safety** कॉलेज सुझाऊँगा।`
    }),
    suggestedPrompts: t(lang, {
      en: [
        'Compare Ashoka vs FLAME vs Krea for Economics & Aid',
        'Compare Ashoka University vs Woxsen University',
        'Save this thought: I coached 20 junior students in parliamentary debate and won Best Speaker',
        'Recommend schools for my profile'
      ],
      hinglish: [
        'Ashoka aur FLAME ka fees aur scholarship compare karo',
        'Plaksha University aur Bennett University compare karo',
        'Draft mein save karo: Maine apne shehar mein weekend coding workshop chalayi 30 bachchon ke liye',
        'Meri profile ke hisaab se best colleges batao'
      ],
      hi: [
        'अशोका और फ्लेम यूनिवर्सिटी की फीस और स्कॉलरशिप की तुलना करें',
        'अशोका यूनिवर्सिटी और वूक्सन यूनिवर्सिटी की तुलना करें',
        'ड्राफ्ट में सेव करें: मैंने कक्षा 11 में ग्रामीण बच्चों के लिए गणित की कक्षाएं चलाईं',
        'मेरी प्रोफाइल के आधार पर कॉलेज सुझाएं'
      ]
    })
  };
}
