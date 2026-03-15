/* ════════════════════════════════════════════════════════════════════════════
   JobMatch AI – Frontend Application
   ════════════════════════════════════════════════════════════════════════════ */

'use strict';

// ─── Application State ────────────────────────────────────────────────────────
const state = {
  jobs:         [],
  filtered:     [],
  resume:       '',
  apifyKey:     '',
  serverUrl:    '',
  linkedinActor: 'bebity/linkedin-jobs-scraper',
  naukriActor:   'curious_coder/naukri-com-job-scraper',
  sortBy:       'relevancy',
  minScore:     0,
};

// ─── Utility: HTML escape ─────────────────────────────────────────────────────
function esc(str) {
  const d = document.createElement('div');
  d.textContent = String(str || '');
  return d.innerHTML;
}

// ─── Utility: Toast notification ─────────────────────────────────────────────
function toast(msg, type = 'info', duration = 4000) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), duration);
}

// ─── Utility: Relative time ───────────────────────────────────────────────────
function relTime(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d)) return dateStr;
  const diffH = Math.floor((Date.now() - d) / 3600000);
  if (diffH < 1)  return 'Just now';
  if (diffH < 24) return `${diffH}h ago`;
  const diffD = Math.floor(diffH / 24);
  if (diffD < 30) return `${diffD}d ago`;
  return d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' });
}

// ─── Score grade ──────────────────────────────────────────────────────────────
function gradeOf(score) {
  if (score >= 70) return 'excellent';
  if (score >= 50) return 'good';
  if (score >= 30) return 'fair';
  return 'low';
}

function gradeLabel(score) {
  if (score >= 70) return 'Excellent Match';
  if (score >= 50) return 'Good Match';
  if (score >= 30) return 'Fair Match';
  return 'Low Match';
}

// ─── Loading overlay ──────────────────────────────────────────────────────────
let progressTimer = null;

function showLoading(step = 'Starting...', hint = '') {
  document.getElementById('loadingOverlay').classList.remove('hidden');
  document.getElementById('loadingStep').textContent = step;
  document.getElementById('loadingHint').textContent = hint || 'Actor runs typically take 1–3 minutes';

  let pct = 5;
  clearInterval(progressTimer);
  progressTimer = setInterval(() => {
    pct = Math.min(pct + (Math.random() * 3), 88);
    document.getElementById('progressBar').style.width = pct + '%';
  }, 800);
}

function updateLoading(step, hint) {
  document.getElementById('loadingStep').textContent = step;
  if (hint) document.getElementById('loadingHint').textContent = hint;
}

function hideLoading() {
  clearInterval(progressTimer);
  document.getElementById('progressBar').style.width = '100%';
  setTimeout(() => {
    document.getElementById('loadingOverlay').classList.add('hidden');
    document.getElementById('progressBar').style.width = '0%';
  }, 350);
}

// ─── Modal management ─────────────────────────────────────────────────────────
function openModal(id)  { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

// ─── Persist state ────────────────────────────────────────────────────────────
function save() {
  localStorage.setItem('resume',        state.resume);
  localStorage.setItem('apifyKey',      state.apifyKey);
  localStorage.setItem('serverUrl',     state.serverUrl);
  localStorage.setItem('linkedinActor', state.linkedinActor);
  localStorage.setItem('naukriActor',   state.naukriActor);
}

function load() {
  state.resume        = localStorage.getItem('resume')        || '';
  state.apifyKey      = localStorage.getItem('apifyKey')      || '';
  state.serverUrl     = localStorage.getItem('serverUrl')     || '';
  state.linkedinActor = localStorage.getItem('linkedinActor') || 'bebity/linkedin-jobs-scraper';
  state.naukriActor   = localStorage.getItem('naukriActor')   || 'curious_coder/naukri-com-job-scraper';

  document.getElementById('resumeText').value    = state.resume;
  document.getElementById('apifyKey').value      = state.apifyKey;
  document.getElementById('serverUrl').value     = state.serverUrl;
  document.getElementById('linkedinActorId').value = state.linkedinActor;
  document.getElementById('naukriActorId').value   = state.naukriActor;

  updateResumeStatus();
}

function updateResumeStatus() {
  const el = document.getElementById('resumeStatus');
  if (state.resume && state.resume.trim().length > 50) {
    el.textContent = 'Resume Ready';
    el.className = 'resume-status has-resume';
  } else {
    el.textContent = 'No Resume';
    el.className = 'resume-status no-resume';
  }
}

// ─── API call helper ──────────────────────────────────────────────────────────
async function apiPost(endpoint, body) {
  const base = (state.serverUrl || '').replace(/\/$/, '');
  const res  = await fetch(`${base}${endpoint}`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`HTTP ${res.status}: ${txt.slice(0, 200)}`);
  }
  return res.json();
}

// ─── Render job cards ─────────────────────────────────────────────────────────
function renderCard(job) {
  const grade = gradeOf(job.relevancyScore);
  const topKws = (job.matchedKeywords || []).slice(0, 4);
  const moreKw = Math.max(0, (job.matchedKeywords || []).length - 4);
  const srcLabel = job.source === 'linkedin' ? 'LinkedIn' : 'Naukri';

  return `
<div class="job-card" data-id="${esc(job.id)}" role="button" tabindex="0">
  <div class="jc-top">
    <div class="jc-source-row">
      <span class="src-chip ${job.source}">${srcLabel}</span>
    </div>
    <div class="score-ring">
      <div class="score-circle ${grade}">${job.relevancyScore}%</div>
      <span class="score-lbl">Match</span>
    </div>
  </div>

  <div class="jc-title">${esc(job.title || 'Untitled Role')}</div>
  <div class="jc-company">🏢 ${esc(job.company || 'Unknown Company')}</div>

  <div class="jc-meta">
    ${job.location  ? `<span class="jc-meta-item">📍 ${esc(job.location)}</span>` : ''}
    ${job.jobType   ? `<span class="jc-meta-item">💼 ${esc(job.jobType)}</span>`  : ''}
    ${job.salary    ? `<span class="jc-meta-item">💰 ${esc(job.salary)}</span>`   : ''}
    ${job.experience ? `<span class="jc-meta-item">📈 ${esc(job.experience)}</span>` : ''}
  </div>

  ${topKws.length ? `
  <div class="jc-skills">
    ${topKws.map(k => `<span class="skill-tag matched">${esc(k)}</span>`).join('')}
    ${moreKw ? `<span class="skill-tag">+${moreKw} more</span>` : ''}
  </div>` : ''}

  <div class="jc-footer">
    <span class="jc-date">📅 ${relTime(job.postedDate)}</span>
    ${job.url
      ? `<a class="apply-chip ${job.source}"
            href="${esc(job.url)}"
            target="_blank" rel="noopener"
            onclick="event.stopPropagation()">
           Apply on ${srcLabel} →
         </a>`
      : `<span class="jc-date">No link available</span>`
    }
  </div>
</div>`;
}

// ─── Render all jobs ──────────────────────────────────────────────────────────
function renderJobs() {
  // Filter
  state.filtered = state.jobs.filter(j => j.relevancyScore >= state.minScore);

  // Sort
  if (state.sortBy === 'relevancy') {
    state.filtered.sort((a, b) => b.relevancyScore - a.relevancyScore);
  } else if (state.sortBy === 'date') {
    state.filtered.sort((a, b) => new Date(b.postedDate || 0) - new Date(a.postedDate || 0));
  } else if (state.sortBy === 'company') {
    state.filtered.sort((a, b) => (a.company || '').localeCompare(b.company || ''));
  }

  const grid = document.getElementById('jobsGrid');

  if (!state.filtered.length) {
    const msg = state.jobs.length
      ? `No jobs score ≥ ${state.minScore}% — try lowering the filter.`
      : 'No jobs to show. Run a search above.';
    grid.innerHTML = `
      <div class="empty-state">
        <div class="empty-emoji">🔍</div>
        <h2>No Results</h2>
        <p>${msg}</p>
      </div>`;
    document.getElementById('statsBar').classList.add('hidden');
    document.getElementById('controlBar').classList.add('hidden');
    return;
  }

  // Stats
  const liJobs = state.filtered.filter(j => j.source === 'linkedin');
  const nkJobs = state.filtered.filter(j => j.source === 'naukri');
  const avg    = Math.round(state.filtered.reduce((s, j) => s + j.relevancyScore, 0) / state.filtered.length);

  document.getElementById('statTotal').textContent   = state.filtered.length;
  document.getElementById('statLinkedin').textContent = liJobs.length;
  document.getElementById('statNaukri').textContent   = nkJobs.length;
  document.getElementById('statAvg').textContent      = avg + '%';
  document.getElementById('statsBar').classList.remove('hidden');
  document.getElementById('controlBar').classList.remove('hidden');
  document.getElementById('resultCount').textContent  = `${state.filtered.length} job${state.filtered.length !== 1 ? 's' : ''}`;

  grid.innerHTML = state.filtered.map(renderCard).join('');

  // Attach card click listeners
  grid.querySelectorAll('.job-card').forEach(card => {
    const handler = () => openJobDetail(card.dataset.id);
    card.addEventListener('click', handler);
    card.addEventListener('keypress', e => { if (e.key === 'Enter') handler(); });
  });
}

// ─── Job Detail Modal ─────────────────────────────────────────────────────────
function openJobDetail(jobId) {
  const job = state.jobs.find(j => String(j.id) === String(jobId));
  if (!job) return;

  const grade     = gradeOf(job.relevancyScore);
  const srcLabel  = job.source === 'linkedin' ? 'LinkedIn' : 'Naukri';

  document.getElementById('jmTitle').textContent = job.title || 'Job Details';
  document.getElementById('jmMeta').innerHTML = `
    <span class="src-chip ${job.source}">${srcLabel}</span>
    ${job.company  ? `<span class="jm-meta-item">🏢 ${esc(job.company)}</span>`  : ''}
    ${job.location ? `<span class="jm-meta-item">📍 ${esc(job.location)}</span>` : ''}
    ${job.jobType  ? `<span class="jm-meta-item">💼 ${esc(job.jobType)}</span>`  : ''}
    <span class="jm-meta-item">📅 ${relTime(job.postedDate)}</span>
  `;

  const applyBtn = document.getElementById('jmApplyBtn');
  if (job.url) {
    applyBtn.href = job.url;
    applyBtn.textContent = `Apply on ${srcLabel} →`;
    applyBtn.style.display = '';
  } else {
    applyBtn.style.display = 'none';
  }

  const fitHtml = (job.fitReasons || []).map(r => `
    <li>
      <span class="reason-icon">✓</span>
      <span>${esc(r)}</span>
    </li>`).join('');

  const kwHtml = (job.matchedKeywords || []).map(k =>
    `<span class="skill-tag matched">${esc(k)}</span>`
  ).join('');

  document.getElementById('jmBody').innerHTML = `
    <!-- Match Score Summary -->
    <div class="detail-section">
      <div class="detail-heading">Relevancy Score</div>
      <div class="score-summary">
        <div class="score-circle ${grade}" style="width:70px;height:70px;font-size:18px;flex-shrink:0">
          ${job.relevancyScore}%
        </div>
        <div class="score-summary-text">
          <h4>${gradeLabel(job.relevancyScore)}</h4>
          <p>${(job.matchedKeywords || []).length} resume keywords found in this job listing</p>
        </div>
      </div>
    </div>

    <!-- Why You Fit -->
    ${fitHtml ? `
    <div class="detail-section">
      <div class="detail-heading">Why You're a Good Fit</div>
      <ul class="reasons-list">${fitHtml}</ul>
    </div>` : ''}

    <!-- Matching Keywords -->
    ${kwHtml ? `
    <div class="detail-section">
      <div class="detail-heading">Matching Keywords from Your Resume</div>
      <div class="keywords-wrap">${kwHtml}</div>
    </div>` : ''}

    <!-- Extra Info -->
    ${(job.salary || job.experience) ? `
    <div class="detail-section">
      <div class="detail-heading">Job Details</div>
      <div class="info-row">
        ${job.salary     ? `<span><strong>Salary:</strong> ${esc(job.salary)}</span>` : ''}
        ${job.experience ? `<span><strong>Experience:</strong> ${esc(job.experience)}</span>` : ''}
      </div>
    </div>` : ''}

    <!-- Job Description -->
    <div class="detail-section">
      <div class="detail-heading">Job Description</div>
      <div class="job-desc-text">${esc(job.description || 'No description provided.')}</div>
    </div>

    <!-- Apply Links -->
    <div class="detail-section">
      <div class="detail-heading">Apply Links</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        ${job.url
          ? `<a class="btn btn-primary" href="${esc(job.url)}" target="_blank" rel="noopener">
               Apply on ${srcLabel} →
             </a>`
          : '<span style="color:var(--text-muted);font-size:13px">No direct link available — search manually on the platform.</span>'
        }
      </div>
    </div>
  `;

  openModal('jobModal');
}

// ─── Search Jobs ──────────────────────────────────────────────────────────────
async function searchJobs() {
  const apifyKey  = document.getElementById('apifyKey').value.trim();
  const jobTitle  = document.getElementById('jobTitle').value.trim();
  const location  = document.getElementById('location').value.trim();
  const datePosted = document.getElementById('datePosted').value;
  const maxResults = parseInt(document.getElementById('maxResults').value) || 25;
  const srcLI     = document.getElementById('srcLinkedin').checked;
  const srcNK     = document.getElementById('srcNaukri').checked;

  if (!apifyKey)  { toast('⚠️ Enter your Apify API key in the sidebar.', 'error'); return; }
  if (!jobTitle)  { toast('⚠️ Enter a Job Title / keyword to search.', 'error'); return; }
  if (!srcLI && !srcNK) { toast('⚠️ Select at least one job source.', 'error'); return; }

  state.apifyKey = apifyKey;
  save();

  const allJobs  = [];
  const errors   = [];
  const promises = [];

  showLoading('Connecting to Apify...', 'Starting actor runs — please wait');

  if (srcLI) {
    promises.push(
      apiPost('/api/fetch-linkedin', {
        apifyKey,
        actorId:    state.linkedinActor,
        jobTitle, location, datePosted, maxResults,
      })
      .then(data => {
        if (data.success) {
          updateLoading(`LinkedIn: found ${data.jobs.length} jobs`, '');
          allJobs.push(...data.jobs);
        } else {
          errors.push(`LinkedIn – ${data.error}`);
        }
      })
      .catch(e => errors.push(`LinkedIn – ${e.message}`))
    );
  }

  if (srcNK) {
    promises.push(
      apiPost('/api/fetch-naukri', {
        apifyKey,
        actorId:    state.naukriActor,
        jobTitle, location, datePosted, maxResults,
      })
      .then(data => {
        if (data.success) {
          updateLoading(`Naukri: found ${data.jobs.length} jobs`, '');
          allJobs.push(...data.jobs);
        } else {
          errors.push(`Naukri – ${data.error}`);
        }
      })
      .catch(e => errors.push(`Naukri – ${e.message}`))
    );
  }

  try {
    await Promise.all(promises);

    if (!allJobs.length) {
      hideLoading();
      toast(
        errors.length ? `Errors: ${errors.join(' | ')}` : 'No jobs returned — try different keywords.',
        'error', 6000
      );
      return;
    }

    updateLoading('Calculating relevancy scores...', `Analysing ${allJobs.length} jobs against your resume`);

    const scored = await apiPost('/api/score-jobs', { jobs: allJobs, resume: state.resume });
    state.jobs = scored.success ? scored.jobs : allJobs.map(j => ({ ...j, relevancyScore: 0, matchedKeywords: [], fitReasons: [] }));

    hideLoading();

    if (errors.length) toast(`Partial results — ${errors.join(' | ')}`, 'error', 6000);
    else toast(`✅ Found ${state.jobs.length} matching jobs!`, 'success');

    renderJobs();
  } catch (err) {
    hideLoading();
    toast(`Error: ${err.message}`, 'error', 7000);
  }
}

// ─── Re-score with updated resume ────────────────────────────────────────────
async function rescoreJobs() {
  if (!state.jobs.length) return;
  try {
    const data = await apiPost('/api/score-jobs', { jobs: state.jobs, resume: state.resume });
    if (data.success) { state.jobs = data.jobs; renderJobs(); }
  } catch (_) { /* silent */ }
}

// ─── Wire up all UI events ────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  load();

  // ── Resume modal
  const openResume = () => {
    document.getElementById('resumeText').value = state.resume;
    openModal('resumeModal');
  };
  document.getElementById('resumeBtn').addEventListener('click', openResume);
  document.getElementById('emptyResumeBtn')?.addEventListener('click', openResume);

  document.getElementById('saveResume').addEventListener('click', () => {
    state.resume = document.getElementById('resumeText').value;
    save();
    updateResumeStatus();
    closeModal('resumeModal');
    toast('Resume saved! Re-run your search to refresh scores.', 'success');
    rescoreJobs();
  });

  // ── Settings modal
  document.getElementById('settingsBtn').addEventListener('click', () => {
    document.getElementById('linkedinActorId').value = state.linkedinActor;
    document.getElementById('naukriActorId').value   = state.naukriActor;
    document.getElementById('serverUrl').value       = state.serverUrl;
    openModal('settingsModal');
  });

  document.getElementById('saveSettings').addEventListener('click', () => {
    state.linkedinActor = document.getElementById('linkedinActorId').value.trim() || state.linkedinActor;
    state.naukriActor   = document.getElementById('naukriActorId').value.trim()   || state.naukriActor;
    state.serverUrl     = document.getElementById('serverUrl').value.trim();
    save();
    closeModal('settingsModal');
    toast('Settings saved!', 'success');
  });

  // ── Close buttons (data-close attribute)
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  document.getElementById('closeJobModal')?.addEventListener('click', () => closeModal('jobModal'));

  // Close modals on backdrop click
  document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', e => {
      if (e.target === modal) closeModal(modal.id);
    });
  });

  // ── Search
  document.getElementById('searchBtn').addEventListener('click', searchJobs);
  document.getElementById('jobTitle').addEventListener('keypress', e => {
    if (e.key === 'Enter') searchJobs();
  });

  // ── Apify key auto-save
  document.getElementById('apifyKey').addEventListener('change', e => {
    state.apifyKey = e.target.value.trim();
    save();
  });

  // ── Sort buttons
  document.querySelectorAll('.sort-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.sort-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.sortBy = btn.dataset.sort;
      renderJobs();
    });
  });

  // ── Min score filter
  const minScoreEl = document.getElementById('minScore');
  minScoreEl.addEventListener('input', () => {
    state.minScore = parseInt(minScoreEl.value);
    document.getElementById('minScoreVal').textContent = state.minScore + '%';
    renderJobs();
  });
});

// Expose for inline onclick (job cards)
window.openJobDetail = openJobDetail;
