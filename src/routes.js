const express = require('express');
const router = express.Router();
const db = require('./db');
const analyzer = require('./analyzer');

// In-flight analyses (prevent duplicate work)
const inFlight = new Map();

function parseRepoInput(input) {
  input = input.trim().replace(/\/+$/, '');
  // Accept: owner/repo, github.com/owner/repo, https://github.com/owner/repo
  const urlMatch = input.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/([^\/]+)\/([^\/\s#?]+)/);
  if (urlMatch) return { owner: urlMatch[1], repo: urlMatch[2].replace(/\.git$/, '') };
  const shortMatch = input.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/);
  if (shortMatch) return { owner: shortMatch[1], repo: shortMatch[2] };
  return null;
}

// POST /api/analyze — start or return a report
router.post('/analyze', async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: 'Missing repo URL' });

  const parsed = parseRepoInput(url);
  if (!parsed) return res.status(400).json({ error: 'Invalid GitHub repo URL. Try owner/repo or a full GitHub URL.' });

  const { owner, repo } = parsed;
  const key = `${owner}/${repo}`.toLowerCase();

  // Check cache
  const cached = db.getReport(owner.toLowerCase(), repo.toLowerCase());
  if (cached) return res.json({ status: 'done', report: cached });

  // Check if already in-flight
  if (inFlight.has(key)) {
    return res.json({ status: 'analyzing' });
  }

  // Start analysis
  inFlight.set(key, true);
  res.json({ status: 'analyzing' });

  try {
    const report = await analyzer.analyze(owner, repo);
    report.owner = owner.toLowerCase();
    report.repo = repo.toLowerCase();
    db.saveReport(report);
  } catch (err) {
    console.error(`Analysis failed for ${key}:`, err.message);
  } finally {
    inFlight.delete(key);
  }
});

// GET /api/report/:owner/:repo
router.get('/report/:owner/:repo', (req, res) => {
  const { owner, repo } = req.params;
  const report = db.getReport(owner.toLowerCase(), repo.toLowerCase());
  if (!report) {
    return res.status(404).json({ error: 'Report not found. Submit the repo for analysis first.' });
  }
  res.json(report);
});

// GET /api/recent — recent reports
router.get('/recent', (req, res) => {
  res.json(db.getRecentReports(20));
});

module.exports = router;
