import mammoth from 'mammoth';

export async function extractTextFromFile(file) {
  if (!file || !file.buffer) return '';
  const name = (file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();

  if (name.endsWith('.pdf') || mime.includes('pdf')) {
    // Dynamically import pdf-parse to avoid pdf-parse's debug file read quirk on module init
    const pdfParseModule = await import('pdf-parse/lib/pdf-parse.js');
    const pdfParse = pdfParseModule.default || pdfParseModule;
    const parsed = await pdfParse(file.buffer);
    return (parsed?.text || '').trim();
  }

  if (name.endsWith('.docx') || mime.includes('wordprocessingml')) {
    const result = await mammoth.extractRawText({ buffer: file.buffer });
    return (result?.value || '').trim();
  }

  // Plain text / markdown / csv / json fallback
  return file.buffer.toString('utf-8').trim();
}

const STREAM_SIGNALS = {
  'Computer Science & AI': ['python', 'java', 'javascript', 'react', 'machine learning', 'deep learning', 'ai', 'artificial intelligence', 'coding', 'hackathon', 'github', 'algorithm', 'data science', 'computer science', 'software', 'robotics', 'app development', 'sql', 'c++'],
  'Engineering': ['engineering', 'jee', 'physics', 'chemistry', 'mechanics', 'arduino', 'iot', 'electronics', 'cad', 'robotics', 'hardware', 'stem', 'bitsat', 'pcm'],
  'Economics': ['economics', 'econometrics', 'macroeconomics', 'microeconomics', 'policy', 'gdp', 'development', 'statistics', 'economic', 'research paper'],
  'Business & Management': ['business', 'startup', 'entrepreneurship', 'marketing', 'management', 'bba', 'e-cell', 'business plan', 'pitch', 'case competition', 'operations', 'commerce', 'accounts', 'accountancy', 'strategy'],
  'Finance': ['finance', 'investing', 'stock market', 'equity', 'accounting', 'financial', 'trading', 'valuation', 'chartered', 'ca foundation', 'economics & finance', 'fintech'],
  'Liberal Arts': ['liberal arts', 'humanities', 'psychology', 'sociology', 'philosophy', 'history', 'literature', 'creative writing', 'editorial', 'magazine', 'theatre', 'mun', 'model united nations', 'debate', 'interdisciplinary'],
  'Law': ['law', 'clat', 'lsat', 'moot court', 'legal', 'constitution', 'human rights', 'advocacy', 'debate', 'parliamentary'],
  'Design': ['design', 'figma', 'ui/ux', 'photoshop', 'illustrator', 'sketching', 'architecture', 'fashion', 'product design', 'portfolio', 'uceed', 'nid', 'visual arts', 'graphic'],
  'Sciences': ['biology', 'biotechnology', 'chemistry', 'physics', 'mathematics', 'olympiad', 'laboratory', 'genetics', 'environmental', 'sustainability', 'research'],
  'Media & Comm': ['journalism', 'media', 'film', 'photography', 'podcast', 'content creation', 'communication', 'public relations', 'advertising', 'blog'],
  'Public Policy': ['public policy', 'ngo', 'governance', 'social impact', 'climate', 'civic', 'volunteer', 'united nations', 'international relations', 'diplomacy']
};

export function parseResumeText(rawText = '') {
  const text = (rawText || '').replace(/\r\n/g, '\n').trim();
  const lower = text.toLowerCase();
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  // Name guess: first short non-email, non-header line
  let fullName = '';
  for (const line of lines.slice(0, 4)) {
    if (line.length >= 3 && line.length <= 48 && !/@|http|resume|curriculum vitae|\d{5}/i.test(line)) {
      fullName = line.replace(/^[#*\-\s]+/, '').trim();
      break;
    }
  }

  // Email
  const email = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)?.[0] || '';

  // Education Board
  let board = 'CBSE';
  if (/\b(ib\s*diploma|international baccalaureate|ibdp|\bib\b\s*(?:predicted|score|3[0-9]|4[0-5]))/i.test(text)) {
    board = 'IB Diploma';
  } else if (/\b(igcse|cambridge|a-?levels?|caie)\b/i.test(text)) {
    board = 'Cambridge / A-Levels';
  } else if (/\b(isc|icse|cisce)\b/i.test(text)) {
    board = 'ISC / ICSE';
  } else if (/\b(state board|maharashtra board|hsc|puc|tn board)\b/i.test(text)) {
    board = 'State Board';
  }

  // Academic score (%)
  let grade12Percent = null;
  const pctMatches = [...text.matchAll(/(?:class\s*(?:12|xii)|12th|predicted|aggregate|board|hsc|isc|cbse|gpa|score)[^\n%]{0,35}?(\d{2}(?:\.\d{1,2})?)\s*%/gi)];
  if (pctMatches.length) {
    grade12Percent = parseFloat(pctMatches[0][1]);
  } else {
    const anyPct = [...text.matchAll(/\b([6-9]\d(?:\.\d{1,2})?)\s*%/g)].map((m) => parseFloat(m[1]));
    if (anyPct.length) grade12Percent = Math.max(...anyPct);
  }

  // IB points conversion (out of 45)
  const ibMatch = text.match(/\b(3\d|4[0-5])\s*\/\s*45\b/);
  if (ibMatch && !grade12Percent) {
    const pts = parseInt(ibMatch[1], 10);
    grade12Percent = Math.min(99, Math.round((pts / 45) * 100 + 6));
  }

  // Entrance / Standardized Test Scores
  const entranceScores = [];
  const satMatch = text.match(/\bsat\b[^\d]{0,15}(1[0-6]\d{2})\b/i);
  if (satMatch) entranceScores.push(`SAT ${satMatch[1]}`);
  const actMatch = text.match(/\bact\b[^\d]{0,15}([23]\d)\b/i);
  if (actMatch) entranceScores.push(`ACT ${actMatch[1]}`);
  const jeeMatch = text.match(/\bjee\b[^\d]{0,20}(\d{2}(?:\.\d{1,2})?)\s*(?:percentile|%ile|%)/i);
  if (jeeMatch) entranceScores.push(`JEE Main ${jeeMatch[1]}%ile`);
  const cuetMatch = text.match(/\bcuet\b[^\d]{0,20}(\d{3}\s*\/\s*\d{3}|\d{2}(?:\.\d)?\s*%ile)/i);
  if (cuetMatch) entranceScores.push(`CUET ${cuetMatch[1]}`);
  const clatMatch = text.match(/\bclat\b[^\d]{0,15}(?:air|rank)?\s*(\d{1,5})/i);
  if (clatMatch) entranceScores.push(`CLAT Rank ${clatMatch[1]}`);

  // Academic Stream
  let stream = 'Interdisciplinary';
  if (/\b(pcm|physics.*chemistry.*math|jee|computer science.*physics|b\.?tech)\b/i.test(text)) {
    stream = 'Science (PCM)';
  } else if (/\b(pcb|biology.*chemistry|neet|biotech|medicine)\b/i.test(text)) {
    stream = 'Science (PCB)';
  } else if (/\b(commerce|accountancy|business studies|b\.?com|bba|finance)\b/i.test(text)) {
    stream = 'Commerce';
  } else if (/\b(humanities|arts|psychology|sociology|political science|history|literature)\b/i.test(text)) {
    stream = 'Humanities / Arts';
  }

  // Interests & Target Majors ranked by keyword frequency
  const interestScores = [];
  for (const [interest, keywords] of Object.entries(STREAM_SIGNALS)) {
    let score = 0;
    for (const kw of keywords) {
      if (kw.length <= 3) {
        if (new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower)) score += 1;
      } else if (lower.includes(kw)) {
        score += 1;
      }
    }
    if (score > 0) interestScores.push({ interest, score });
  }
  interestScores.sort((a, b) => b.score - a.score);
  const interests = interestScores.slice(0, 4).map((i) => i.interest);
  if (!interests.length) {
    if (stream.includes('Science')) interests.push('Computer Science & AI', 'Engineering');
    else if (stream === 'Commerce') interests.push('Business & Management', 'Economics', 'Finance');
    else interests.push('Liberal Arts', 'Economics');
  }

  // Extract extracurriculars & leadership bullets
  const ecKeywords = /(president|founder|captain|secretary|head|club|mun|debate|volunteer|ngo|team|sports|music|theatre|dance|organised|organized|led|community|fest|editor|council)/i;
  const awardKeywords = /(winner|won|first place|gold|silver|olympiad|medal|award|scholarship|topper|finalist|published|research|hackathon|rank|distinction|merit)/i;

  const extracurriculars = [];
  const awards = [];
  for (const line of lines) {
    const cleanLine = line.replace(/^[•\-*▪▸\d.)\s]+/, '').trim();
    if (cleanLine.length < 15 || cleanLine.length > 220) continue;
    if (awardKeywords.test(cleanLine) && awards.length < 5) {
      awards.push(cleanLine);
    } else if (ecKeywords.test(cleanLine) && extracurriculars.length < 6) {
      extracurriculars.push(cleanLine);
    }
  }

  // Holistic Profile Strength (1–100)
  let strength = 62;
  if (grade12Percent >= 95) strength += 18;
  else if (grade12Percent >= 88) strength += 13;
  else if (grade12Percent >= 80) strength += 8;
  else if (grade12Percent >= 70) strength += 4;

  if (entranceScores.length) strength += 7;
  strength += Math.min(8, extracurriculars.length * 2);
  strength += Math.min(7, awards.length * 2.5);
  strength = Math.min(98, Math.round(strength));

  return {
    fullName,
    email,
    board,
    grade12Percent: grade12Percent ? String(grade12Percent) : '',
    stream,
    entranceScores: entranceScores.join(', '),
    interests,
    extracurriculars,
    awards,
    profileStrength: strength,
    wordCount: text.split(/\s+/).filter(Boolean).length
  };
}
