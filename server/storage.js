import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORM_SECTIONS } from '../data/universities.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_PATH = path.resolve(__dirname, '../data/user-state.json');

function createInitialState() {
  const formSections = {};
  for (const sec of FORM_SECTIONS) {
    formSections[sec.id] = {
      content: '',
      updatedAt: null,
      pluggedDraftIds: []
    };
  }

  return {
    drafts: [
      {
        id: 'draft-welcome-1',
        title: 'School Financial Literacy Club Initiative',
        rawThought: 'In Class 11 I noticed my classmates and local shopkeepers struggled with UPI budgeting and basic savings, so I started a weekend club with 35 students where we built simple Hindi & English budgeting worksheets.',
        polishedDraft: 'During Class 11, observing how peers and neighbourhood small-business owners navigated digital payments without structured budgeting tools inspired me to launch a weekend Financial Literacy Club. Alongside 35 student members, I designed bilingual (Hindi and English) budgeting worksheets and ran interactive workshops—turning classroom economics into practical community impact.',
        suggestedSection: 'community_impact',
        tags: ['Leadership', 'Economics', 'Community Impact'],
        language: 'en',
        pluggedInto: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    ],
    formSections,
    studentProfile: {
      fullName: '',
      email: '',
      board: 'CBSE',
      grade12Percent: '',
      stream: '',
      entranceScores: '',
      interests: [],
      extracurriculars: [],
      awards: [],
      resumeFileName: '',
      resumeRawText: '',
      qualitative: {
        budgetLakhs: '10',
        needFinancialAid: 'important',
        learningStyle: 'interdisciplinary',
        preferredRegion: 'Any',
        campusVibe: 'residential',
        familyPriority: 'balanced'
      }
    },
    shortlist: ['ashoka', 'flame']
  };
}

let cachedState = null;

export async function loadState() {
  if (cachedState) return cachedState;
  try {
    const raw = await fs.readFile(STATE_PATH, 'utf-8');
    cachedState = JSON.parse(raw);
    // Ensure all form sections exist
    if (!cachedState.formSections) cachedState.formSections = {};
    for (const sec of FORM_SECTIONS) {
      if (!cachedState.formSections[sec.id]) {
        cachedState.formSections[sec.id] = { content: '', updatedAt: null, pluggedDraftIds: [] };
      }
    }
    return cachedState;
  } catch {
    cachedState = createInitialState();
    await saveState(cachedState);
    return cachedState;
  }
}

export async function saveState(state) {
  cachedState = state;
  await fs.mkdir(path.dirname(STATE_PATH), { recursive: true });
  await fs.writeFile(STATE_PATH, JSON.stringify(state, null, 2), 'utf-8');
  return state;
}

export async function addDraft(draft) {
  const state = await loadState();
  state.drafts.unshift(draft);
  await saveState(state);
  return draft;
}

export async function updateDraft(id, patch) {
  const state = await loadState();
  const idx = state.drafts.findIndex((d) => d.id === id);
  if (idx === -1) return null;
  state.drafts[idx] = {
    ...state.drafts[idx],
    ...patch,
    updatedAt: new Date().toISOString()
  };
  await saveState(state);
  return state.drafts[idx];
}

export async function deleteDraft(id) {
  const state = await loadState();
  const target = state.drafts.find((d) => d.id === id);
  if (!target) return false;
  state.drafts = state.drafts.filter((d) => d.id !== id);
  await saveState(state);
  if (target.audioFile) {
    const audioPath = path.resolve(__dirname, '../data/audio', path.basename(target.audioFile));
    fs.unlink(audioPath).catch(() => {});
  }
  return true;
}

export async function plugDraftIntoSection(draftId, sectionId, mode = 'append', usePolished = true) {
  const state = await loadState();
  const draft = state.drafts.find((d) => d.id === draftId);
  if (!draft) return null;
  if (!state.formSections[sectionId]) {
    state.formSections[sectionId] = { content: '', updatedAt: null, pluggedDraftIds: [] };
  }
  const textToInsert = usePolished && draft.polishedDraft ? draft.polishedDraft : draft.rawThought;
  const existing = (state.formSections[sectionId].content || '').trim();
  const nextContent = mode === 'replace' || !existing ? textToInsert : `${existing}\n\n${textToInsert}`;

  state.formSections[sectionId].content = nextContent;
  state.formSections[sectionId].updatedAt = new Date().toISOString();
  if (!state.formSections[sectionId].pluggedDraftIds.includes(draftId)) {
    state.formSections[sectionId].pluggedDraftIds.push(draftId);
  }
  if (!draft.pluggedInto.includes(sectionId)) {
    draft.pluggedInto.push(sectionId);
  }
  draft.updatedAt = new Date().toISOString();
  await saveState(state);
  return {
    draft,
    section: state.formSections[sectionId],
    sectionId
  };
}

export async function updateFormSection(sectionId, content) {
  const state = await loadState();
  if (!state.formSections[sectionId]) {
    state.formSections[sectionId] = { content: '', updatedAt: null, pluggedDraftIds: [] };
  }
  state.formSections[sectionId].content = content;
  state.formSections[sectionId].updatedAt = new Date().toISOString();
  await saveState(state);
  return state.formSections[sectionId];
}

export async function updateProfile(patch) {
  const state = await loadState();
  state.studentProfile = {
    ...state.studentProfile,
    ...patch,
    qualitative: {
      ...(state.studentProfile.qualitative || {}),
      ...(patch.qualitative || {})
    }
  };
  await saveState(state);
  return state.studentProfile;
}

export async function toggleShortlist(universityId) {
  const state = await loadState();
  const exists = state.shortlist.includes(universityId);
  if (exists) {
    state.shortlist = state.shortlist.filter((id) => id !== universityId);
  } else {
    state.shortlist.push(universityId);
  }
  await saveState(state);
  return state.shortlist;
}
