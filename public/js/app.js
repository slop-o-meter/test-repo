// ── Slop-o-Meter Frontend ──

const $ = (sel) => document.querySelector(sel);
const pageHome = $('#page-home');
const pageReport = $('#page-report');

// ── Routing ──
function navigateTo(path) {
  history.pushState(null, '', path);
  route();
}

function route() {
  const path = location.pathname;
  const match = path.match(/^\/report\/([^/]+)\/([^/]+)\/?$/);
  if (match) {
    showReportPage(match[1], match[2]);
  } else {
    showHomePage();
  }
}

window.addEventListener('popstate', route);

function showHomePage() {
  pageHome.classList.remove('hidden');
  pageReport.classList.add('hidden');
  loadRecent();
}

function showReportPage(owner, repo) {
  pageHome.classList.add('hidden');
  pageReport.classList.remove('hidden');
  fetchReport(owner, repo);
}

// ── Analysis Submission ──
async function submitAnalysis(e) {
  e.preventDefault();
  const input = $('#repo-input').value || $('#repo-input-2').value;
  if (!input.trim()) return;

  const statusBar = $('#status-bar');
  const btn = $('#analyze-btn');

  setStatus('<span class="spinner"></span> Submitting analysis...', false);
  if (btn) btn.disabled = true;

  try {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: input.trim() }),
    });

    const data = await res.json();

    if (!res.ok) {
      setStatus(`<span class="error">${data.error}</span>`, false);
      if (btn) btn.disabled = false;
      return;
    }

    if (data.status === 'done') {
      navigateToReport(data.report.owner, data.report.repo);
      if (btn) btn.disabled = false;
      return;
    }

    // Polling
    setStatus('<span class="spinner"></span> Analyzing repo... this may take 15-30 seconds', false);
    pollForReport(input.trim());
  } catch (err) {
    setStatus(`<span class="error">Network error: ${err.message}</span>`, false);
    if (btn) btn.disabled = false;
  }
}

async function pollForReport(url) {
  const parsed = parseRepoUrl(url);
  if (!parsed) return;

  let attempts = 0;
  const maxAttempts = 30;

  const poll = async () => {
    attempts++;
    try {
      const res = await fetch(`/api/report/${parsed.owner}/${parsed.repo}`);
      if (res.ok) {
        const report = await res.json();
        navigateToReport(report.owner, report.repo);
        const btn = $('#analyze-btn');
        if (btn) btn.disabled = false;
        return;
      }
    } catch {}

    if (attempts < maxAttempts) {
      setTimeout(poll, 2000);
    } else {
      setStatus('<span class="error">Analysis is taking too long. Please try again.</span>', false);
      const btn = $('#analyze-btn');
      if (btn) btn.disabled = false;
    }
  };

  setTimeout(poll, 3000);
}

function parseRepoUrl(input) {
  input = input.trim().replace(/\/+$/, '');
  const urlMatch = input.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/([^/]+)\/([^/\s#?]+)/);
  if (urlMatch) return { owner: urlMatch[1].toLowerCase(), repo: urlMatch[2].replace(/\.git$/, '').toLowerCase() };
  const shortMatch = input.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/);
  if (shortMatch) return { owner: shortMatch[1].toLowerCase(), repo: shortMatch[2].toLowerCase() };
  return null;
}

function navigateToReport(owner, repo) {
  navigateTo(`/report/${owner}/${repo}`);
}

function setStatus(html) {
  const bar = $('#status-bar');
  if (bar) bar.innerHTML = html;
}

// ── Report Display ──
async function fetchReport(owner, repo) {
  try {
    const res = await fetch(`/api/report/${owner}/${repo}`);
    if (!res.ok) {
      $('#report-repo-name').textContent = `${owner}/${repo}`;
      $('#gauge-summary').textContent = 'Report not found. Go back and analyze this repo first.';
      return;
    }
    const report = await res.json();
    renderReport(report);
  } catch (err) {
    $('#gauge-summary').textContent = `Error loading report: ${err.message}`;
  }
}

function renderReport(report) {
  // Header
  $('#report-repo-name').textContent = `${report.owner}/${report.repo}`;
  $('#report-meta').textContent = `${report.file_count} files · analyzed ${timeAgo(report.analyzed_at)}`;

  // Gauge animation
  animateGauge(report.score);

  // Summary
  $('#gauge-summary').textContent = report.summary;

  // Categories
  const grid = $('#categories-grid');
  grid.innerHTML = '';
  const catOrder = ['prose', 'comments', 'code_prose', 'commits', 'structure'];
  for (const key of catOrder) {
    const cat = report.categories[key];
    if (!cat) continue;
    grid.innerHTML += `
      <div class="category-card">
        <h3>
          ${cat.name}
          <span class="category-score ${scoreColorClass(cat.score)}">${cat.score}</span>
        </h3>
        <div class="category-bar">
          <div class="category-bar-fill ${barColorClass(cat.score)}" style="width: ${cat.score}%"></div>
        </div>
        <div class="category-detail">${cat.detail}</div>
      </div>
    `;
  }

  // Examples
  const exList = $('#examples-list');
  exList.innerHTML = '';
  if (report.examples.length === 0) {
    exList.innerHTML = '<p style="color: var(--text-dim)">No specific examples found — clean repo!</p>';
  } else {
    for (const ex of report.examples) {
      exList.innerHTML += `
        <div class="example-item">
          <span class="tag">${escapeHtml(ex.category)}</span>
          <span class="file">${escapeHtml(ex.file)}${ex.line ? ':' + ex.line : ''}</span>
          <div class="detail">${escapeHtml(ex.detail)}</div>
        </div>
      `;
    }
  }
}

function animateGauge(score) {
  const arc = $('#gauge-arc');
  const scoreEl = $('#gauge-score');
  const totalLength = 314; // approximate arc length for a semicircle r=100
  const target = (score / 100) * totalLength;

  // Color the arc
  const color = scoreColor(score);
  arc.setAttribute('stroke', color);

  // Animate
  let current = 0;
  const duration = 1200;
  const start = performance.now();

  function tick(now) {
    const elapsed = now - start;
    const progress = Math.min(elapsed / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic

    current = eased * target;
    arc.setAttribute('stroke-dasharray', `${current} ${totalLength}`);

    const displayScore = Math.round(eased * score);
    scoreEl.textContent = displayScore;
    scoreEl.className = `gauge-score ${scoreColorClass(score)}`;

    if (progress < 1) requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);
}

// ── Recent Reports ──
async function loadRecent() {
  try {
    const res = await fetch('/api/recent');
    const reports = await res.json();
    const grid = $('#recent-grid');

    if (reports.length === 0) {
      grid.innerHTML = '<p style="text-align:center; color: var(--text-dim)">No reports yet. Be the first!</p>';
      return;
    }

    grid.innerHTML = reports.map(r => `
      <a class="recent-item" href="/report/${r.owner}/${r.repo}" onclick="event.preventDefault(); navigateTo('/report/${r.owner}/${r.repo}')">
        <div>
          <div class="repo-name">${escapeHtml(r.owner)}/${escapeHtml(r.repo)}</div>
          <div class="recent-date">${timeAgo(r.analyzed_at)}</div>
        </div>
        <div class="recent-score ${scoreColorClass(r.score)}">${r.score}</div>
      </a>
    `).join('');
  } catch {}
}

// ── Helpers ──
function scoreColor(score) {
  if (score <= 25) return '#00b894';
  if (score <= 50) return '#fdcb6e';
  if (score <= 75) return '#e17055';
  return '#d63031';
}

function scoreColorClass(score) {
  if (score <= 25) return 'score-green';
  if (score <= 50) return 'score-yellow';
  if (score <= 75) return 'score-orange';
  return 'score-red';
}

function barColorClass(score) {
  if (score <= 25) return 'bar-green';
  if (score <= 50) return 'bar-yellow';
  if (score <= 75) return 'bar-orange';
  return 'bar-red';
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function timeAgo(dateStr) {
  const date = new Date(dateStr);
  const now = new Date();
  const diff = (now - date) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 2592000) return `${Math.floor(diff / 86400)}d ago`;
  return date.toLocaleDateString();
}

function copyShareLink(e) {
  e.preventDefault();
  navigator.clipboard.writeText(window.location.href).then(() => {
    const el = e.target;
    el.textContent = 'Copied!';
    setTimeout(() => el.textContent = 'Copy shareable link', 2000);
  });
}

// ── Init ──
route();
