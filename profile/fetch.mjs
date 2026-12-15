// Reads the public GitHub data the cards need and saves it to profile/data/github.json.
// Needs GITHUB_TOKEN (the workflow passes its built-in token). Without one it prints a note and exits without an error,
// and render.mjs then draws the cards from sample data, labelled as such.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DIR, loadConfig } from './lib.mjs';

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('fetch: GITHUB_TOKEN is not set, so nothing was fetched. render.mjs will use sample data.');
  process.exit(0);
}

const config = await loadConfig();
const login = config.username;

async function gql(query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.errors) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(body.errors || body).slice(0, 400)}`);
  return body.data;
}

// 1. profile, totals and the contribution calendar of the last year
const base = await gql(`query($login: String!) {
  user(login: $login) {
    login name createdAt
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      contributionYears
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount contributionLevel } } }
    }
  }
}`, { login });
const user = base.user;
if (!user) throw new Error(`No GitHub user called ${login}`);

// 2. commits in every year since the account started (the API counts one year at a time)
const years = user.contributionsCollection.contributionYears;
const yearQuery = years.map((y) => `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") { totalCommitContributions }`).join('\n');
const perYear = years.length ? (await gql(`query($login: String!) { user(login: $login) { ${yearQuery} } }`, { login })).user : {};
const commits = Object.values(perYear).reduce((s, y) => s + y.totalCommitContributions, 0);

// 3. public repositories the user owns (not forks): stars and language sizes
let stars = 0, repoCount = 0, cursor = null;
const languages = new Map();
do {
  const page = await gql(`query($login: String!, $cursor: String) {
    user(login: $login) {
      repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, first: 100, after: $cursor) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes { name stargazerCount languages(first: 20, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name color } } } }
      }
    }
  }`, { login, cursor });
  const repos = page.user.repositories;
  repoCount = repos.totalCount;
  for (const r of repos.nodes) {
    stars += r.stargazerCount;
    for (const e of r.languages.edges) {
      const l = languages.get(e.node.name) || { name: e.node.name, color: e.node.color, size: 0 };
      l.size += e.size; languages.set(e.node.name, l);
    }
  }
  cursor = repos.pageInfo.hasNextPage ? repos.pageInfo.endCursor : null;
} while (cursor);

const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const cal = user.contributionsCollection.contributionCalendar;
const data = {
  fetchedAt: new Date().toISOString(),
  login: user.login,
  name: user.name,
  followers: user.followers.totalCount,
  totals: { commits, pullRequests: user.pullRequests.totalCount, issues: user.issues.totalCount, stars, repos: repoCount },
  calendar: {
    total: cal.totalContributions,
    days: cal.weeks.flatMap((w) => w.contributionDays).map((d) => ({ date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel] ?? 0 })),
  },
  languages: [...languages.values()].sort((a, b) => b.size - a.size),
};

await mkdir(path.join(DIR, 'data'), { recursive: true });
await writeFile(path.join(DIR, 'data', 'github.json'), JSON.stringify(data, null, 2) + '\n');
console.log(`fetch: saved profile/data/github.json (${data.calendar.days.length} days, ${commits} commits, ${repoCount} repos, ${languages.size} languages)`);
