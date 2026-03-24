const github = require('./github');
const h = require('./heuristics');

const MAX_FILES_TO_SAMPLE = 30;
const MAX_FILE_SIZE = 500 * 1024; // skip files > 500KB

// Pick a representative sample of files to analyze
function sampleFiles(tree) {
  const sourceFiles = tree.filter(f => h.isSourceFile(f.path) && f.size < MAX_FILE_SIZE);
  const docFiles = tree.filter(f => h.isDocFile(f.path) && f.size < MAX_FILE_SIZE);
  const readmes = tree.filter(f => /readme/i.test(f.path));

  // Always include READMEs
  const selected = new Set(readmes.map(f => f.path));

  // Add doc files (up to 5)
  for (const f of docFiles.slice(0, 5)) selected.add(f.path);

  // Add source files — spread across directories
  const dirs = {};
  for (const f of sourceFiles) {
    const dir = f.path.includes('/') ? f.path.split('/').slice(0, -1).join('/') : '.';
    if (!dirs[dir]) dirs[dir] = [];
    dirs[dir].push(f);
  }

  const dirKeys = Object.keys(dirs).sort();
  let remaining = MAX_FILES_TO_SAMPLE - selected.size;
  const perDir = Math.max(1, Math.ceil(remaining / dirKeys.length));

  for (const dir of dirKeys) {
    if (remaining <= 0) break;
    const files = dirs[dir].sort(() => Math.random() - 0.5).slice(0, perDir);
    for (const f of files) {
      if (remaining <= 0) break;
      if (!selected.has(f.path)) {
        selected.add(f.path);
        remaining--;
      }
    }
  }

  return [...selected];
}

async function analyze(owner, repo) {
  // Step 1: Fetch repo metadata
  const meta = await github.getRepoMeta(owner, repo);

  // Step 2: Get file tree
  const tree = await github.getTree(owner, repo, meta.default_branch);
  const totalFiles = tree.length;

  // Step 3: Sample files
  const filePaths = sampleFiles(tree);

  // Step 4: Fetch file contents in parallel
  const fileContents = await Promise.all(
    filePaths.map(async (fp) => {
      const content = await github.getFileContent(owner, repo, fp);
      return { path: fp, content };
    })
  );

  // Step 5: Fetch commits
  const commits = await github.getRecentCommits(owner, repo, 50);

  // ── Run heuristics ──

  const categories = {};
  const examples = [];

  // 5a: Prose / README analysis
  let proseScore = 0;
  let totalPhraseHits = 0;
  const readmeFiles = fileContents.filter(f => /readme/i.test(f.path) && f.content);
  const docFiles = fileContents.filter(f => h.isDocFile(f.path) && f.content);
  const proseFiles = [...readmeFiles, ...docFiles];

  for (const f of proseFiles) {
    const phraseHits = h.countSlopPhrases(f.content);
    totalPhraseHits += phraseHits.length;

    // Check README structural patterns
    if (/readme/i.test(f.path)) {
      let readmeSignals = 0;
      for (const pattern of h.README_SLOP_SIGNALS) {
        const matches = f.content.match(new RegExp(pattern.source, 'gim'));
        if (matches) readmeSignals += matches.length;
      }
      proseScore += Math.min(40, readmeSignals * 5);
    }

    // Add example phrase hits (up to 5)
    for (const hit of phraseHits.slice(0, 5)) {
      examples.push({
        category: 'Slop Phrases',
        file: f.path,
        detail: `"${hit.phrase}" — ...${hit.context}...`,
      });
    }
  }

  // Phrase density scoring
  const proseCharCount = proseFiles.reduce((sum, f) => sum + (f.content?.length || 0), 0);
  const phraseDensity = proseCharCount > 0 ? (totalPhraseHits / (proseCharCount / 1000)) : 0;
  proseScore += Math.min(60, Math.round(phraseDensity * 20));
  proseScore = Math.min(100, proseScore);

  categories.prose = {
    name: 'Prose & Documentation',
    score: proseScore,
    detail: `Found ${totalPhraseHits} slop phrases across ${proseFiles.length} doc files`,
  };

  // 5b: Comment analysis
  let commentScore = 0;
  let totalSlopComments = 0;
  let totalCommentRatio = 0;
  let sourceCount = 0;

  const sourceFiles = fileContents.filter(f => h.isSourceFile(f.path) && f.content);

  for (const f of sourceFiles) {
    const slopComments = h.detectSlopComments(f.content);
    totalSlopComments += slopComments.length;

    const ext = '.' + f.path.split('.').pop().toLowerCase();
    const ratio = h.commentCodeRatio(f.content, ext);
    totalCommentRatio += ratio.ratio;
    sourceCount++;

    for (const hit of slopComments.slice(0, 3)) {
      examples.push({
        category: 'AI Comments',
        file: f.path,
        line: hit.line,
        detail: hit.text,
      });
    }
  }

  const avgRatio = sourceCount > 0 ? totalCommentRatio / sourceCount : 0;
  // High comment ratio + slop comments = sloppy
  commentScore = Math.min(100, Math.round(
    (totalSlopComments * 4) + (avgRatio > 0.4 ? 30 : avgRatio > 0.2 ? 15 : 0)
  ));

  categories.comments = {
    name: 'Code Comments',
    score: commentScore,
    detail: `${totalSlopComments} AI-style comments, avg comment ratio ${(avgRatio * 100).toFixed(0)}%`,
  };

  // 5c: Source code slop phrases (in strings, variable names, etc.)
  let codeProseScore = 0;
  let codePhraseHits = 0;
  for (const f of sourceFiles) {
    const hits = h.countSlopPhrases(f.content);
    codePhraseHits += hits.length;
    for (const hit of hits.slice(0, 2)) {
      examples.push({
        category: 'Code Slop Phrases',
        file: f.path,
        detail: `"${hit.phrase}" — ...${hit.context}...`,
      });
    }
  }
  codeProseScore = Math.min(100, codePhraseHits * 5);

  categories.code_prose = {
    name: 'Slop in Source Code',
    score: codeProseScore,
    detail: `${codePhraseHits} slop phrases found in source files`,
  };

  // 5d: Commit messages
  const commitResult = h.analyzeCommits(commits);
  categories.commits = {
    name: 'Commit Messages',
    score: commitResult.score,
    detail: `${commitResult.total} commits analyzed — ${commitResult.conventional_pct}% conventional format, ${commitResult.imperative_pct}% imperative style`,
  };

  // 5e: Structural signals (boilerplate files)
  const allPaths = tree.map(f => f.path.toLowerCase());
  let structureScore = 0;
  const boilerplateFiles = [
    'contributing.md', 'code_of_conduct.md', 'security.md',
    '.github/pull_request_template.md', '.github/issue_template.md',
    'changelog.md', 'authors.md',
  ];
  let boilerplateCount = 0;
  for (const bp of boilerplateFiles) {
    if (allPaths.some(p => p.endsWith(bp))) boilerplateCount++;
  }
  // Having ALL boilerplate is suspicious for small repos
  if (totalFiles < 20 && boilerplateCount >= 4) {
    structureScore = 60;
  } else if (boilerplateCount >= 3) {
    structureScore = 30;
  }

  categories.structure = {
    name: 'Repo Structure',
    score: structureScore,
    detail: `${boilerplateCount}/${boilerplateFiles.length} boilerplate files present (${totalFiles} total files)`,
  };

  // ── Overall score (weighted) ──
  const weights = { prose: 0.30, comments: 0.25, code_prose: 0.20, commits: 0.15, structure: 0.10 };
  let overall = 0;
  for (const [key, weight] of Object.entries(weights)) {
    overall += (categories[key]?.score || 0) * weight;
  }
  overall = Math.round(overall);

  // Trim examples to top 15
  const topExamples = examples.slice(0, 15);

  // Generate summary
  const summary = generateSummary(overall, categories);

  return {
    owner,
    repo,
    score: overall,
    categories,
    examples: topExamples,
    summary,
    file_count: totalFiles,
  };
}

function generateSummary(score, categories) {
  if (score <= 10) return 'This repo looks authentically human-written. Minimal AI slop detected.';
  if (score <= 25) return 'Mostly clean, with a few AI-ish patterns. Could just be a thorough developer.';
  if (score <= 50) return 'Moderate slop levels. Some sections look AI-generated or heavily AI-assisted.';
  if (score <= 75) return 'Significant AI slop detected. Large portions of this repo appear to be AI-generated.';
  return 'Maximum slop. This repo is drenched in AI-generated content.';
}

module.exports = { analyze };
