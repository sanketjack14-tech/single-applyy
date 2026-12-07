import { UI_STRINGS } from './i18n.js';

const appState = {
  lang: 'en',
  view: 'advisor',
  thoughtMode: false,
  universities: [],
  formSectionsMeta: [],
  userState: {
    drafts: [],
    formSections: {},
    studentProfile: {},
    shortlist: []
  },
  geminiKey: localStorage.getItem('sa_gemini_key') || '',
  hasServerGeminiKey: false,
  pendingResumeFile: null,
  lastHighlightedSection: null
};

const voiceRecorder = {
  active: false,
  surface: null,
  mediaRecorder: null,
  stream: null,
  chunks: [],
  recognition: null,
  committedTranscript: '',
  finalTranscript: '',
  interimTranscript: '',
  startedAt: 0,
  timerId: null,
  mimeType: ''
};

const MOBILE_MQ = window.matchMedia('(max-width: 860px)');

// ============================================================================
// Security & Utility Helpers
// ============================================================================

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(url = '') {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
  } catch {
    // ignore
  }
  return '#';
}

function renderMarkdownLite(raw = '') {
  const escaped = escapeHtml(raw);
  const lines = escaped.split('\n');
  let html = '';
  let inList = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (inList) {
        html += '</ul>';
        inList = false;
      }
      continue;
    }

    const formatted = trimmed
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/(https?:\/\/[^\s<]+)/g, (m) => `<a href="${safeUrl(m)}" target="_blank" rel="noopener noreferrer">${m}</a>`);

    if (trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
      if (!inList) {
        html += '<ul>';
        inList = true;
      }
      html += `<li>${formatted.slice(2)}</li>`;
    } else if (trimmed.startsWith('&gt; ')) {
      if (inList) {
        html += '</ul>';
        inList = false;
      }
      html += `<blockquote>${formatted.slice(5)}</blockquote>`;
    } else {
      if (inList) {
        html += '</ul>';
        inList = false;
      }
      html += `<p style="margin-bottom: 7px;">${formatted}</p>`;
    }
  }
  if (inList) html += '</ul>';
  return html;
}

function announce(message) {
  const el = document.getElementById('sr-announcer');
  if (el) {
    el.textContent = '';
    setTimeout(() => { el.textContent = message; }, 40);
  }
  const container = document.getElementById('toast-container');
  if (container) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3200);
  }
}

function apiHeaders(isJson = true) {
  const h = {};
  if (isJson) h['Content-Type'] = 'application/json';
  if (appState.geminiKey) h['x-gemini-key'] = appState.geminiKey;
  return h;
}

function getSectionLabel(sectionId) {
  const sec = appState.formSectionsMeta.find((s) => s.id === sectionId);
  if (!sec) return sectionId;
  if (appState.lang === 'hi') return sec.labelHi;
  if (appState.lang === 'hinglish') return sec.labelHinglish;
  return sec.label;
}

function formatDuration(sec = 0) {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function renderVoiceAudioPlayerHtml(draft, prefix) {
  if (!draft?.audioUrl) return '';
  const transcriptId = `voice-transcript-${prefix}-${draft.id}`;
  return `
    <div class="voice-audio-box">
      <span style="font-size:12px; font-weight:700; color:var(--blue-900);">🎙️ Recorded Voice Thought (${formatDuration(draft.audioDurationSec || 1)})</span>
      <audio controls preload="metadata" src="${escapeHtml(draft.audioUrl)}" aria-details="${escapeHtml(transcriptId)}"></audio>
      <details id="${escapeHtml(transcriptId)}" class="voice-transcript-details">
        <summary>View Voice Transcript</summary>
        <p style="margin-top:4px;">${escapeHtml(draft.rawThought || '')}</p>
      </details>
    </div>
  `;
}

// ============================================================================
// Collapsible Left Sidebar (Desktop Rail + Accessible Mobile Drawer)
// ============================================================================

function closeMobileDrawer(restoreFocus = false) {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const workspace = document.getElementById('workspace-shell');
  const mobileBtn = document.getElementById('mobile-menu-btn');

  document.body.classList.remove('sidebar-mobile-open');
  if (backdrop) backdrop.hidden = true;
  if (workspace) workspace.inert = false;
  sidebar?.removeAttribute('role');
  sidebar?.removeAttribute('aria-modal');
  mobileBtn?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) mobileBtn?.focus();
}

function openMobileDrawer() {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const workspace = document.getElementById('workspace-shell');
  const mobileBtn = document.getElementById('mobile-menu-btn');

  document.body.classList.add('sidebar-mobile-open');
  if (backdrop) backdrop.hidden = false;
  if (workspace) workspace.inert = true;
  sidebar?.setAttribute('role', 'dialog');
  sidebar?.setAttribute('aria-modal', 'true');
  mobileBtn?.setAttribute('aria-expanded', 'true');
  document.getElementById('sidebar-toggle-btn')?.focus();
}

function toggleSidebar() {
  if (MOBILE_MQ.matches) {
    if (document.body.classList.contains('sidebar-mobile-open')) {
      closeMobileDrawer(true);
    } else {
      openMobileDrawer();
    }
    return;
  }
  const collapsed = document.body.classList.toggle('sidebar-collapsed');
  document.getElementById('sidebar-toggle-btn')?.setAttribute('aria-expanded', String(!collapsed));
}

// ============================================================================
// Dialog Light-Dismiss Fallback
// ============================================================================

function initDialogFallbacks() {
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, dialog); });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dialog)) dialog.close();
      });
    }
  }

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.getAttribute('data-close-dialog'))?.close();
    });
  });
}

// ============================================================================
// Language & Localization
// ============================================================================

function applyLanguage(lang) {
  appState.lang = lang;
  const s = UI_STRINGS[lang] || UI_STRINGS.en;
  document.documentElement.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';

  document.querySelectorAll('.lang-btn').forEach((btn) => {
    const active = btn.dataset.lang === lang;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (s[key]) el.textContent = s[key];
  });

  document.getElementById('main-content').textContent = s.welcomeTitle;
  document.getElementById('welcome-subtitle').textContent = s.welcomeSubtitle;
  document.getElementById('chat-input').placeholder = s.inputPlaceholder;
  document.getElementById('composer-footnote').textContent = s.composerFootnote;
  document.getElementById('chat-upload-text').textContent = s.uploadResumeBtn;
  document.getElementById('thought-mode-text').textContent = appState.thoughtMode ? s.thoughtToggleActive : s.thoughtToggle;

  const voiceChatText = document.getElementById('chat-voice-text');
  const voiceVaultText = document.getElementById('vault-voice-text');
  if (voiceChatText) voiceChatText.textContent = voiceRecorder.active && voiceRecorder.surface === 'chat' ? s.voiceRecordingActive : s.voiceRecordBtn;
  if (voiceVaultText) voiceVaultText.textContent = voiceRecorder.active && voiceRecorder.surface === 'vault' ? s.voiceRecordingActive : s.voiceRecordBtn;
  document.getElementById('chat-voice-save').textContent = s.voiceStopSave;
  document.getElementById('vault-voice-save').textContent = s.voiceStopSave;
  document.getElementById('chat-voice-cancel').textContent = s.voiceCancel;
  document.getElementById('vault-voice-cancel').textContent = s.voiceCancel;

  document.getElementById('dir-title').textContent = s.dirTitle;
  document.getElementById('dir-sub').textContent = s.dirSub;
  document.getElementById('ext-lookup-title').textContent = s.externalLookupTitle;
  document.getElementById('ext-lookup-desc').textContent = s.externalLookupDesc;
  document.getElementById('ext-lookup-btn').textContent = s.externalLookupBtn;
  document.getElementById('drafts-title').textContent = s.draftsTitle;
  document.getElementById('drafts-sub').textContent = s.draftsSub;
  document.getElementById('form-title').textContent = s.formTitle;
  document.getElementById('form-sub').textContent = s.formSub;
  document.getElementById('profile-panel-title').textContent = s.profileTitle;
  document.getElementById('profile-panel-desc').textContent = s.profileDesc;
  document.getElementById('run-recommend-btn').textContent = s.getRecsBtn;

  renderStarterChips();
  updateAiModeIndicator();
}

function updateAiModeIndicator() {
  const s = UI_STRINGS[appState.lang] || UI_STRINGS.en;
  const isGemini = Boolean(appState.geminiKey || appState.hasServerGeminiKey);
  document.getElementById('ai-mode-label').textContent = isGemini ? s.aiModeGemini : s.aiModeBuiltIn;
  document.getElementById('ai-status-dot').classList.toggle('is-gemini', isGemini);
}

function renderStarterChips() {
  const s = UI_STRINGS[appState.lang] || UI_STRINGS.en;
  const wrap = document.getElementById('starter-chips');
  wrap.innerHTML = '';
  for (const item of s.quickPrompts) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'prompt-card';
    btn.innerHTML = `
      <span class="prompt-card-title"><span aria-hidden="true">${item.icon}</span> ${escapeHtml(item.title)}</span>
      <span class="prompt-card-sub">${escapeHtml(item.subtitle)}</span>
    `;
    btn.addEventListener('click', () => sendChat(item.text));
    wrap.appendChild(btn);
  }
}

// ============================================================================
// View Navigation & Counts
// ============================================================================

function switchView(viewName, focusHeading = false) {
  appState.view = viewName;
  document.querySelectorAll('.side-nav-item[data-view]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.view === viewName);
  });
  document.querySelectorAll('.view-panel').forEach((panel) => {
    panel.hidden = panel.id !== `view-${viewName}`;
  });

  if (MOBILE_MQ.matches) closeMobileDrawer(false);

  const titles = {
    advisor: 'Simple Applyy Buddy | AI Admissions Advisor',
    universities: '25 Top Indian Universities | Single Applyy',
    drafts: 'Drafts Vault | Single Applyy',
    form: 'Common Application Form | Single Applyy',
    profile: 'Profile & Resume | Single Applyy'
  };
  document.title = titles[viewName] || titles.advisor;

  if (focusHeading) {
    const h1 = document.querySelector(`#view-${viewName} h1`);
    h1?.focus();
  }
}

function resetNewChat() {
  document.getElementById('chat-messages').innerHTML = '';
  document.getElementById('chat-welcome').hidden = false;
  switchView('advisor');
  document.getElementById('chat-input')?.focus();
}

function updateCountsAndBadges() {
  const draftsCount = appState.userState.drafts?.length || 0;
  const shortlistCount = appState.userState.shortlist?.length || 0;
  const sections = appState.userState.formSections || {};
  const filledSections = Object.values(sections).filter((s) => (s.content || '').trim().length > 0).length;
  const totalSections = appState.formSectionsMeta.length || 7;

  document.getElementById('badge-drafts').textContent = String(draftsCount);
  document.getElementById('badge-shortlist').textContent = String(shortlistCount);
  document.getElementById('badge-form').textContent = `${filledSections}/${totalSections}`;

  const dirCompareBtn = document.getElementById('dir-compare-selected-btn');
  if (dirCompareBtn) dirCompareBtn.textContent = `Compare Shortlisted (${shortlistCount})`;

  const prog = document.getElementById('form-progress');
  const progText = document.getElementById('form-progress-text');
  if (prog && progText) {
    prog.max = totalSections;
    prog.value = filledSections;
    progText.textContent = `${filledSections} of ${totalSections} sections started`;
  }
}

// ============================================================================
// Comparison Table Builder
// ============================================================================

function buildComparisonTableElement(schools) {
  const wrap = document.createElement('div');
  wrap.className = 'table-scroll';

  const table = document.createElement('table');
  table.className = 'compare-table';

  const caption = document.createElement('caption');
  caption.textContent = `Side-by-Side Comparison: ${schools.map((s) => s.shortName || s.name).join(' vs ')}`;
  table.appendChild(caption);

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  const corner = document.createElement('th');
  corner.scope = 'col';
  corner.textContent = 'Dimension';
  headRow.appendChild(corner);

  for (const s of schools) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:4px;">
        <span>${escapeHtml(s.name)}</span>
        <div style="display:flex; gap:4px; flex-wrap:wrap;">
          ${s.isExternal
            ? `<span class="pill-tag is-blue">${escapeHtml(s.sourceBadge || 'Live Web & Reviews')}</span>`
            : s.singleApplyyReady
              ? `<span class="pill-tag">Single Applyy Ready</span>`
              : `<span class="pill-tag is-amber">Verified DB</span>`}
        </div>
      </div>
    `;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const rows = [
    ['Location', (s) => escapeHtml(s.city || 'India')],
    ['Category', (s) => escapeHtml(s.category || 'University')],
    ['Annual Fees', (s) => escapeHtml(s.feesSummary || 'See official site')],
    ['Scholarships / Aid', (s) => escapeHtml(s.financialAid || 'Check official portal')],
    ['Entrance Exams', (s) => escapeHtml((s.entranceExams || []).join(', '))],
    ['Deadlines', (s) => escapeHtml(s.deadlines || 'Check official portal')],
    ['Flagship Programs', (s) => escapeHtml((s.flagshipPrograms || []).slice(0, 3).join(' • '))],
    ['Outcomes', (s) => escapeHtml(s.placementsAndOutcomes || 'See public reports')],
    ['Campus & Reviews', (s) => escapeHtml(s.reviewConsensus || s.studentAndFamilyHighlights || s.campusVibe || '')],
    ['Sources', (s) => {
      const links = [];
      if (s.website) links.push(`<a class="source-link" href="${safeUrl(s.website)}" target="_blank" rel="noopener noreferrer">Official Site ↗</a>`);
      if (Array.isArray(s.sources)) {
        for (const src of s.sources.slice(0, 4)) {
          links.push(`<a class="source-link" href="${safeUrl(src.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.label)} ↗</a>`);
        }
      }
      return `<div class="source-links-row">${links.join('')}</div>`;
    }]
  ];

  const tbody = document.createElement('tbody');
  for (const [label, renderFn] of rows) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = label;
    tr.appendChild(th);
    for (const s of schools) {
      const td = document.createElement('td');
      td.innerHTML = renderFn(s);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

// ============================================================================
// Chat Rendering & Messaging
// ============================================================================

function scrollChatToBottom() {
  const scroller = document.getElementById('chat-scroll-area');
  if (scroller) scroller.scrollTop = scroller.scrollHeight;
}

function appendMessage({ role, text, lang = 'en', savedDraft = null, comparison = null, schoolCard = null, recommendations = null, suggestedPrompts = null }) {
  document.getElementById('chat-welcome').hidden = true;

  const container = document.getElementById('chat-messages');
  const row = document.createElement('div');
  row.className = `msg-row ${role === 'user' ? 'is-user' : 'is-bot'}`;
  if (lang === 'hi') row.setAttribute('lang', 'hi');

  const avatar = document.createElement('div');
  avatar.className = 'msg-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = 'SA';

  const body = document.createElement('div');
  body.className = 'msg-body';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.innerHTML = role === 'user' ? escapeHtml(text).replace(/\n/g, '<br>') : renderMarkdownLite(text);
  body.appendChild(bubble);

  if (savedDraft) {
    const card = document.createElement('div');
    card.className = 'inline-card inline-card-draft';
    const optionsHtml = appState.formSectionsMeta
      .map((sec) => `<option value="${escapeHtml(sec.id)}" ${sec.id === savedDraft.suggestedSection ? 'selected' : ''}>${escapeHtml(getSectionLabel(sec.id))}</option>`)
      .join('');

    card.innerHTML = `
      <div class="inline-card-header">
        <div>
          <span class="pill-tag">${savedDraft.isVoiceNote ? '🎙️ Voice Thought Saved' : 'Saved to Drafts Vault'}</span>
          <h3 style="font-family:var(--font-body); font-size:15px; margin-top:5px;">${escapeHtml(savedDraft.title)}</h3>
        </div>
        <div style="display:flex; gap:4px; flex-wrap:wrap;">
          ${(savedDraft.tags || []).map((tag) => `<span class="pill-tag is-blue">${escapeHtml(tag)}</span>`).join('')}
        </div>
      </div>
      ${renderVoiceAudioPlayerHtml(savedDraft, 'chat')}
      <div class="draft-polished-box">
        <strong style="font-size:11px; color:var(--green-700); text-transform:uppercase;">Application-Ready Polish:</strong>
        <p style="margin-top:4px;">${escapeHtml(savedDraft.polishedDraft)}</p>
      </div>
      <p class="draft-raw-note"><strong>Original thought:</strong> "${escapeHtml(savedDraft.rawThought)}"</p>
      <div class="plug-bar">
        <select class="plug-select" aria-label="Choose form section">${optionsHtml}</select>
        <button type="button" class="btn-primary btn-sm js-inline-plug">Plug into Form →</button>
        <button type="button" class="btn-ghost btn-sm js-open-drafts">Open Drafts Vault</button>
      </div>
    `;

    const selectEl = card.querySelector('.plug-select');
    card.querySelector('.js-inline-plug').addEventListener('click', () => handlePlugDraft(savedDraft.id, selectEl.value, 'append', true));
    card.querySelector('.js-open-drafts').addEventListener('click', () => switchView('drafts', true));
    body.appendChild(card);
  }

  if (Array.isArray(comparison) && comparison.length >= 2) {
    const card = document.createElement('div');
    card.className = 'inline-card';
    card.appendChild(buildComparisonTableElement(comparison));

    const bar = document.createElement('div');
    bar.className = 'plug-bar';
    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'btn-secondary btn-sm';
    expandBtn.textContent = 'Expand Full Comparison ⤢';
    expandBtn.addEventListener('click', () => openCompareDialog(comparison));
    bar.appendChild(expandBtn);
    card.appendChild(bar);
    body.appendChild(card);
  }

  if (schoolCard) {
    const card = document.createElement('div');
    card.className = 'inline-card';
    const isShort = appState.userState.shortlist.includes(schoolCard.id);
    const sourcesHtml = Array.isArray(schoolCard.sources)
      ? `<div class="source-links-row">${schoolCard.sources.map((src) => `<a class="source-link" href="${safeUrl(src.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.label)} ↗</a>`).join('')}</div>`
      : '';

    card.innerHTML = `
      <div class="inline-card-header">
        <div>
          <h3 style="font-size:17px;">${escapeHtml(schoolCard.name)}</h3>
          <p class="uni-meta">${escapeHtml(schoolCard.city || '')} • ${escapeHtml(schoolCard.category || '')}</p>
        </div>
        <span class="pill-tag ${schoolCard.isExternal ? 'is-blue' : ''}">
          ${schoolCard.isExternal ? escapeHtml(schoolCard.sourceBadge || 'Live Public Web') : (schoolCard.singleApplyyReady ? 'Single Applyy Ready' : 'Verified DB')}
        </span>
      </div>
      <div class="uni-kv" style="margin:8px 0;">
        <div><strong>Fees</strong>${escapeHtml(schoolCard.feesSummary || '')}</div>
        <div><strong>Entrance Route</strong>${escapeHtml((schoolCard.entranceExams || []).slice(0, 2).join(', '))}</div>
      </div>
      ${sourcesHtml}
      <div class="plug-bar">
        <a class="btn-secondary btn-sm" href="${safeUrl(schoolCard.website)}" target="_blank" rel="noopener noreferrer">Official Site ↗</a>
        ${!schoolCard.isExternal ? `<button type="button" class="btn-ghost btn-sm js-toggle-short">${isShort ? '✓ Shortlisted' : '+ Shortlist'}</button>` : ''}
        <button type="button" class="btn-ghost btn-sm js-quick-details">Full Details</button>
      </div>
    `;
    card.querySelector('.js-toggle-short')?.addEventListener('click', async (e) => {
      await handleToggleShortlist(schoolCard.id);
      e.currentTarget.textContent = appState.userState.shortlist.includes(schoolCard.id) ? '✓ Shortlisted' : '+ Shortlist';
    });
    card.querySelector('.js-quick-details')?.addEventListener('click', () => openSchoolDialog(schoolCard));
    body.appendChild(card);
  }

  if (Array.isArray(recommendations) && recommendations.length > 0) {
    const card = document.createElement('div');
    card.className = 'inline-card';
    const grid = document.createElement('div');
    grid.className = 'rec-grid';

    for (const item of recommendations) {
      const u = item.university;
      const tierClass = item.tier === 'Reach' ? 'is-reach' : item.tier === 'Safety' ? 'is-safety' : 'is-match';
      const isShort = appState.userState.shortlist.includes(u.id);
      const recEl = document.createElement('div');
      recEl.className = 'rec-card';
      recEl.innerHTML = `
        <div class="rec-card-top">
          <div>
            <strong style="font-size:14.5px;">${escapeHtml(u.name)}</strong>
            <div class="uni-meta">${escapeHtml(u.city)} • ~₹${u.totalAnnualLakhs}L/yr</div>
          </div>
          <span class="pill-tag ${tierClass}">${escapeHtml(item.tier)}</span>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span class="rec-score">${item.matchPercent}% Fit</span>
          ${u.singleApplyyReady ? '<span class="pill-tag">Single Applyy</span>' : ''}
        </div>
        <div class="match-bar" aria-hidden="true"><div class="match-bar-fill" style="width:${item.matchPercent}%"></div></div>
        <ul class="rec-reasons">${(item.reasons || []).map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>
        <div class="rec-actions">
          <button type="button" class="btn-secondary btn-sm js-rec-short">${isShort ? '✓ Shortlisted' : '+ Shortlist'}</button>
          <button type="button" class="btn-ghost btn-sm js-rec-detail">Details</button>
        </div>
      `;
      recEl.querySelector('.js-rec-short').addEventListener('click', async (e) => {
        await handleToggleShortlist(u.id);
        e.currentTarget.textContent = appState.userState.shortlist.includes(u.id) ? '✓ Shortlisted' : '+ Shortlist';
      });
      recEl.querySelector('.js-rec-detail').addEventListener('click', () => openSchoolDialog(u));
      grid.appendChild(recEl);
    }

    card.appendChild(grid);
    const bar = document.createElement('div');
    bar.className = 'plug-bar';
    const cmpBtn = document.createElement('button');
    cmpBtn.type = 'button';
    cmpBtn.className = 'btn-primary btn-sm';
    cmpBtn.textContent = 'Compare Top 3 Side-by-Side ⚖️';
    cmpBtn.addEventListener('click', () => openCompareDialog(recommendations.slice(0, 3).map((r) => r.university)));
    bar.appendChild(cmpBtn);
    card.appendChild(bar);
    body.appendChild(card);
  }

  if (Array.isArray(suggestedPrompts) && suggestedPrompts.length > 0) {
    const fRow = document.createElement('div');
    fRow.className = 'followup-row';
    for (const p of suggestedPrompts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'followup-btn';
      btn.textContent = p;
      btn.addEventListener('click', () => sendChat(p));
      fRow.appendChild(btn);
    }
    body.appendChild(fRow);
  }

  if (role !== 'user') row.appendChild(avatar);
  row.appendChild(body);
  container.appendChild(row);
  scrollChatToBottom();
}

let slowNoticeTimer = null;

function showTypingIndicator() {
  document.getElementById('chat-welcome').hidden = true;
  const container = document.getElementById('chat-messages');
  const row = document.createElement('div');
  row.className = 'msg-row is-bot';
  row.id = 'typing-indicator';
  row.innerHTML = `
    <div class="msg-avatar" aria-hidden="true">SA</div>
    <div class="msg-body">
      <div class="typing-dots" aria-label="Simple Applyy Buddy is thinking"><span></span><span></span><span></span></div>
      <span id="slow-server-hint" class="field-hint" hidden>Looking up live info / waking server…</span>
    </div>
  `;
  container.appendChild(row);
  scrollChatToBottom();

  clearTimeout(slowNoticeTimer);
  slowNoticeTimer = setTimeout(() => {
    const hint = document.getElementById('slow-server-hint');
    if (hint) hint.hidden = false;
  }, 3200);
}

function hideTypingIndicator() {
  clearTimeout(slowNoticeTimer);
  document.getElementById('typing-indicator')?.remove();
}

async function sendChat(text, forcedMode = null) {
  const message = (text || '').trim();
  if (!message) return;

  switchView('advisor');
  appendMessage({ role: 'user', text: message, lang: appState.lang });
  showTypingIndicator();

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({
        message,
        lang: appState.lang,
        mode: forcedMode || (appState.thoughtMode ? 'thought' : 'chat')
      })
    });
    const data = await res.json();
    hideTypingIndicator();

    if (!res.ok) {
      appendMessage({ role: 'bot', text: data.error || 'Sorry, something went wrong. Please try again.' });
      return;
    }

    if (data.state) {
      appState.userState = data.state;
      renderAllDynamicViews();
    }

    appendMessage({
      role: 'bot',
      text: data.reply,
      lang: data.lang || appState.lang,
      savedDraft: data.savedDraft || null,
      comparison: data.comparison || null,
      schoolCard: data.schoolCard || null,
      recommendations: data.recommendations || null,
      suggestedPrompts: data.suggestedPrompts || null
    });

    if (data.savedDraft) {
      announce(`Saved thought "${data.savedDraft.title}" to Drafts Vault.`);
    }
  } catch (err) {
    hideTypingIndicator();
    appendMessage({ role: 'bot', text: `Connection error: ${err.message}` });
  }
}

// ============================================================================
// Drafts Vault & Common Application Form
// ============================================================================

async function handlePlugDraft(draftId, sectionId, mode = 'append', usePolished = true) {
  try {
    const res = await fetch(`/api/drafts/${encodeURIComponent(draftId)}/plug`, {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({ sectionId, mode, usePolished })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to plug draft');
    appState.userState = data.state;
    appState.lastHighlightedSection = sectionId;
    renderAllDynamicViews();
    announce(`Plugged draft into "${getSectionLabel(sectionId)}"!`);
  } catch (err) {
    announce(`Error: ${err.message}`);
  }
}

async function handleDeleteDraft(draftId) {
  try {
    const res = await fetch(`/api/drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Delete failed');
    appState.userState = data.state;
    renderAllDynamicViews();
    announce('Draft deleted.');
  } catch (err) {
    announce(`Error: ${err.message}`);
  }
}

function renderDraftsVault() {
  const grid = document.getElementById('drafts-vault-grid');
  const drafts = appState.userState.drafts || [];
  grid.innerHTML = '';

  if (!drafts.length) {
    grid.innerHTML = `<div class="clean-card" style="grid-column:1/-1;"><p>Your Drafts Vault is empty. Type or record a voice thought above or in Chat!</p></div>`;
    return;
  }

  for (const d of drafts) {
    const card = document.createElement('article');
    card.className = 'draft-card';
    const optionsHtml = appState.formSectionsMeta
      .map((sec) => `<option value="${escapeHtml(sec.id)}" ${sec.id === d.suggestedSection ? 'selected' : ''}>${escapeHtml(getSectionLabel(sec.id))}</option>`)
      .join('');
    const pluggedText = d.pluggedInto?.length
      ? `Plugged into: ${d.pluggedInto.map((id) => getSectionLabel(id)).join(', ')}`
      : 'Ready to plug into any form section';

    card.innerHTML = `
      <div class="inline-card-header">
        <div>
          <h2 style="font-size:18px;">${d.isVoiceNote ? '🎙️ ' : ''}${escapeHtml(d.title)}</h2>
          <p class="field-hint">${escapeHtml(pluggedText)}</p>
        </div>
        <div style="display:flex; gap:4px; flex-wrap:wrap;">
          ${(d.tags || []).map((tag) => `<span class="pill-tag is-blue">${escapeHtml(tag)}</span>`).join('')}
        </div>
      </div>
      ${renderVoiceAudioPlayerHtml(d, 'vault')}
      <div class="form-field" style="margin-bottom:4px;">
        <label for="polished-${escapeHtml(d.id)}">Application-Ready Draft</label>
        <textarea id="polished-${escapeHtml(d.id)}" rows="4">${escapeHtml(d.polishedDraft || d.rawThought)}</textarea>
      </div>
      <p class="draft-raw-note"><strong>Original:</strong> ${escapeHtml(d.rawThought)}</p>
      <div class="plug-bar">
        <select class="plug-select js-vault-section" style="flex:1;" aria-label="Target form section">${optionsHtml}</select>
        <button type="button" class="btn-primary btn-sm js-vault-plug-append">Plug (Append)</button>
        <button type="button" class="btn-secondary btn-sm js-vault-plug-replace">Replace</button>
        <button type="button" class="btn-ghost btn-sm js-vault-repolish">✨ Re-polish</button>
        <button type="button" class="btn-ghost btn-sm js-vault-save">Save</button>
        <button type="button" class="btn-ghost btn-sm js-vault-delete" style="color:var(--danger-500);">Delete</button>
      </div>
    `;

    const textarea = card.querySelector(`#polished-${CSS.escape(d.id)}`);
    const sel = card.querySelector('.js-vault-section');

    card.querySelector('.js-vault-repolish').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Polishing…';
      try {
        const res = await fetch(`/api/drafts/${encodeURIComponent(d.id)}/repolish`, {
          method: 'POST',
          headers: apiHeaders(true)
        });
        const data = await res.json();
        if (res.ok) {
          appState.userState = data.state;
          renderAllDynamicViews();
          announce('Draft re-polished cleanly!');
        }
      } finally {
        btn.disabled = false;
      }
    });

    card.querySelector('.js-vault-save').addEventListener('click', async () => {
      const res = await fetch(`/api/drafts/${encodeURIComponent(d.id)}`, {
        method: 'PUT',
        headers: apiHeaders(true),
        body: JSON.stringify({ polishedDraft: textarea.value, suggestedSection: sel.value })
      });
      const data = await res.json();
      if (res.ok) {
        appState.userState = data.state;
        renderAllDynamicViews();
        announce('Draft saved.');
      }
    });

    card.querySelector('.js-vault-plug-append').addEventListener('click', async () => {
      await fetch(`/api/drafts/${encodeURIComponent(d.id)}`, {
        method: 'PUT',
        headers: apiHeaders(true),
        body: JSON.stringify({ polishedDraft: textarea.value })
      });
      await handlePlugDraft(d.id, sel.value, 'append', true);
      switchView('form', true);
    });

    card.querySelector('.js-vault-plug-replace').addEventListener('click', async () => {
      await fetch(`/api/drafts/${encodeURIComponent(d.id)}`, {
        method: 'PUT',
        headers: apiHeaders(true),
        body: JSON.stringify({ polishedDraft: textarea.value })
      });
      await handlePlugDraft(d.id, sel.value, 'replace', true);
      switchView('form', true);
    });

    card.querySelector('.js-vault-delete').addEventListener('click', () => handleDeleteDraft(d.id));
    grid.appendChild(card);
  }
}

function renderApplicationForm() {
  const wrap = document.getElementById('application-form-sections');
  const picker = document.getElementById('form-draft-picker');
  wrap.innerHTML = '';
  picker.innerHTML = '';

  const formSections = appState.userState.formSections || {};

  for (const meta of appState.formSectionsMeta) {
    const current = formSections[meta.id] || { content: '' };
    const words = (current.content || '').trim().split(/\s+/).filter(Boolean).length;

    const card = document.createElement('section');
    card.className = `form-section-card ${appState.lastHighlightedSection === meta.id ? 'is-highlighted' : ''}`;
    card.id = `form-sec-${meta.id}`;
    card.innerHTML = `
      <div class="inline-card-header">
        <div>
          <h2 style="font-size:18.5px;">${escapeHtml(getSectionLabel(meta.id))}</h2>
          <p class="field-hint">${escapeHtml(meta.description)}</p>
        </div>
        <span class="pill-tag ${words > 0 ? '' : 'is-amber'}">${words} words • ${escapeHtml(meta.recommendedWords)}</span>
      </div>
      <label for="textarea-sec-${escapeHtml(meta.id)}" class="visually-hidden">${escapeHtml(getSectionLabel(meta.id))}</label>
      <textarea id="textarea-sec-${escapeHtml(meta.id)}" placeholder="Plug a draft from the right or write directly here…">${escapeHtml(current.content || '')}</textarea>
      <div class="plug-bar">
        <button type="button" class="btn-primary btn-sm js-save-section">Save</button>
        <button type="button" class="btn-ghost btn-sm js-copy-section">Copy</button>
      </div>
    `;

    const ta = card.querySelector('textarea');
    card.querySelector('.js-save-section').addEventListener('click', async () => {
      const res = await fetch(`/api/form-sections/${encodeURIComponent(meta.id)}`, {
        method: 'PUT',
        headers: apiHeaders(true),
        body: JSON.stringify({ content: ta.value })
      });
      const data = await res.json();
      if (res.ok) {
        appState.userState = data.state;
        updateCountsAndBadges();
        announce(`Saved "${getSectionLabel(meta.id)}".`);
      }
    });
    card.querySelector('.js-copy-section').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(ta.value);
        announce('Copied to clipboard!');
      } catch {
        announce('Select and copy text from the box.');
      }
    });
    wrap.appendChild(card);
  }

  const drafts = appState.userState.drafts || [];
  if (!drafts.length) {
    picker.innerHTML = `<p class="field-hint">No drafts saved yet. Share thoughts in Chat to plug them in here.</p>`;
    return;
  }

  for (const d of drafts) {
    const item = document.createElement('div');
    item.className = 'mini-card';
    const opts = appState.formSectionsMeta
      .map((sec) => `<option value="${escapeHtml(sec.id)}" ${sec.id === d.suggestedSection ? 'selected' : ''}>${escapeHtml(getSectionLabel(sec.id))}</option>`)
      .join('');
    item.innerHTML = `
      <h3>${d.isVoiceNote ? '🎙️ ' : ''}${escapeHtml(d.title)}</h3>
      <p>${escapeHtml((d.polishedDraft || d.rawThought).slice(0, 110))}…</p>
      <div class="plug-bar" style="margin-top:7px;">
        <select class="plug-select" style="flex:1; min-width:110px;" aria-label="Target section">${opts}</select>
        <button type="button" class="btn-primary btn-sm js-picker-plug">Plug</button>
      </div>
    `;
    const sel = item.querySelector('select');
    item.querySelector('.js-picker-plug').addEventListener('click', async () => {
      await handlePlugDraft(d.id, sel.value, 'append', true);
      document.getElementById(`form-sec-${sel.value}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    picker.appendChild(item);
  }
}

// ============================================================================
// 25 Universities Directory & Modals
// ============================================================================

async function handleToggleShortlist(uniId) {
  const res = await fetch('/api/shortlist/toggle', {
    method: 'POST',
    headers: apiHeaders(true),
    body: JSON.stringify({ universityId: uniId })
  });
  const data = await res.json();
  if (res.ok) {
    appState.userState = data.state;
    renderAllDynamicViews();
  }
}

function renderUniversitiesDirectory() {
  const grid = document.getElementById('universities-grid');
  const q = (document.getElementById('uni-search')?.value || '').trim().toLowerCase();
  const cat = document.getElementById('uni-category-filter')?.value || 'All';
  const region = document.getElementById('uni-region-filter')?.value || 'All';

  const filtered = appState.universities.filter((u) => {
    if (cat !== 'All' && u.category !== cat) return false;
    if (region !== 'All' && u.region !== region) return false;
    if (q) {
      const hay = `${u.name} ${u.city} ${u.state} ${u.category} ${u.streams.join(' ')} ${u.flagshipPrograms.join(' ')} ${u.entranceExams.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  grid.innerHTML = '';
  if (!filtered.length) {
    grid.innerHTML = `<div class="clean-card" style="grid-column:1/-1;"><p>No match in the 25-school database. Use the <strong>Live Lookup</strong> bar above to search any external Indian university!</p></div>`;
    return;
  }

  for (const u of filtered) {
    const isShort = appState.userState.shortlist.includes(u.id);
    const card = document.createElement('article');
    card.className = 'uni-card';
    card.innerHTML = `
      <div style="display:flex; justify-content:space-between; gap:8px; align-items:flex-start;">
        <div>
          <h2>${escapeHtml(u.name)}</h2>
          <p class="uni-meta">${escapeHtml(u.city)}, ${escapeHtml(u.state)}</p>
        </div>
        ${u.singleApplyyReady ? '<span class="pill-tag">Single Applyy</span>' : '<span class="pill-tag is-amber">Top 25</span>'}
      </div>
      <div class="uni-kv">
        <div><strong>Annual Total</strong>~₹${u.totalAnnualLakhs}L / yr</div>
        <div><strong>Entrance</strong>${escapeHtml(u.entranceExams[0])}</div>
      </div>
      <p style="font-size:13px; color:var(--neutral-700);">${escapeHtml(u.studentAndFamilyHighlights)}</p>
      <div class="uni-actions">
        <button type="button" class="btn-primary btn-sm js-dir-short">${isShort ? '✓ Shortlisted' : '+ Shortlist'}</button>
        <button type="button" class="btn-secondary btn-sm js-dir-detail">Details</button>
        <button type="button" class="btn-ghost btn-sm js-dir-ask">Ask in Chat</button>
      </div>
    `;

    card.querySelector('.js-dir-short').addEventListener('click', () => handleToggleShortlist(u.id));
    card.querySelector('.js-dir-detail').addEventListener('click', () => openSchoolDialog(u));
    card.querySelector('.js-dir-ask').addEventListener('click', () => {
      switchView('advisor');
      sendChat(`Tell me about ${u.name} fees, scholarships, deadlines, and placements`);
    });
    grid.appendChild(card);
  }
}

function openSchoolDialog(u) {
  const dialog = document.getElementById('school-dialog');
  document.getElementById('school-dialog-title').textContent = u.name;
  const body = document.getElementById('school-dialog-body');
  const sourcesHtml = Array.isArray(u.sources)
    ? `<p style="margin-top:12px;"><strong>Public Sources:</strong></p><div class="source-links-row">${u.sources.map((src) => `<a class="source-link" href="${safeUrl(src.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.label)} ↗</a>`).join('')}</div>`
    : '';

  body.innerHTML = `
    <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px;">
      <span class="pill-tag is-blue">${escapeHtml(u.category || '')}</span>
      <span class="pill-tag">${escapeHtml(u.city || '')}</span>
      ${u.nirfRank ? `<span class="pill-tag is-amber">${escapeHtml(u.nirfRank)}</span>` : ''}
    </div>
    <dl style="display:grid; gap:10px; margin:0; font-size:14px;">
      <div><dt style="font-weight:700; color:var(--green-700);">Official Fees</dt><dd style="margin:2px 0 0;">${escapeHtml(u.feesSummary || '')}</dd></div>
      <div><dt style="font-weight:700; color:var(--green-700);">Scholarships & Financial Aid</dt><dd style="margin:2px 0 0;">${escapeHtml(u.financialAid || '')}</dd></div>
      <div><dt style="font-weight:700; color:var(--green-700);">Admissions & Entrance Exams</dt><dd style="margin:2px 0 0;">${escapeHtml((u.entranceExams || []).join(', '))}${u.admissionProcess ? ` — ${escapeHtml(u.admissionProcess)}` : ''}</dd></div>
      <div><dt style="font-weight:700; color:var(--green-700);">Deadlines</dt><dd style="margin:2px 0 0;">${escapeHtml(u.deadlines || '')}</dd></div>
      <div><dt style="font-weight:700; color:var(--green-700);">Flagship Programs</dt><dd style="margin:2px 0 0;">${escapeHtml((u.flagshipPrograms || []).join(' • '))}</dd></div>
      <div><dt style="font-weight:700; color:var(--green-700);">Placements & Outcomes</dt><dd style="margin:2px 0 0;">${escapeHtml(u.placementsAndOutcomes || '')}</dd></div>
      <div><dt style="font-weight:700; color:var(--green-700);">Campus & Family Insights</dt><dd style="margin:2px 0 0;">${escapeHtml(u.campusVibe || '')} ${escapeHtml(u.studentAndFamilyHighlights || u.reviewConsensus || '')}</dd></div>
    </dl>
    ${sourcesHtml}
    <div class="plug-bar" style="margin-top:16px;">
      <a class="btn-primary btn-sm" href="${safeUrl(u.website)}" target="_blank" rel="noopener noreferrer">Official Website ↗</a>
      ${u.admissionsUrl ? `<a class="btn-secondary btn-sm" href="${safeUrl(u.admissionsUrl)}" target="_blank" rel="noopener noreferrer">Admissions Portal ↗</a>` : ''}
    </div>
  `;
  dialog.showModal();
}

function openCompareDialog(schools) {
  if (!schools || schools.length < 2) {
    announce('Shortlist at least 2 universities to compare.');
    return;
  }
  const dialog = document.getElementById('compare-dialog');
  document.getElementById('compare-dialog-title').textContent = `Compare: ${schools.map((s) => s.shortName || s.name).join(' vs ')}`;
  const body = document.getElementById('compare-dialog-body');
  body.innerHTML = '';
  body.appendChild(buildComparisonTableElement(schools));
  dialog.showModal();
}

// ============================================================================
// Resume Upload & Qualitative Profile Engine
// ============================================================================

function getQualitativeFormValues() {
  const fd = new FormData(document.getElementById('profile-qual-form'));
  return {
    budgetLakhs: fd.get('budgetLakhs') || '10',
    needFinancialAid: fd.get('needFinancialAid') || 'important',
    learningStyle: fd.get('learningStyle') || 'interdisciplinary',
    preferredRegion: fd.get('preferredRegion') || 'Any',
    campusVibe: fd.get('campusVibe') || 'residential',
    familyPriority: fd.get('familyPriority') || 'balanced',
    notes: fd.get('notes') || ''
  };
}

function renderParsedProfileSummary() {
  const box = document.getElementById('parsed-profile-summary');
  const p = appState.userState.studentProfile || {};
  if (!p.resumeFileName && !p.grade12Percent && !(p.interests && p.interests.length)) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = `
    <div class="mini-card" style="background:var(--green-50); border-color:var(--green-200);">
      <h3>Extracted Profile</h3>
      <p>
        ${p.fullName ? `<strong>${escapeHtml(p.fullName)}</strong> • ` : ''}
        <strong>${escapeHtml(p.board || 'High School')}</strong>
        ${p.grade12Percent ? ` (${escapeHtml(p.grade12Percent)}%)` : ''}
        ${p.stream ? ` • ${escapeHtml(p.stream)}` : ''}
      </p>
      ${p.entranceScores ? `<p><strong>Test Scores:</strong> ${escapeHtml(p.entranceScores)}</p>` : ''}
      ${p.interests?.length ? `<p><strong>Interests:</strong> ${escapeHtml(p.interests.join(', '))}</p>` : ''}
      ${p.resumeFileName ? `<p class="field-hint" style="margin-top:4px;">Source: ${escapeHtml(p.resumeFileName)}</p>` : ''}
    </div>
  `;
}

async function submitResumeAndRecommend(file = null) {
  const qualitative = getQualitativeFormValues();
  const pasteText = (document.getElementById('profile-paste-text')?.value || '').trim();
  const activeFile = file || appState.pendingResumeFile;

  switchView('advisor');
  if (activeFile) {
    appendMessage({ role: 'user', text: `📎 Uploaded resume: ${activeFile.name}`, lang: appState.lang });
  } else {
    appendMessage({ role: 'user', text: 'Recommend top universities based on my profile and preferences', lang: appState.lang });
  }
  showTypingIndicator();

  try {
    let data;
    if (activeFile || pasteText) {
      const fd = new FormData();
      if (activeFile) fd.append('resume', activeFile);
      if (pasteText) fd.append('profileText', pasteText);
      fd.append('qualitative', JSON.stringify(qualitative));
      fd.append('lang', appState.lang);

      const res = await fetch('/api/upload-resume', { method: 'POST', headers: apiHeaders(false), body: fd });
      data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Resume analysis failed');
    } else {
      const res = await fetch('/api/recommend', {
        method: 'POST',
        headers: apiHeaders(true),
        body: JSON.stringify({ profile: appState.userState.studentProfile || {}, qualitative, lang: appState.lang })
      });
      data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Recommendation failed');
    }

    hideTypingIndicator();
    appState.pendingResumeFile = null;
    if (data.state) {
      appState.userState = data.state;
      renderAllDynamicViews();
    }

    const p = data.profile || {};
    const intro = appState.lang === 'hi'
      ? `मैंने आपकी प्रोफ़ाइल (${p.resumeFileName || 'प्रोफ़ाइल'}${p.grade12Percent ? ` • ${p.grade12Percent}%` : ''}${p.interests?.length ? ` • रुचियाँ: ${p.interests.join(', ')}` : ''}) और प्राथमिकताओं (बजट ₹${qualitative.budgetLakhs}L/वर्ष) के आधार पर आपके लिए **Reach, Match और Safety** विश्वविद्यालय चुने हैं:`
      : appState.lang === 'hinglish'
        ? `Maine aapka resume/profile (${p.resumeFileName || 'Profile'}${p.grade12Percent ? ` • ${p.grade12Percent}%` : ''}${p.interests?.length ? ` • Interests: ${p.interests.join(', ')}` : ''}) aur preferences (Budget ₹${qualitative.budgetLakhs}L/yr) analyze kar liye hain! Aapke best **Reach, Match & Safety** colleges:`
        : `Based on your profile (${p.resumeFileName || 'Profile Summary'}${p.grade12Percent ? ` • ${p.grade12Percent}%` : ''}${p.interests?.length ? ` • Interests: ${p.interests.join(', ')}` : ''}) and qualitative preferences (Budget ~₹${qualitative.budgetLakhs}L/yr), here are your tailored **Reach, Match & Safety** schools:`;

    appendMessage({
      role: 'bot',
      text: intro,
      lang: appState.lang,
      recommendations: data.recommendations,
      suggestedPrompts: [
        `Compare ${data.recommendations[0]?.university.shortName} vs ${data.recommendations[1]?.university.shortName}`,
        'Save a thought from my profile to Drafts Vault'
      ]
    });
    announce('Generated personalized school recommendations!');
  } catch (err) {
    hideTypingIndicator();
    appendMessage({ role: 'bot', text: `Could not analyze profile: ${err.message}` });
  }
}

// ============================================================================
// Voice Thought Recording (MediaRecorder + Multilingual Web Speech API)
// ============================================================================

function getVoiceElements(surface) {
  return {
    btn: document.getElementById(`${surface}-voice-btn`),
    btnText: document.getElementById(`${surface}-voice-text`),
    bar: document.getElementById(`${surface}-voice-bar`),
    status: document.getElementById(`${surface}-voice-status`),
    timer: document.getElementById(`${surface}-voice-timer`),
    langTag: document.getElementById(`${surface}-voice-lang-tag`),
    transcriptEl: document.getElementById(`${surface}-voice-transcript`),
    hintEl: document.getElementById(`${surface}-voice-hint`),
    saveBtn: document.getElementById(`${surface}-voice-save`)
  };
}

function pickSupportedAudioMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

function cleanupVoiceResources() {
  if (voiceRecorder.timerId) {
    clearInterval(voiceRecorder.timerId);
    voiceRecorder.timerId = null;
  }
  if (voiceRecorder.recognition) {
    try {
      voiceRecorder.recognition.onend = null;
      voiceRecorder.recognition.stop();
    } catch { /* ignore */ }
    voiceRecorder.recognition = null;
  }
  if (voiceRecorder.stream) {
    voiceRecorder.stream.getTracks().forEach((track) => track.stop());
    voiceRecorder.stream = null;
  }
  voiceRecorder.mediaRecorder = null;
}

function resetVoiceUi(surface) {
  const s = UI_STRINGS[appState.lang] || UI_STRINGS.en;
  const ui = getVoiceElements(surface);
  if (ui.bar) ui.bar.hidden = true;
  if (ui.btn) ui.btn.setAttribute('aria-pressed', 'false');
  if (ui.btnText) ui.btnText.textContent = s.voiceRecordBtn;
  if (ui.saveBtn) ui.saveBtn.disabled = false;
  if (ui.timer) ui.timer.textContent = '00:00';
}

function getCombinedVoiceTranscript() {
  return [
    voiceRecorder.committedTranscript,
    voiceRecorder.finalTranscript,
    voiceRecorder.interimTranscript
  ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function startSpeechRecognitionInstance(speechLang, ui, allowFallbackReleaseMic, isAndroid) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) return null;

  const rec = new SpeechRec();
  // Android Chrome continuous=true frequently drops/duplicates results; single-utterance restart loop is far more reliable on Android
  rec.continuous = !isAndroid;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  rec.lang = speechLang;

  rec.onresult = (event) => {
    let sessionFinal = '';
    let sessionInterim = '';
    for (let i = 0; i < event.results.length; i += 1) {
      const piece = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) sessionFinal += `${piece} `;
      else sessionInterim += piece;
    }
    voiceRecorder.finalTranscript = sessionFinal.trim();
    voiceRecorder.interimTranscript = sessionInterim.trim();
    const combined = getCombinedVoiceTranscript();
    if (ui.transcriptEl && combined) {
      ui.transcriptEl.value = combined;
    }
  };

  rec.onerror = (event) => {
    const errCode = event?.error || '';
    if (errCode === 'no-speech') return;
    if ((errCode === 'audio-capture' || errCode === 'aborted') && allowFallbackReleaseMic && voiceRecorder.stream) {
      try {
        if (voiceRecorder.mediaRecorder && voiceRecorder.mediaRecorder.state !== 'inactive') {
          voiceRecorder.mediaRecorder.stop();
        }
      } catch { /* ignore */ }
      voiceRecorder.stream.getTracks().forEach((t) => t.stop());
      voiceRecorder.stream = null;
      voiceRecorder.mediaRecorder = null;
      voiceRecorder.chunks = [];
    } else if (ui.hintEl) {
      ui.hintEl.textContent = `Speech note (${errCode}) — you can also tap the box above and use keyboard mic 🎙️ or type directly.`;
    }
  };

  rec.onend = () => {
    // Commit BOTH final AND any remaining interim speech so Android never loses spoken words on pause/restart!
    const pending = voiceRecorder.finalTranscript || voiceRecorder.interimTranscript;
    if (pending) {
      if (!voiceRecorder.committedTranscript.endsWith(pending)) {
        voiceRecorder.committedTranscript = [voiceRecorder.committedTranscript, pending].filter(Boolean).join(' ').trim();
      }
      voiceRecorder.finalTranscript = '';
      voiceRecorder.interimTranscript = '';
      if (ui.transcriptEl) ui.transcriptEl.value = voiceRecorder.committedTranscript;
    }
    if (voiceRecorder.active && voiceRecorder.recognition === rec) {
      setTimeout(() => {
        if (voiceRecorder.active && voiceRecorder.recognition === rec) {
          try { rec.start(); } catch { /* ignore */ }
        }
      }, 150);
    }
  };

  try {
    rec.start();
    return rec;
  } catch (err) {
    if (ui.hintEl) ui.hintEl.textContent = `Could not start speech recognition: ${err.message}`;
    return null;
  }
}

async function startVoiceThoughtRecording(surface) {
  if (voiceRecorder.active) {
    if (voiceRecorder.surface === surface) {
      await stopAndSaveVoiceThought();
      return;
    }
    cancelVoiceThoughtRecording();
  }

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const supportsMediaRecorder = Boolean(navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined');
  if (!SpeechRec && !supportsMediaRecorder) {
    announce('Your browser does not support voice recording. Try Chrome, Edge, or Safari.');
    return;
  }

  const s = UI_STRINGS[appState.lang] || UI_STRINGS.en;
  const ui = getVoiceElements(surface);
  const speechLang = appState.lang === 'hi' ? 'hi-IN' : 'en-IN';
  const isAndroid = /Android/i.test(navigator.userAgent);
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const hasGeminiAudioAI = Boolean(appState.geminiKey || appState.hasServerGeminiKey);

  // On Android (Chrome & PWA), holding getUserMedia simultaneously locks the hardware mic away from SpeechRecognition.
  // Give SpeechRecognition 100% exclusive mic access on Android when available so spoken words are always captured!
  const shouldRecordAudio = supportsMediaRecorder && (!isAndroid || !SpeechRec);

  try {
    voiceRecorder.active = true;
    voiceRecorder.surface = surface;
    voiceRecorder.chunks = [];
    voiceRecorder.committedTranscript = '';
    voiceRecorder.finalTranscript = '';
    voiceRecorder.interimTranscript = '';
    voiceRecorder.startedAt = Date.now();
    voiceRecorder.mimeType = '';

    if (ui.transcriptEl) ui.transcriptEl.value = '';
    if (ui.hintEl) ui.hintEl.textContent = '';

    // Start SpeechRecognition SYNCHRONOUSLY inside the user tap gesture BEFORE any await!
    if (SpeechRec && (!isIOS || !window.navigator.standalone)) {
      voiceRecorder.recognition = startSpeechRecognitionInstance(speechLang, ui, !hasGeminiAudioAI, isAndroid);
    }

    if (shouldRecordAudio) {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = pickSupportedAudioMime();
      const mr = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);

      voiceRecorder.stream = stream;
      voiceRecorder.mediaRecorder = mr;
      voiceRecorder.mimeType = mr.mimeType || preferredMime || '';

      mr.addEventListener('dataavailable', (e) => {
        if (e.data && e.data.size > 0) {
          if (e.data.type) voiceRecorder.mimeType = e.data.type;
          voiceRecorder.chunks.push(e.data);
        }
      });
      mr.start(250);
    }

    if (ui.bar) ui.bar.hidden = false;
    if (ui.btn) ui.btn.setAttribute('aria-pressed', 'true');
    if (ui.btnText) ui.btnText.textContent = s.voiceRecordingActive;
    if (ui.status) ui.status.textContent = s.voiceRecordingActive;
    if (ui.langTag) ui.langTag.textContent = speechLang;
    if (ui.hintEl && !ui.hintEl.textContent) {
      ui.hintEl.textContent = voiceRecorder.recognition
        ? (isAndroid ? 'Live Android speech capture active — speak naturally and watch your words appear above.' : 'Listening… speak naturally in English, Hinglish, or हिन्दी.')
        : hasGeminiAudioAI
          ? 'Audio recording active — Gemini will transcribe and polish when you tap Stop & Save.'
          : 'Audio recording active — you can also type/dictate notes in the box above, or add a Gemini key in AI Mode for automatic audio transcription.';
    }

    voiceRecorder.timerId = setInterval(() => {
      const elapsed = Math.floor((Date.now() - voiceRecorder.startedAt) / 1000);
      if (ui.timer) ui.timer.textContent = formatDuration(elapsed);
    }, 500);
  } catch (err) {
    cleanupVoiceResources();
    voiceRecorder.active = false;
    resetVoiceUi(surface);
    announce(`Microphone unavailable: ${err.message}`);
  }
}

function cancelVoiceThoughtRecording() {
  if (!voiceRecorder.active) return;
  const surface = voiceRecorder.surface;
  voiceRecorder.active = false;
  try {
    if (voiceRecorder.mediaRecorder && voiceRecorder.mediaRecorder.state !== 'inactive') {
      voiceRecorder.mediaRecorder.stop();
    }
  } catch { /* ignore */ }
  cleanupVoiceResources();
  voiceRecorder.chunks = [];
  voiceRecorder.committedTranscript = '';
  voiceRecorder.finalTranscript = '';
  voiceRecorder.interimTranscript = '';
  voiceRecorder.surface = null;
  resetVoiceUi(surface);
  announce('Voice recording cancelled.');
}

async function stopAndSaveVoiceThought() {
  if (!voiceRecorder.active) return;
  const surface = voiceRecorder.surface;
  const ui = getVoiceElements(surface);
  if (ui.saveBtn) ui.saveBtn.disabled = true;
  if (ui.status) ui.status.textContent = 'Finalizing & saving…';

  const durationSec = Math.max(1, Math.round((Date.now() - voiceRecorder.startedAt) / 1000));
  const mr = voiceRecorder.mediaRecorder;
  const rec = voiceRecorder.recognition;
  const manualBoxText = (ui.transcriptEl?.value || '').trim();
  voiceRecorder.active = false;

  // 1. Gracefully stop SpeechRecognition FIRST and wait up to 600ms for Android to flush the last phrase!
  if (rec) {
    await new Promise((resolve) => {
      const done = () => {
        clearTimeout(timeout);
        resolve();
      };
      const timeout = setTimeout(done, 600);
      const prevOnEnd = rec.onend;
      rec.onend = () => {
        if (typeof prevOnEnd === 'function') prevOnEnd();
        done();
      };
      try { rec.stop(); } catch { done(); }
    });
    voiceRecorder.recognition = null;
  }

  // 2. Stop MediaRecorder cleanly and collect final audio chunk
  let audioBlob = null;
  if (mr) {
    audioBlob = await new Promise((resolve) => {
      const finish = () => {
        const type = voiceRecorder.mimeType || mr.mimeType || 'audio/webm';
        resolve(voiceRecorder.chunks.length ? new Blob(voiceRecorder.chunks, { type }) : null);
      };
      if (mr.state === 'inactive') {
        finish();
        return;
      }
      mr.addEventListener('stop', finish, { once: true });
      try {
        if (typeof mr.requestData === 'function') mr.requestData();
        mr.stop();
      } catch {
        finish();
      }
    });
  }

  // Prefer the longer of live speech buffer or user-edited textarea
  const speechTranscript = getCombinedVoiceTranscript();
  const transcript = manualBoxText.length >= speechTranscript.length ? manualBoxText : speechTranscript;
  const actualMime = (audioBlob?.type || voiceRecorder.mimeType || 'audio/webm').toLowerCase();

  cleanupVoiceResources();
  voiceRecorder.surface = null;
  resetVoiceUi(surface);

  if (!transcript && (!audioBlob || audioBlob.size === 0)) {
    announce('No speech was detected. Please check microphone permission in Android site settings and try again.');
    return;
  }

  try {
    const ext = actualMime.includes('mp4') || actualMime.includes('m4a')
      ? 'mp4'
      : actualMime.includes('ogg')
        ? 'ogg'
        : 'webm';
    const fd = new FormData();
    if (audioBlob && audioBlob.size > 0) {
      fd.append('audio', audioBlob, `thought.${ext}`);
    }
    fd.append('transcript', transcript);
    fd.append('durationSec', String(durationSec));
    fd.append('lang', appState.lang);

    if (surface === 'chat') {
      appendMessage({
        role: 'user',
        text: transcript ? `🎙️ Voice Thought (${formatDuration(durationSec)}): "${transcript}"` : `🎙️ Recorded Voice Thought (${formatDuration(durationSec)})`,
        lang: appState.lang
      });
      showTypingIndicator();
    }

    const res = await fetch('/api/drafts/voice', { method: 'POST', headers: apiHeaders(false), body: fd });
    const data = await res.json();
    if (surface === 'chat') hideTypingIndicator();
    if (!res.ok) throw new Error(data.error || 'Could not save voice thought');

    if (data.state) {
      appState.userState = data.state;
      renderAllDynamicViews();
    }

    if (surface === 'chat') {
      appendMessage({ role: 'bot', text: data.reply, lang: data.lang || appState.lang, savedDraft: data.draft });
    }
    announce(`Saved voice thought "${data.draft.title}" to Drafts Vault!`);
  } catch (err) {
    if (surface === 'chat') {
      hideTypingIndicator();
      appendMessage({ role: 'bot', text: `Voice save error: ${err.message}` });
    }
    announce(`Voice save error: ${err.message}`);
  }
}

// ============================================================================
// Master Render & Event Wiring
// ============================================================================

function renderAllDynamicViews() {
  updateCountsAndBadges();
  renderParsedProfileSummary();
  renderUniversitiesDirectory();
  renderDraftsVault();
  renderApplicationForm();
}

function wireEvents() {
  // Collapsible Left Menu + Mobile Drawer
  document.getElementById('sidebar-toggle-btn').addEventListener('click', toggleSidebar);
  document.getElementById('mobile-menu-btn').addEventListener('click', openMobileDrawer);
  document.getElementById('sidebar-backdrop').addEventListener('click', () => closeMobileDrawer(true));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('sidebar-mobile-open')) {
      closeMobileDrawer(true);
    }
  });
  MOBILE_MQ.addEventListener('change', (e) => {
    if (!e.matches) closeMobileDrawer(false);
  });

  // Sidebar Navigation & New Chat
  document.querySelectorAll('.side-nav-item[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view, true));
  });
  document.getElementById('brand-home').addEventListener('click', (e) => {
    e.preventDefault();
    switchView('advisor', true);
  });
  document.getElementById('new-chat-btn').addEventListener('click', resetNewChat);

  // Language Switcher
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyLanguage(btn.dataset.lang);
      renderAllDynamicViews();
      announce(`Language: ${btn.textContent}`);
    });
  });

  // Thought Mode Toggle
  const thoughtBtn = document.getElementById('thought-mode-btn');
  thoughtBtn.addEventListener('click', () => {
    appState.thoughtMode = !appState.thoughtMode;
    thoughtBtn.setAttribute('aria-pressed', String(appState.thoughtMode));
    const s = UI_STRINGS[appState.lang] || UI_STRINGS.en;
    document.getElementById('thought-mode-text').textContent = appState.thoughtMode ? s.thoughtToggleActive : s.thoughtToggle;
  });

  // Voice Recording Controls (Chat + Drafts Vault)
  document.getElementById('chat-voice-btn').addEventListener('click', () => startVoiceThoughtRecording('chat'));
  document.getElementById('chat-voice-save').addEventListener('click', () => stopAndSaveVoiceThought());
  document.getElementById('chat-voice-cancel').addEventListener('click', () => cancelVoiceThoughtRecording());
  document.getElementById('vault-voice-btn').addEventListener('click', () => startVoiceThoughtRecording('vault'));
  document.getElementById('vault-voice-save').addEventListener('click', () => stopAndSaveVoiceThought());
  document.getElementById('vault-voice-cancel').addEventListener('click', () => cancelVoiceThoughtRecording());

  // Auto-growing Chat Textarea + IME-safe Enter Submit
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');
  chatInput.addEventListener('input', () => {
    chatInput.style.height = 'auto';
    chatInput.style.height = `${Math.min(chatInput.scrollHeight, 150)}px`;
  });
  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = chatInput.value.trim();
    if (!val) return;
    chatInput.value = '';
    chatInput.style.height = 'auto';
    sendChat(val);
  });
  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      chatForm.requestSubmit();
    }
  });

  // Quick Resume Upload from Chat Composer
  const quickResumeInput = document.getElementById('quick-resume-input');
  document.getElementById('chat-upload-trigger').addEventListener('click', () => quickResumeInput.click());
  quickResumeInput.addEventListener('change', () => {
    const file = quickResumeInput.files?.[0];
    if (file) {
      document.getElementById('resume-file-status').textContent = `Uploaded: ${file.name}`;
      submitResumeAndRecommend(file);
      quickResumeInput.value = '';
    }
  });

  // Profile View Resume Upload + Drag & Drop
  const profileFileInput = document.getElementById('profile-resume-file');
  const dropzone = document.getElementById('resume-dropzone');
  document.getElementById('choose-resume-btn').addEventListener('click', () => profileFileInput.click());
  profileFileInput.addEventListener('change', () => {
    const file = profileFileInput.files?.[0];
    if (file) {
      appState.pendingResumeFile = file;
      document.getElementById('resume-file-status').textContent = `Ready: ${file.name}`;
    }
  });
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('is-dragover'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      appState.pendingResumeFile = file;
      document.getElementById('resume-file-status').textContent = `Ready: ${file.name}`;
    }
  });
  document.getElementById('profile-qual-form').addEventListener('submit', (e) => {
    e.preventDefault();
    submitResumeAndRecommend();
  });

  // Directory Filter & Live External Lookup
  ['uni-search', 'uni-category-filter', 'uni-region-filter'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderUniversitiesDirectory);
    document.getElementById(id).addEventListener('change', renderUniversitiesDirectory);
  });
  document.getElementById('uni-filter-form').addEventListener('submit', (e) => { e.preventDefault(); renderUniversitiesDirectory(); });
  document.getElementById('dir-compare-selected-btn').addEventListener('click', () => {
    const selected = appState.userState.shortlist.map((id) => appState.universities.find((u) => u.id === id)).filter(Boolean);
    openCompareDialog(selected);
  });
  document.getElementById('dir-external-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const schoolName = document.getElementById('dir-external-school').value.trim();
    const compareAgainstId = document.getElementById('dir-compare-against').value;
    if (!schoolName) return;
    const compareUni = appState.universities.find((u) => u.id === compareAgainstId);
    switchView('advisor');
    if (compareUni) await sendChat(`Compare ${compareUni.name} vs ${schoolName} using official website and public reviews`);
    else await sendChat(`Tell me about ${schoolName} fees, admission process, and public student reviews`);
  });

  // Manual Draft Save
  document.getElementById('manual-draft-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ta = document.getElementById('manual-thought-input');
    const rawThought = ta.value.trim();
    if (!rawThought) return;
    const res = await fetch('/api/drafts', {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({ rawThought, lang: appState.lang })
    });
    const data = await res.json();
    if (res.ok) {
      ta.value = '';
      appState.userState = data.state;
      renderAllDynamicViews();
      announce('Saved to Drafts Vault!');
    }
  });

  // Export Common Application Packet
  document.getElementById('export-form-btn').addEventListener('click', () => {
    const sections = appState.userState.formSections || {};
    const lines = [
      'SINGLE APPLYY — COMMON APPLICATION PACKET',
      `Exported: ${new Date().toLocaleString()}`,
      `Shortlisted Universities: ${(appState.userState.shortlist || []).map((id) => appState.universities.find((u) => u.id === id)?.name || id).join(', ')}`,
      '========================================================================\n'
    ];
    for (const meta of appState.formSectionsMeta) {
      lines.push(`## ${meta.label}`);
      lines.push((sections[meta.id]?.content || '').trim() || '(Not yet filled)');
      lines.push('\n------------------------------------------------------------------------\n');
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SingleApplyy-Common-Application.txt';
    a.click();
    URL.revokeObjectURL(url);
    announce('Downloaded Application Packet!');
  });

  // Settings Modal
  const settingsDialog = document.getElementById('settings-dialog');
  document.getElementById('open-settings-btn').addEventListener('click', () => {
    document.getElementById('gemini-key-input').value = appState.geminiKey;
    settingsDialog.showModal();
  });
  document.getElementById('clear-key-btn').addEventListener('click', () => {
    appState.geminiKey = '';
    localStorage.removeItem('sa_gemini_key');
    document.getElementById('gemini-key-input').value = '';
    updateAiModeIndicator();
    settingsDialog.close();
    announce('Switched to Built-in AI Mode.');
  });
  document.getElementById('settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    appState.geminiKey = document.getElementById('gemini-key-input').value.trim();
    if (appState.geminiKey) localStorage.setItem('sa_gemini_key', appState.geminiKey);
    else localStorage.removeItem('sa_gemini_key');
    updateAiModeIndicator();
    settingsDialog.close();
    announce(appState.geminiKey ? 'Gemini Live Grounding key saved.' : 'Using Built-in AI Mode.');
  });
}

// ============================================================================
// Progressive Web App (Service Worker, Web Install API + Fallback, Offline)
// ============================================================================

function initPwa() {
  // 1. Register Service Worker for offline app shell & auto-refresh when a new SW replaces an older one
  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshed = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !refreshed) {
        refreshed = true;
        window.location.reload();
      }
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((reg) => {
        reg.update().catch(() => {});
      }).catch((err) => {
        console.warn('Service worker registration skipped:', err.message);
      });
    });
  }

  // 2. Online / Offline banner state
  const offlineBanner = document.getElementById('offline-banner');
  const syncNetworkState = () => {
    if (offlineBanner) offlineBanner.hidden = navigator.onLine;
  };
  window.addEventListener('online', () => {
    syncNetworkState();
    announce('You are back online.');
  });
  window.addEventListener('offline', () => {
    syncNetworkState();
    announce('You are offline. Cached schools and drafts remain available.');
  });
  syncNetworkState();

  // 3. In-Page Web App Installation (Web Install API -> beforeinstallprompt fallback)
  const installButton = document.getElementById('install-app-btn');
  if (!installButton) return;

  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (isStandalone) {
    installButton.hidden = true;
    return;
  }

  const supportsWebInstall = typeof Navigator !== 'undefined' && typeof Navigator.prototype.install === 'function';
  let deferredInstallPrompt;

  if (supportsWebInstall) {
    installButton.hidden = false;
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (!supportsWebInstall) {
      installButton.hidden = false;
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = undefined;
    installButton.hidden = true;
    announce('Simple Applyy Buddy was installed!');
  });

  installButton.addEventListener('click', async () => {
    if (installButton.getAttribute('aria-disabled') === 'true') return;
    // Use aria-disabled instead of disabled so focus is preserved during installation
    installButton.setAttribute('aria-disabled', 'true');

    try {
      if (supportsWebInstall) {
        await navigator.install();
        installButton.hidden = true;
        announce('Simple Applyy Buddy was installed or opened.');
      } else if (deferredInstallPrompt) {
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = undefined;
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        announce(outcome === 'accepted' ? 'Simple Applyy Buddy was installed!' : 'Installation canceled.');
        if (!deferredInstallPrompt) {
          installButton.hidden = true;
        }
      }
    } catch (error) {
      if (error.name === 'AbortError') {
        announce('Installation was canceled.');
      } else {
        announce('Installation could not start.');
        console.error(error);
      }
    } finally {
      installButton.removeAttribute('aria-disabled');
    }
  });
}

async function init() {
  initDialogFallbacks();
  wireEvents();
  initPwa();

  try {
    const res = await fetch('/api/bootstrap');
    const data = await res.json();
    appState.universities = data.universities || [];
    appState.formSectionsMeta = data.formSectionsMeta || [];
    appState.userState = data.state || appState.userState;
    appState.hasServerGeminiKey = Boolean(data.hasServerGeminiKey);

    applyLanguage('en');
    renderAllDynamicViews();

    // Honor PWA app-shortcut launch URLs (e.g. /?view=drafts or /?view=universities)
    const launchView = new URLSearchParams(window.location.search).get('view');
    if (launchView && ['advisor', 'universities', 'drafts', 'form', 'profile'].includes(launchView)) {
      switchView(launchView);
    }
  } catch (err) {
    appendMessage({ role: 'bot', text: `Could not connect to Single Applyy server: ${err.message}` });
  }
}

init();
