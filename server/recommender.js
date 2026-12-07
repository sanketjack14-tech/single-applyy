import { UNIVERSITIES } from '../data/universities.js';

/**
 * Recommends Indian UG universities based on BOTH quantitative profile/resume data
 * and qualitative family/student preferences (budget, financial aid, learning style,
 * campus vibe, region, family priorities, and free-text qualitative notes).
 */
export function recommendUniversities(profile = {}, qualitative = {}, lang = 'en') {
  const interests = Array.isArray(profile.interests) ? profile.interests : [];
  const grade = parseFloat(profile.grade12Percent) || 84;
  const scoresText = (profile.entranceScores || '').toLowerCase();
  const rawText = `${profile.resumeRawText || ''} ${qualitative.notes || ''}`.toLowerCase();
  const ecCount = (profile.extracurriculars || []).length;
  const awardCount = (profile.awards || []).length;

  const budgetLakhs = parseFloat(qualitative.budgetLakhs) || 10;
  const needAid = qualitative.needFinancialAid || 'important'; // 'essential' | 'important' | 'flexible'
  const learningStyle = qualitative.learningStyle || 'interdisciplinary'; // 'interdisciplinary' | 'stem-builder' | 'business-founder' | 'exam-merit' | 'creative-design'
  const preferredRegion = qualitative.preferredRegion || 'Any'; // 'Any' | 'North' | 'West' | 'South'
  const campusVibe = qualitative.campusVibe || 'residential'; // 'residential' | 'metro' | 'small-close-knit' | 'large-vibrant'
  const familyPriority = qualitative.familyPriority || 'balanced'; // 'roi' | 'global' | 'safety-residential' | 'placements' | 'balanced'

  // Extract extra qualitative hints from free-text notes
  const wantsAidFromNotes = /(scholarship|financial aid|affordable|budget|low fee|कम फीस|स्कॉलरशिप)/i.test(rawText);
  const wantsResearch = /(research|phd|grad school|ivy|oxbridge|academic|रिसर्च)/i.test(rawText);
  const wantsStartup = /(startup|entrepreneur|founder|venture|business|स्टार्टअप)/i.test(rawText);
  const wantsSmallClass = /(small class|mentorship|discussion|seminar|holistic|liberal)/i.test(rawText);
  const hasHighSAT = /sat\s*(14\d\d|15\d\d|1600)/i.test(scoresText);
  const hasHighJEE = /jee\s*(?:main\s*)?(9[5-9]|99)/i.test(scoresText);

  const scored = UNIVERSITIES.map((uni) => {
    let score = 38; // Base compatibility
    const reasonsEn = [];
    const reasonsHi = [];
    const reasonsHinglish = [];

    // 1. Academic / Major Alignment (up to 32 pts)
    const matchedStreams = interests.filter((i) => uni.streams.includes(i));
    if (matchedStreams.length > 0) {
      const pts = Math.min(32, 16 + (matchedStreams.length - 1) * 8);
      score += pts;
      const topStreams = matchedStreams.slice(0, 2).join(' & ');
      reasonsEn.push(`Strong match for your interest in ${topStreams}`);
      reasonsHinglish.push(`Aapke ${topStreams} interest ke liye strong academic fit hai`);
      reasonsHi.push(`${topStreams} में आपकी रुचि के लिए बेहतरीन शैक्षणिक विकल्प`);
    } else if (profile.stream && profile.stream.includes('Science') && (uni.streams.includes('Engineering') || uni.streams.includes('Computer Science & AI'))) {
      score += 14;
    } else if (profile.stream === 'Commerce' && (uni.streams.includes('Business & Management') || uni.streams.includes('Finance') || uni.streams.includes('Economics'))) {
      score += 14;
    }

    // 2. Qualitative Learning Style Fit (up to 18 pts)
    if (learningStyle === 'interdisciplinary' && uni.qualitativeTags.includes('liberal-arts')) {
      score += 16;
      reasonsEn.push('Matches your preference for interdisciplinary / liberal education');
      reasonsHinglish.push('Interdisciplinary aur liberal learning style se match karta hai');
      reasonsHi.push('आपकी बहु-विषयक (interdisciplinary) पढ़ाई की पसंद से मेल खाता है');
    } else if (learningStyle === 'stem-builder' && (uni.category.includes('Tech') || uni.streams.includes('Computer Science & AI'))) {
      score += 16;
      reasonsEn.push('Hands-on STEM & computing ecosystem built for builders');
      reasonsHinglish.push('Hands-on tech, coding aur STEM builders ke liye zabardast hai');
      reasonsHi.push('प्रैक्टिकल STEM और टेक्नोलॉजी बिल्डर्स के लिए उत्कृष्ट वातावरण');
    } else if (learningStyle === 'business-founder' && (uni.qualitativeTags.includes('entrepreneurship') || uni.streams.includes('Business & Management'))) {
      score += 16;
      reasonsEn.push('Strong entrepreneurship, business & founder ecosystem');
      reasonsHinglish.push('Business, management aur startup exposure kaafi strong hai');
      reasonsHi.push('बिज़नेस, प्रबंधन और स्टार्टअप इकोसिस्टम के लिए उत्तम');
    } else if (learningStyle === 'creative-design' && (uni.streams.includes('Design') || uni.streams.includes('Media & Comm'))) {
      score += 16;
      reasonsEn.push('Offers studio-driven Design, Media & creative tracks');
      reasonsHinglish.push('Design, Media aur creative majors ke liye top option hai');
      reasonsHi.push('डिज़ाइन, मीडिया और रचनात्मक पाठ्यक्रमों के लिए बेहतरीन');
    } else if (learningStyle === 'exam-merit' && (uni.qualitativeTags.includes('strong-placements') || uni.category.includes('Legacy') || uni.category.includes('Premier Tech'))) {
      score += 15;
    }

    // 3. Budget & Financial Aid Fit (up to 18 pts)
    const effectiveCost = uni.totalAnnualLakhs;
    if (effectiveCost <= budgetLakhs) {
      score += 14;
      if (effectiveCost <= 4.5) {
        reasonsEn.push(`High value-for-money (~₹${effectiveCost}L/yr total)`);
        reasonsHinglish.push(`Budget-friendly aur high ROI hai (~₹${effectiveCost}L/yr)`);
        reasonsHi.push(`किफायती फीस और बेहतरीन ROI (~₹${effectiveCost} लाख/वर्ष)`);
      }
    } else if ((needAid === 'essential' || needAid === 'important' || wantsAidFromNotes) && uni.aidGenerosity >= 4) {
      score += 11;
      reasonsEn.push(`Generous need-based/merit financial aid offsets the ₹${effectiveCost}L/yr sticker fee`);
      reasonsHinglish.push(`Sticker fee ₹${effectiveCost}L/yr hai, par generous need-based financial aid milta hai`);
      reasonsHi.push(`फीस ₹${effectiveCost} लाख/वर्ष है, लेकिन यहाँ उदार स्कॉलरशिप/वित्तीय सहायता उपलब्ध है`);
    } else if (effectiveCost > budgetLakhs + 4) {
      score -= 10;
    }

    // 4. Campus Vibe & Region (up to 12 pts)
    if (preferredRegion !== 'Any' && uni.region.toLowerCase() === preferredRegion.toLowerCase()) {
      score += 7;
    }
    if (campusVibe === 'residential' && uni.qualitativeTags.includes('residential-campus')) {
      score += 6;
    } else if (campusVibe === 'metro' && uni.qualitativeTags.includes('metro-city')) {
      score += 7;
    } else if (campusVibe === 'small-close-knit' && uni.qualitativeTags.includes('small-class-size')) {
      score += 8;
    }

    // 5. Family Priority & Free-Text Qualitative Signals (up to 12 pts)
    if (familyPriority === 'roi' && uni.qualitativeTags.includes('value-for-money')) score += 9;
    if (familyPriority === 'placements' && uni.qualitativeTags.includes('strong-placements')) score += 9;
    if (familyPriority === 'global' && uni.qualitativeTags.includes('global-exposure')) score += 9;
    if (familyPriority === 'safety-residential' && uni.qualitativeTags.includes('residential-campus')) score += 8;
    if (wantsResearch && uni.qualitativeTags.includes('research-heavy')) score += 6;
    if (wantsStartup && uni.qualitativeTags.includes('entrepreneurship')) score += 6;
    if (wantsSmallClass && uni.qualitativeTags.includes('small-class-size')) score += 6;

    // 6. Holistic Extracurricular Bonus for holistic universities
    const holisticStrength = ecCount + awardCount;
    if (holisticStrength >= 3 && uni.qualitativeTags.includes('holistic-admissions')) {
      score += 6;
      reasonsEn.push('Holistic admissions will reward your strong extracurriculars & initiatives');
      reasonsHinglish.push('Aapke extracurriculars aur leadership holistic admissions mein strong advantage denge');
      reasonsHi.push('आपकी अतिरिक्त गतिविधियां और नेतृत्व क्षमता इसके समग्र (holistic) प्रवेश में बड़ा फायदा देंगी');
    }

    // Single Applyy Ready small tie-breaker
    if (uni.singleApplyyReady) score += 2;

    // Base score + weighted normalization for natural differentiation (no bunching at 98%)
    const normalized = Math.round(44 + (score - 38) * 0.62);
    const matchPercent = Math.max(54, Math.min(97, normalized));

    // Compute Reach / Match / Safety tier based on student's academic + holistic strength vs selectivity
    const effectiveAcademic = grade + (hasHighSAT ? 3 : 0) + (hasHighJEE ? 4 : 0) + Math.min(3, holisticStrength * 0.6);
    let tier = 'Match';
    if (uni.selectivityScore === 5 && effectiveAcademic < 98.5) {
      tier = 'Reach';
    } else if (uni.selectivityScore >= 4 && effectiveAcademic < uni.minBoardPercent + 6) {
      tier = 'Reach';
    } else if (uni.selectivityScore <= 3 && effectiveAcademic >= uni.minBoardPercent + 8) {
      tier = 'Safety';
    } else if (uni.selectivityScore <= 2) {
      tier = 'Safety';
    }

    const reasonList = lang === 'hi' ? reasonsHi : lang === 'hinglish' ? reasonsHinglish : reasonsEn;
    if (!reasonList.length) {
      reasonList.push(
        lang === 'hi'
          ? uni.studentAndFamilyHighlights
          : lang === 'hinglish'
            ? `${uni.category} ke liye accha option — ${uni.campusVibe}`
            : uni.studentAndFamilyHighlights
      );
    }

    return {
      university: uni,
      matchPercent,
      tier,
      reasons: reasonList.slice(0, 3)
    };
  });

  scored.sort((a, b) => b.matchPercent - a.matchPercent);

  // Pick a balanced curated list (ideally 2 Reach, 3 Match, 2 Safety if available, top 6 total)
  const reach = scored.filter((s) => s.tier === 'Reach').slice(0, 2);
  const match = scored.filter((s) => s.tier === 'Match').slice(0, 3);
  const safety = scored.filter((s) => s.tier === 'Safety').slice(0, 2);

  const pickedIds = new Set([...reach, ...match, ...safety].map((x) => x.university.id));
  const combined = [...reach, ...match, ...safety];
  for (const item of scored) {
    if (combined.length >= 6) break;
    if (!pickedIds.has(item.university.id)) {
      combined.push(item);
      pickedIds.add(item.university.id);
    }
  }
  combined.sort((a, b) => b.matchPercent - a.matchPercent);

  return combined.slice(0, 6);
}
