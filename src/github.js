const { Octokit } = require('octokit');

function createClient() {
  return new Octokit({ auth: process.env.GITHUB_TOKEN || undefined });
}

async function getRepoMeta(owner, repo) {
  const octokit = createClient();
  const { data } = await octokit.rest.repos.get({ owner, repo });
  return {
    name: data.full_name,
    description: data.description,
    stars: data.stargazers_count,
    language: data.language,
    default_branch: data.default_branch,
    created_at: data.created_at,
    updated_at: data.updated_at,
  };
}

async function getTree(owner, repo, branch) {
  const octokit = createClient();
  const { data } = await octokit.rest.git.getTree({
    owner,
    repo,
    tree_sha: branch,
    recursive: 'true',
  });
  return data.tree.filter(t => t.type === 'blob');
}

async function getFileContent(owner, repo, filePath) {
  const octokit = createClient();
  try {
    const { data } = await octokit.rest.repos.getContent({ owner, repo, path: filePath });
    if (data.encoding === 'base64' && data.content) {
      return Buffer.from(data.content, 'base64').toString('utf-8');
    }
    return null;
  } catch {
    return null;
  }
}

async function getRecentCommits(owner, repo, count = 50) {
  const octokit = createClient();
  try {
    const { data } = await octokit.rest.repos.listCommits({
      owner,
      repo,
      per_page: count,
    });
    return data.map(c => ({
      message: c.commit.message,
      author: c.commit.author?.name,
      date: c.commit.author?.date,
    }));
  } catch {
    return [];
  }
}

module.exports = { getRepoMeta, getTree, getFileContent, getRecentCommits };
