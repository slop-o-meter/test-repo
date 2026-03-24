// ── Slop detection heuristics ──

// Phrases that scream "AI wrote this"
const SLOP_PHRASES = [
  'delve', 'tapestry', 'holistic', 'synergy', 'leverage', 'utilize',
  'streamline', 'cutting-edge', 'game-changer', 'seamless', 'robust',
  'comprehensive', 'innovative', 'paradigm', 'ecosystem', 'empower',
  'revolutionize', 'transform', 'elevate', 'unleash', 'harness',
  'pivotal', 'cornerstone', 'spearhead', 'foster', 'bolster',
  'underpin', 'multifaceted', 'ever-evolving', 'in today\'s',
  'in the realm of', 'it\'s worth noting', 'it\'s important to note',
  'at its core', 'in this article', 'let\'s dive', 'without further ado',
  'in conclusion', 'to summarize', 'as we can see', 'first and foremost',
  'last but not least', 'needless to say', 'at the end of the day',
  'moving forward', 'on the other hand', 'having said that',
  'plays a crucial role', 'serves as a', 'acts as a',
  'is responsible for', 'designed to', 'aims to', 'whether you\'re a',
  'this ensures', 'this allows', 'this enables',
  'meticulous', 'meticulously', 'nuanced', 'nuances',
  'landscape', 'Navigate the', 'realm', 'embark',
  'encompasses', 'facilitates', 'orchestrates',
];

// AI-style comment patterns (overly explanatory)
const SLOP_COMMENT_PATTERNS = [
  /\/\/\s*This function\s+(returns|takes|creates|handles|processes|validates|checks|converts)/i,
  /\/\/\s*This method\s+(returns|takes|creates|handles|processes|validates|checks|converts)/i,
  /\/\/\s*This class\s+(represents|handles|manages|provides|implements)/i,
  /\/\/\s*This variable\s+(stores|holds|contains|represents)/i,
  /\/\/\s*Import\s+(the\s+)?necessary/i,
  /\/\/\s*Define\s+(the\s+)?(constant|variable|function|class|interface|type)/i,
  /\/\/\s*Initialize\s+(the\s+)?/i,
  /\/\/\s*Create\s+(a\s+)?(new\s+)?instance/i,
  /\/\/\s*Export\s+(the\s+)?(default\s+)?/i,
  /\/\/\s*Return\s+the\s+(result|value|response|data|output)/i,
  /\/\/\s*Check\s+if\s+the\s+/i,
  /\/\/\s*Loop\s+through\s+(the\s+|each\s+)?/i,
  /\/\/\s*Handle\s+(the\s+)?(error|exception|case)/i,
  /\/\*\*[\s\S]*?@description\s/,
  /\/\/\s*TODO:\s*Implement/i,
  /\/\/\s*eslint-disable/,
  /#\s*This function\s+(returns|takes|creates|handles|processes)/i,
  /#\s*Import\s+(the\s+)?necessary/i,
  /#\s*Define\s+(the\s+)?(constant|variable|function|class)/i,
];

// Commit message patterns typical of AI
const SLOP_COMMIT_PATTERNS = [
  /^(feat|fix|refactor|chore|docs|style|test|perf|ci|build)\(.+\):\s/,
  /^(Add|Update|Fix|Refactor|Implement|Create|Remove|Delete|Modify|Enhance)\s/,
  /initial commit/i,
  /update readme/i,
  /add (the\s+)?necessary/i,
  /implement\s+(the\s+)?/i,
];

// README patterns
const README_SLOP_SIGNALS = [
  /^#{1,2}\s.*?(Getting Started|Prerequisites|Installation|Usage|Contributing|License|Features|Table of Contents|Acknowledgements|Roadmap|FAQ)/im,
  /!\[.*?\]\(.*?badge.*?\)/i,  // excessive badges
  /```\w+\n(npm|pip|yarn|cargo|go)\s+(install|add|get)/im,
  /whether you'?re (a beginner|new to|experienced|a seasoned)/i,
  /this (project|repository|repo|tool|library|framework|application|app) (is|provides|offers|aims|allows|enables)/i,
];

const SOURCE_EXTENSIONS = new Set([
  '.js', '.ts', '.jsx', '.tsx', '.py', '.go', '.rs', '.java',
  '.rb', '.php', '.c', '.cpp', '.h', '.cs', '.swift', '.kt',
  '.scala', '.lua', '.r', '.m', '.dart', '.vue', '.svelte',
]);

const DOC_EXTENSIONS = new Set(['.md', '.mdx', '.rst', '.txt', '.adoc']);

function isSourceFile(path) {
  const ext = '.' + path.split('.').pop().toLowerCase();
  return SOURCE_EXTENSIONS.has(ext);
}

function isDocFile(path) {
  const ext = '.' + path.split('.').pop().toLowerCase();
  return DOC_EXTENSIONS.has(ext);
}

// Count slop phrase occurrences in text (case-insensitive)
function countSlopPhrases(text) {
  const lower = text.toLowerCase();
  const hits = [];
  for (const phrase of SLOP_PHRASES) {
    const p = phrase.toLowerCase();
    let idx = lower.indexOf(p);
    while (idx !== -1) {
      // extract surrounding context
      const start = Math.max(0, idx - 30);
      const end = Math.min(text.length, idx + p.length + 30);
      hits.push({ phrase, context: text.slice(start, end).replace(/\n/g, ' ') });
      idx = lower.indexOf(p, idx + p.length);
    }
  }
  return hits;
}

// Detect AI-style comments in source code
function detectSlopComments(text) {
  const lines = text.split('\n');
  const hits = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    for (const pattern of SLOP_COMMENT_PATTERNS) {
      if (pattern.test(line)) {
        hits.push({ line: i + 1, text: line });
        break;
      }
    }
  }
  return hits;
}

// Analyze commit messages
function analyzeCommits(commits) {
  let conventionalCount = 0;
  let imperativeCount = 0;
  const total = commits.length;
  if (total === 0) return { score: 0, details: [] };

  for (const c of commits) {
    const msg = c.message.split('\n')[0]; // first line only
    if (SLOP_COMMIT_PATTERNS[0].test(msg)) conventionalCount++;
    if (SLOP_COMMIT_PATTERNS[1].test(msg)) imperativeCount++;
  }

  // Conventional commits aren't necessarily slop, but 100% conformance on a
  // repo that otherwise looks sloppy is a signal
  const conventionalPct = conventionalCount / total;
  const imperativePct = imperativeCount / total;

  // Score: high conventional + high imperative = more likely AI-generated
  const score = Math.min(100, Math.round((conventionalPct * 40) + (imperativePct * 30)));

  return {
    score,
    total,
    conventional_pct: Math.round(conventionalPct * 100),
    imperative_pct: Math.round(imperativePct * 100),
  };
}

// Compute comment-to-code ratio
function commentCodeRatio(text, ext) {
  const lines = text.split('\n');
  let comments = 0;
  let code = 0;
  let inBlock = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (ext === '.py') {
      if (trimmed.startsWith('#')) { comments++; continue; }
    }

    // C-style block comments
    if (inBlock) {
      comments++;
      if (trimmed.includes('*/')) inBlock = false;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      comments++;
      if (!trimmed.includes('*/')) inBlock = false;
      inBlock = true;
      continue;
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('#')) {
      comments++;
      continue;
    }
    code++;
  }

  return { comments, code, ratio: code > 0 ? comments / code : 0 };
}

module.exports = {
  SLOP_PHRASES,
  countSlopPhrases,
  detectSlopComments,
  analyzeCommits,
  commentCodeRatio,
  isSourceFile,
  isDocFile,
  README_SLOP_SIGNALS,
};
