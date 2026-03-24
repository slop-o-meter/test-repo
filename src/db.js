const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'data', 'slop.db');

let db;

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
  }
  return db;
}

function init() {
  const conn = getDb();
  conn.exec(`
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner TEXT NOT NULL,
      repo TEXT NOT NULL,
      score INTEGER NOT NULL,
      categories TEXT NOT NULL,
      examples TEXT NOT NULL,
      summary TEXT NOT NULL,
      file_count INTEGER NOT NULL DEFAULT 0,
      analyzed_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(owner, repo)
    )
  `);
}

function getReport(owner, repo) {
  const conn = getDb();
  const row = conn.prepare('SELECT * FROM reports WHERE owner = ? AND repo = ?').get(owner, repo);
  if (!row) return null;
  return {
    ...row,
    categories: JSON.parse(row.categories),
    examples: JSON.parse(row.examples),
  };
}

function saveReport(report) {
  const conn = getDb();
  conn.prepare(`
    INSERT OR REPLACE INTO reports (owner, repo, score, categories, examples, summary, file_count, analyzed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(
    report.owner,
    report.repo,
    report.score,
    JSON.stringify(report.categories),
    JSON.stringify(report.examples),
    report.summary,
    report.file_count,
  );
  return getReport(report.owner, report.repo);
}

function getRecentReports(limit = 20) {
  const conn = getDb();
  const rows = conn.prepare('SELECT owner, repo, score, summary, analyzed_at FROM reports ORDER BY analyzed_at DESC LIMIT ?').all(limit);
  return rows;
}

module.exports = { init, getReport, saveReport, getRecentReports };
