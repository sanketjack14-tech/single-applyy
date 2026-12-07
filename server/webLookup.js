const lookupCache = new Map();

const KNOWN_EXTERNAL_HINTS = {
  'woxsen': { name: 'Woxsen University', website: 'https://woxsen.edu.in', city: 'Hyderabad, Telangana' },
  'bennett': { name: 'Bennett University', website: 'https://www.bennett.edu.in', city: 'Greater Noida, UP' },
  'bml munjal': { name: 'BML Munjal University', website: 'https://www.bmu.edu.in', city: 'Gurugram, Haryana' },
  'shoolini': { name: 'Shoolini University', website: 'https://shooliniuniversity.com', city: 'Solan, Himachal Pradesh' },
  'sai university': { name: 'Sai University', website: 'https://saiuniversity.edu.in', city: 'Chennai, Tamil Nadu' },
  'rv university': { name: 'RV University', website: 'https://rvu.edu.in', city: 'Bengaluru, Karnataka' },
  'chanakya': { name: 'Chanakya University', website: 'https://chanakyauniversity.edu.in', city: 'Bengaluru, Karnataka' },
  'iit bombay': { name: 'IIT Bombay', website: 'https://www.iitb.ac.in', city: 'Mumbai, Maharashtra' },
  'iit delhi': { name: 'IIT Delhi', website: 'https://home.iitd.ac.in', city: 'New Delhi' },
  'iit madras': { name: 'IIT Madras', website: 'https://www.iitm.ac.in', city: 'Chennai, Tamil Nadu' },
  'nalsar': { name: 'NALSAR University of Law', website: 'https://www.nalsar.ac.in', city: 'Hyderabad, Telangana' },
  'nlsiu': { name: 'NLSIU Bengaluru', website: 'https://www.nls.ac.in', city: 'Bengaluru, Karnataka' },
  'iim indore': { name: 'IIM Indore (IPM)', website: 'https://www.iimidr.ac.in', city: 'Indore, MP' },
  'loyola': { name: 'Loyola College, Chennai', website: 'https://www.loyolacollege.edu', city: 'Chennai, Tamil Nadu' },
  'tiss': { name: 'Tata Institute of Social Sciences (TISS)', website: 'https://www.tiss.edu', city: 'Mumbai, Maharashtra' },
  'upes': { name: 'UPES Dehradun', website: 'https://www.upes.ac.in', city: 'Dehradun, Uttarakhand' },
  'mit wpu': { name: 'MIT World Peace University (MIT-WPU)', website: 'https://mitwpu.edu.in', city: 'Pune, Maharashtra' },
  'mit-wpu': { name: 'MIT World Peace University (MIT-WPU)', website: 'https://mitwpu.edu.in', city: 'Pune, Maharashtra' },
  'jain university': { name: 'JAIN (Deemed-to-be University)', website: 'https://www.jainuniversity.ac.in', city: 'Bengaluru, Karnataka' },
  'kiit': { name: 'KIIT University', website: 'https://kiit.ac.in', city: 'Bhubaneswar, Odisha' },
  'lpu': { name: 'Lovely Professional University (LPU)', website: 'https://www.lpu.in', city: 'Phagwara, Punjab' },
  'kjssc': { name: 'Somaiya Vidyavihar University', website: 'https://www.somaiya.edu', city: 'Mumbai, Maharashtra' },
  'somaiya': { name: 'Somaiya Vidyavihar University', website: 'https://www.somaiya.edu', city: 'Mumbai, Maharashtra' },
  'nid': { name: 'National Institute of Design (NID)', website: 'https://www.nid.edu', city: 'Ahmedabad, Gujarat' },
  'iisc': { name: 'Indian Institute of Science (IISc)', website: 'https://iisc.ac.in', city: 'Bengaluru, Karnataka' },
  'universal ai': { name: 'Universal AI University', website: 'https://www.universalai.in', city: 'Karjat (near Mumbai), Maharashtra' },
  'bower': { name: 'Bower School of Entrepreneurship', website: 'https://bowerschool.com', city: 'Hyderabad, Telangana' }
};

async function fetchWithTimeout(url, options = {}, timeoutMs = 2400) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': 'SingleApplyy-Admissions-Assistant/1.0 (+https://www.singleapplyy.in)',
        ...(options.headers || {})
      }
    });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWikipediaSummary(query) {
  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query + ' India university college')}&format=json&srlimit=3`;
    const searchRes = await fetchWithTimeout(searchUrl, {}, 2000);
    if (!searchRes.ok) return null;
    const searchData = await searchRes.json();
    const hits = searchData?.query?.search || [];
    if (!hits.length) return null;

    // Pick best matching title
    const qWords = query.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const best = hits.find((h) => qWords.some((w) => h.title.toLowerCase().includes(w))) || hits[0];
    const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(best.title)}`;
    const sumRes = await fetchWithTimeout(summaryUrl, {}, 2000);
    if (!sumRes.ok) return null;
    const sum = await sumRes.json();
    return {
      title: sum.title,
      extract: sum.extract || '',
      url: sum?.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(best.title)}`
    };
  } catch {
    return null;
  }
}

async function fetchDuckDuckGoSnippets(query) {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetchWithTimeout(url, {}, 2200);
    if (!res.ok) return [];
    const html = await res.text();
    const results = [];
    const blocks = html.split(/class="result__body"/g).slice(1, 7);
    for (const block of blocks) {
      const titleMatch = block.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      const snippetMatch = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>|class="result__snippet"[^>]*>([\s\S]*?)<\/div>/i);
      if (titleMatch) {
        let href = titleMatch[1];
        const uddg = href.match(/uddg=([^&]+)/);
        if (uddg) href = decodeURIComponent(uddg[1]);
        const title = titleMatch[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        const snippet = (snippetMatch?.[1] || snippetMatch?.[2] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        if (href.startsWith('http')) {
          results.push({ title, url: href, snippet });
        }
      }
    }
    return results;
  } catch {
    return [];
  }
}

async function fetchOfficialMeta(url) {
  if (!url) return null;
  try {
    const res = await fetchWithTimeout(url, {}, 2000);
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 30000);
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim();
    const desc = (
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i)?.[1] ||
      ''
    ).replace(/\s+/g, ' ').trim();
    return { title, description: desc };
  } catch {
    return null;
  }
}

async function lookupWithGeminiGrounding(schoolName, apiKey) {
  if (!apiKey) return null;
  try {
    const prompt = `Provide accurate, concise undergraduate admissions facts for "${schoolName}" (in India) using its official website and public review platforms (Shiksha, Collegedunia, NIRF, Careers360). Return strict JSON only with keys:
{
  "name": "Official full name",
  "city": "City, State",
  "category": "Institution type",
  "website": "Official website URL",
  "feesSummary": "Approx annual UG tuition & hostel fees in INR",
  "financialAid": "Scholarships / financial aid summary",
  "entranceExams": ["Exam 1", "Exam 2"],
  "deadlines": "Typical UG admission cycle/deadlines",
  "flagshipPrograms": ["Program 1", "Program 2", "Program 3"],
  "placementsAndOutcomes": "Average package / outcomes summary from public data",
  "reviewConsensus": "Balanced student & family review consensus from Shiksha/Collegedunia/public forums (pros & cons)",
  "campusVibe": "Short campus & student life summary",
  "selectivity": "Highly Selective | Selective | Moderately Selective"
}`;

    const res = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: {
            thinkingConfig: { thinkingBudget: 0 },
            temperature: 0.2,
            maxOutputTokens: 700
          }
        })
      },
      7500
    );
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n') || '';
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]);
    const groundingChunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const sources = groundingChunks
      .filter((c) => c?.web?.uri)
      .slice(0, 5)
      .map((c) => ({ label: c.web.title || new URL(c.web.uri).hostname, url: c.web.uri }));
    return { ...parsed, sources, sourceType: 'Live Gemini Web Grounding + Public Reviews' };
  } catch {
    return null;
  }
}

function extractFeesFromText(text) {
  const matches = text.match(/(?:₹|Rs\.?|INR)\s?[\d,.]+\s*(?:Lakh|Lakhs|L|Crore|per\s*(?:annum|year|semester)|\/yr)?/gi);
  if (matches && matches.length) {
    return [...new Set(matches)].slice(0, 3).join(' • ') + ' (from public web listings — confirm on official portal)';
  }
  return 'Refer to official admissions fee schedule (public estimates vary by UG program).';
}

function extractExamsFromText(text) {
  const known = ['JEE Main', 'JEE Advanced', 'CUET', 'SAT', 'ACT', 'CLAT', 'IPMAT', 'LSAT', 'UCEED', 'NID DAT', 'NIFT', 'BITSAT', 'MET', 'VITEEE', 'SET', 'NPAT', 'CAT', 'UGEE', 'WAT', 'Personal Interview'];
  const found = known.filter((exam) => new RegExp(`\\b${exam.replace(/\s+/g, '\\s+')}\\b`, 'i').test(text));
  return found.length ? found.slice(0, 5) : ['University Entrance / Holistic Application + Interview (verify on official website)'];
}

function extractRatingFromText(text) {
  const m = text.match(/([34]\.\d)\s*(?:\/\s*5|out of 5|★|stars?)/i);
  return m ? `${m[1]}/5 across public student review listings` : null;
}

export async function lookupExternalSchool(rawName, apiKey = '') {
  const cleanName = (rawName || '').trim().replace(/[?!.,]+$/, '');
  const cacheKey = `${cleanName.toLowerCase()}::${apiKey ? 'ai' : 'web'}`;
  if (lookupCache.has(cacheKey)) {
    return lookupCache.get(cacheKey);
  }

  // 1. Try Gemini Search Grounding if API key is provided
  if (apiKey) {
    const geminiResult = await lookupWithGeminiGrounding(cleanName, apiKey);
    if (geminiResult) {
      const normalized = {
        id: `ext-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        isExternal: true,
        sourceBadge: 'Live Web + Review Platforms',
        name: geminiResult.name || cleanName,
        shortName: geminiResult.name || cleanName,
        city: geminiResult.city || 'India',
        category: geminiResult.category || 'External Indian Institution (Live Lookup)',
        website: geminiResult.website || `https://www.google.com/search?q=${encodeURIComponent(cleanName + ' official website')}`,
        feesSummary: geminiResult.feesSummary || 'Check official website',
        financialAid: geminiResult.financialAid || 'Merit & need-based scholarships vary; verify on official site.',
        entranceExams: Array.isArray(geminiResult.entranceExams) ? geminiResult.entranceExams : ['See official admissions criteria'],
        deadlines: geminiResult.deadlines || 'Check official UG admissions calendar',
        flagshipPrograms: Array.isArray(geminiResult.flagshipPrograms) ? geminiResult.flagshipPrograms : ['Undergraduate Programs'],
        placementsAndOutcomes: geminiResult.placementsAndOutcomes || 'Public placement data available on official reports & Shiksha/Collegedunia.',
        campusVibe: geminiResult.campusVibe || geminiResult.reviewConsensus || 'Synthesized from public web & review sources.',
        reviewConsensus: geminiResult.reviewConsensus || '',
        selectivity: geminiResult.selectivity || 'Selective',
        sources: geminiResult.sources?.length ? geminiResult.sources : [
          { label: 'Official Search', url: `https://www.google.com/search?q=${encodeURIComponent(cleanName + ' official website')}` },
          { label: 'Shiksha Reviews', url: `https://www.shiksha.com/search?q=${encodeURIComponent(cleanName)}` },
          { label: 'Collegedunia', url: `https://collegedunia.com/search?q=${encodeURIComponent(cleanName)}` }
        ]
      };
      lookupCache.set(cacheKey, normalized);
      return normalized;
    }
  }

  // 2. Live Multi-Source Public Web Lookup — run ALL sources in parallel with strict 2.2s cap
  const hintKey = Object.keys(KNOWN_EXTERNAL_HINTS).find((k) => cleanName.toLowerCase().includes(k));
  const hint = hintKey ? KNOWN_EXTERNAL_HINTS[hintKey] : null;
  const searchName = hint ? hint.name : cleanName;

  const [wiki, webGeneral, webReviews, hintOfficialMeta] = await Promise.all([
    fetchWikipediaSummary(searchName),
    fetchDuckDuckGoSnippets(`${searchName} undergraduate fees admissions`),
    fetchDuckDuckGoSnippets(`${searchName} reviews placements shiksha collegedunia`),
    hint?.website ? fetchOfficialMeta(hint.website) : Promise.resolve(null)
  ]);

  const officialHit = webGeneral.find(
    (r) => /\.(edu\.in|ac\.in|edu|in|org|com)/i.test(r.url) && !/(shiksha|collegedunia|careers360|wikipedia|youtube|instagram|linkedin|quora|reddit)/i.test(r.url)
  );
  const website = hint?.website || officialHit?.url || `https://www.google.com/search?q=${encodeURIComponent(searchName + ' official website')}`;
  const officialMeta = hintOfficialMeta || (officialHit?.url ? await fetchOfficialMeta(officialHit.url) : null);

  const combinedText = [
    wiki?.extract || '',
    officialMeta?.title || '',
    officialMeta?.description || '',
    ...webGeneral.map((r) => `${r.title} ${r.snippet}`),
    ...webReviews.map((r) => `${r.title} ${r.snippet}`)
  ].join(' ');

  const rating = extractRatingFromText(combinedText);
  const reviewSnippets = webReviews
    .filter((r) => /(shiksha|collegedunia|careers360|nirf|reddit|quora|ambitionbox)/i.test(r.url))
    .slice(0, 3);

  const cityMatch = combinedText.match(/\bin\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?,\s*(?:Maharashtra|Karnataka|Tamil Nadu|Telangana|Haryana|Uttar Pradesh|Delhi|Gujarat|Punjab|Rajasthan|West Bengal|Kerala|Odisha|Himachal Pradesh|Uttarakhand|Madhya Pradesh|Andhra Pradesh|Goa))/);

  const sources = [];
  if (hint?.website || officialHit?.url) {
    sources.push({ label: 'Official Website', url: hint?.website || officialHit.url });
  }
  if (wiki?.url) {
    sources.push({ label: 'Wikipedia', url: wiki.url });
  }
  for (const r of reviewSnippets) {
    try {
      const host = new URL(r.url).hostname.replace(/^www\./, '');
      sources.push({ label: `${host} Reviews`, url: r.url });
    } catch {
      // skip invalid URL
    }
  }
  if (sources.length < 3) {
    sources.push({ label: 'Shiksha Reviews', url: `https://www.shiksha.com/search?q=${encodeURIComponent(searchName)}` });
    sources.push({ label: 'Collegedunia', url: `https://collegedunia.com/search?q=${encodeURIComponent(searchName)}` });
  }

  const overviewText = wiki?.extract
    || officialMeta?.description
    || webGeneral[0]?.snippet
    || `${searchName} is an Indian higher education institution looked up via public web & review sources.`;

  const reviewSummary = reviewSnippets.length
    ? `${rating ? `Public rating: ${rating}. ` : ''}${reviewSnippets.map((r) => r.snippet).filter(Boolean).slice(0, 2).join(' ')}`
    : `${rating ? `Public rating: ${rating}. ` : ''}Student & family reviews can be inspected directly via Shiksha, Collegedunia, and NIRF links attached below.`;

  const result = {
    id: `ext-${searchName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    isExternal: true,
    sourceBadge: (wiki || webGeneral.length || officialMeta) ? 'Live Public Web & Reviews' : 'Public Reference Lookup',
    name: wiki?.title && wiki.title.toLowerCase().includes(searchName.toLowerCase().split(' ')[0]) ? wiki.title : searchName,
    shortName: searchName,
    city: hint?.city || cityMatch?.[1] || 'India (see official site)',
    category: 'External Institution (Not in 25-School DB — Live Public Lookup)',
    website,
    feesSummary: extractFeesFromText(combinedText),
    financialAid: /scholarship|financial aid|waiver/i.test(combinedText)
      ? 'Merit & need-based scholarships mentioned across public listings; verify exact slabs on official admissions portal.'
      : 'Check official admissions portal for merit/need scholarship slabs.',
    entranceExams: extractExamsFromText(combinedText),
    deadlines: 'Verify active 2026–27 / 2027–28 UG admission deadlines on official admissions portal.',
    flagshipPrograms: ['Undergraduate Programs (BA / BSc / BBA / B.Tech / Law — see official website)'],
    placementsAndOutcomes: reviewSnippets[0]?.snippet || overviewText.slice(0, 240),
    campusVibe: overviewText.slice(0, 320),
    reviewConsensus: reviewSummary.slice(0, 380),
    selectivity: 'Varies by program (public data)',
    sources: sources.slice(0, 5)
  };

  lookupCache.set(cacheKey, result);
  return result;
}

const NON_SCHOOL_TERMS = /\b(profile|qualitative|preferences|recommend|suggest|shortlist|fees|fee|hostel|scholarship|scholarships|financial aid|aid|placements|placement|deadlines|deadline|admissions|admission|economics|computer science|engineering|business|bba|btech|b\.tech|law|design|liberal arts|public info|reviews|website|indian schools|indian universities|top universities|best colleges|my profile|resume|budget|draft|thought|thoughts|hindi|english|hinglish|compare|vs|versus)\b/i;

/**
 * Extracts names of schools mentioned in user text that are NOT in our 25-school database.
 * Strictly avoids false positives on subjects, topics, or casual "and" phrases.
 */
export function extractExternalSchoolNames(message, dbMatches = []) {
  const found = [];
  const lower = (message || '').toLowerCase();
  const dbAliases = new Set(dbMatches.flatMap((u) => [u.name.toLowerCase(), u.shortName.toLowerCase(), ...u.aliases.map((a) => a.toLowerCase())]));

  // 1. Check known external university hints first (instant, zero false positives)
  for (const [key, info] of Object.entries(KNOWN_EXTERNAL_HINTS)) {
    const regex = key.length <= 4 ? new RegExp(`\\b${key}\\b`, 'i') : new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    if (regex.test(lower) && !dbAliases.has(key)) {
      if (!found.some((f) => f.toLowerCase() === info.name.toLowerCase())) {
        found.push(info.name);
      }
    }
  }

  // 2. Explicit institution suffix pattern: "<Proper Name> University/College/Institute/School"
  const instRegex = /\b([A-Z][A-Za-z.&'-]+(?:\s+[A-Z][A-Za-z.&'-]+){0,3}\s+(?:University|College|Institute|School|IIT|IIM|NIT|IIIT))\b/g;
  let match;
  while ((match = instRegex.exec(message)) !== null) {
    const candidate = match[1].trim();
    const candLower = candidate.toLowerCase();
    const isInDb = dbMatches.some(
      (u) => u.name.toLowerCase().includes(candLower) || candLower.includes(u.shortName.toLowerCase()) || u.aliases.some((a) => candLower.includes(a.toLowerCase()))
    );
    const isGeneric = /^(private university|new-age university|indian university|top university|any university|my school|high school|undergraduate school|liberal arts college|external school)$/i.test(candLower);
    if (!isInDb && !isGeneric && !found.some((f) => f.toLowerCase().includes(candLower) || candLower.includes(f.toLowerCase()))) {
      found.push(candidate);
    }
  }

  // 3. Explicit "X vs Y" / "X versus Y" comparison (strictly vs/versus/v/s — NEVER casual "and"!)
  const vsRegex = /(?:compare\s+)?([A-Za-z][A-Za-z0-9.&'\-\s]{2,32}?)\s+(?:vs\.?|versus|v\/s|बनाम)\s+([A-Za-z][A-Za-z0-9.&'\-\s]{2,32}?)(?:\s+(?:compare|for|in|fees|ka|ki|ke|mein|me|using|with|on|about)|\?|!|,|$)/gi;
  let vsMatch;
  while ((vsMatch = vsRegex.exec(message)) !== null) {
    for (const rawPart of [vsMatch[1], vsMatch[2]]) {
      const part = rawPart
        .replace(/^(please|can you|could you|help me|compare|between|tell me about|what about)\s+/i, '')
        .trim();
      if (part.length < 3 || part.length > 38) continue;
      if (NON_SCHOOL_TERMS.test(part)) continue;
      const pLower = part.toLowerCase();
      const isInDb = dbMatches.some(
        (u) => u.aliases.some((a) => pLower.includes(a.toLowerCase()) || a.toLowerCase().includes(pLower))
      );
      if (!isInDb && !found.some((f) => f.toLowerCase().includes(pLower) || pLower.includes(f.toLowerCase()))) {
        if (/(university|college|institute|school|iit|iim|nit|iiit|nls|nalsar|tiss|nid|nift|upes|lpu|kiit|woxsen|bennett|shoolini|bml|rvu|somaiya|loyola|jain|chanakya|sai|mit)/i.test(part)) {
          found.push(part);
        }
      }
    }
  }

  return found.slice(0, 3);
}
