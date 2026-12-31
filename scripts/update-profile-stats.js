#!/usr/bin/env node
/**
 * Auto-generates assets/stats.svg and assets/top_langs.svg for Annuraj-Tech's GitHub Profile README.
 * Zero external dependencies — runs on Node 20+ using GitHub's REST & GraphQL APIs.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const USERNAME = process.env.GITHUB_USERNAME || 'Annuraj-Tech';
const TOKEN = process.env.GITHUB_TOKEN || '';
const ASSETS_DIR = path.join(__dirname, '..', 'assets');

const ECE_REGEX = /\b(vlsi|verilog|veriloga|verilog-a|systemverilog|fpga|pynq|zynq|vivado|hls|rtl|sar[-_ ]?adc|uart|ekv|sekv|mosfet|1t1r|synaptic|neuromorphic|pcb|orcad|esp32|arduino|avr|atmega|stm32|tachometer|ppg|ua741|rs-?485|iiot|iot|embedded|firmware|circuit|analog|mixed-signal|semiconductor|spice|ngspice|pspice|sensor|microcontroller|silicon|tapeout|sequence[-_ ]?detector|asic|soc|hardware)\b/i;

const LANG_COLORS = {
  'Jupyter Notebook': '#f97316',
  'TypeScript': '#38bdf8',
  'Python': '#3b82f6',
  'HTML': '#fb7185',
  'Verilog-A': '#10b981',
  'Verilog': '#00b4d8',
  'SystemVerilog': '#06b6d4',
  'JavaScript': '#facc15',
  'C++': '#a78bfa',
  'C': '#94a3b8',
  'CSS': '#f472b6',
  'Shell': '#4ade80',
  'Makefile': '#fb923c',
};
const FALLBACK_COLORS = ['#38bdf8', '#10b981', '#f59e0b', '#a78bfa', '#fb7185', '#22d3ee', '#facc15', '#818cf8'];

function escXml(str) {
  return String(str || '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function headers(extra = {}) {
  const h = {
    'User-Agent': 'Annuraj-Profile-Stats-Bot',
    Accept: 'application/vnd.github+json',
    ...extra,
  };
  if (TOKEN) h.Authorization = `Bearer ${TOKEN}`;
  return h;
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, { ...options, headers: headers(options.headers) });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.json();
}

async function fetchAllPublicRepos(username) {
  const repos = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await fetchJson(
      `https://api.github.com/users/${encodeURIComponent(username)}/repos?type=owner&per_page=100&page=${page}`
    );
    if (!Array.isArray(batch) || batch.length === 0) break;
    repos.push(...batch.filter((r) => !r.private));
    if (batch.length < 100) break;
  }
  return repos;
}

async function fetchTotalContributions(username) {
  if (!TOKEN) {
    console.warn('[stats] No GITHUB_TOKEN set — skipping GraphQL contribution count.');
    return null;
  }
  const yearsData = await fetchJson('https://api.github.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `query($login: String!) {
        user(login: $login) {
          contributionsCollection { contributionYears }
        }
      }`,
      variables: { login: username },
    }),
  });
  const years = yearsData?.data?.user?.contributionsCollection?.contributionYears || [];
  if (!years.length) return 0;

  let total = 0;
  for (const year of years) {
    const from = `${year}-01-01T00:00:00Z`;
    const to = `${year}-12-31T23:59:59Z`;
    const yData = await fetchJson('https://api.github.com/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: `query($login: String!, $from: DateTime!, $to: DateTime!) {
          user(login: $login) {
            contributionsCollection(from: $from, to: $to) {
              contributionCalendar { totalContributions }
            }
          }
        }`,
        variables: { login: username, from, to },
      }),
    });
    total += yData?.data?.user?.contributionsCollection?.contributionCalendar?.totalContributions || 0;
  }
  return total;
}

async function fetchLanguageTotals(repos) {
  const totals = {};
  for (const repo of repos) {
    if (repo.fork) continue;
    try {
      const langs = await fetchJson(repo.languages_url);
      const isVerilogARepo = /veriloga|verilog[-_ ]a|\bsekv\b|\bekv[-_ ]?(nmos|pmos)\b|1t1r|synaptic|neuromorphic/i.test(
        `${repo.name} ${repo.description || ''} ${(repo.topics || []).join(' ')}`
      );
      for (const [lang, bytes] of Object.entries(langs)) {
        let key = lang;
        if (lang === 'SourcePawn' || lang === 'Raku' || lang === 'Perl 6' || (isVerilogARepo && (lang === 'Verilog' || lang === 'Verilog-A'))) {
          key = 'Verilog-A';
        }
        totals[key] = (totals[key] || 0) + bytes;
      }
    } catch (err) {
      console.warn(`[langs] skipped ${repo.name}: ${err.message}`);
    }
  }
  return totals;
}

function buildStatsSvg(data) {
  const circumference = 2 * Math.PI * 46; // ~289.03
  const ratio = data.publicRepos > 0 ? Math.min(1, data.eceRepos / data.publicRepos) : 0;
  const dash = (circumference * ratio).toFixed(1);
  const gap = Math.ceil(circumference);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="196" viewBox="0 0 440 196">
  <defs>
    <linearGradient id="sg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0d1117"/>
      <stop offset="100%" stop-color="#0a192f"/>
    </linearGradient>
    <linearGradient id="ring" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#0284c7"/>
    </linearGradient>
    <style>
      .hdr { font-family: 'Segoe UI', Ubuntu, sans-serif; font-weight: 700; font-size: 16px; fill: #38bdf8; }
      .lbl { font-family: 'Segoe UI', Ubuntu, sans-serif; font-size: 13px; fill: #cbd5e1; }
      .val { font-family: 'Consolas', 'Courier New', monospace; font-weight: 700; font-size: 14px; fill: #f8fafc; }
      .sub { font-family: 'Consolas', monospace; font-size: 10px; fill: #64748b; }
      .arc { stroke-dasharray: ${dash} ${gap}; }
    </style>
  </defs>
  <rect width="438" height="194" x="1" y="1" rx="10" fill="url(#sg)" stroke="#1e293b" stroke-width="1.5"/>
  <text x="24" y="34" class="hdr">${escXml(data.displayName)}&#39;s GitHub Stats</text>

  <!-- Left stat rows -->
  <text x="24" y="68" class="lbl">Public Repositories</text>
  <text x="268" y="68" class="val" text-anchor="end">${data.publicRepos}</text>

  <text x="24" y="96" class="lbl">ECE / VLSI / FPGA Repos</text>
  <text x="268" y="96" class="val" text-anchor="end">${data.eceRepos}</text>

  <text x="24" y="124" class="lbl">Total Contributions</text>
  <text x="268" y="124" class="val" text-anchor="end">${data.totalContributions}</text>

  <text x="24" y="152" class="lbl">Total Stars Earned</text>
  <text x="268" y="152" class="val" text-anchor="end">${data.totalStars}</text>

  <text x="24" y="176" class="sub">Followers: ${data.followers}  •  Forks: ${data.totalForks}  •  Since ${escXml(data.sinceLabel)}</text>

  <!-- Right circular focus badge -->
  <circle cx="358" cy="106" r="46" fill="none" stroke="#1e293b" stroke-width="7"/>
  <circle cx="358" cy="106" r="46" fill="none" stroke="url(#ring)" stroke-width="7" stroke-linecap="round"
          transform="rotate(-90 358 106)" class="arc"/>
  <text x="358" y="102" text-anchor="middle" font-family="Segoe UI, sans-serif" font-weight="800" font-size="22" fill="#38bdf8">${data.eceRepos}/${data.publicRepos}</text>
  <text x="358" y="120" text-anchor="middle" font-family="Consolas, monospace" font-size="10.5" fill="#94a3b8">ECE / HW</text>
</svg>
`;
}

function buildTopLangsSvg(langTotals) {
  const entries = Object.entries(langTotals)
    .filter(([, bytes]) => bytes > 0)
    .sort((a, b) => b[1] - a[1]);

  const top = entries.slice(0, 8);
  const sumTop = top.reduce((acc, [, b]) => acc + b, 0) || 1;

  let curX = 24.0;
  const barWidth = 392.0;
  const bars = top.map(([lang, bytes], i) => {
    const color = LANG_COLORS[lang] || FALLBACK_COLORS[i % FALLBACK_COLORS.length];
    const w = i === top.length - 1 ? Math.max(0, 24.0 + barWidth - curX) : (bytes / sumTop) * barWidth;
    const rect = `<rect x="${curX.toFixed(1)}" y="58" width="${w.toFixed(1)}" height="12" fill="${color}"/>`;
    curX += w;
    return rect;
  }).join('');

  const legend = top.map(([lang, bytes], i) => {
    const color = LANG_COLORS[lang] || FALLBACK_COLORS[i % FALLBACK_COLORS.length];
    const pct = ((bytes / sumTop) * 100).toFixed(1);
    const col = i % 2;
    const row = Math.floor(i / 2);
    const cx = col === 0 ? 28 : 232;
    const tx = col === 0 ? 40 : 244;
    const px = col === 0 ? 206 : 410;
    const cy = 92 + row * 24;
    const ty = cy + 4;
    const shortLang = lang.length > 18 ? `${lang.slice(0, 17)}…` : lang;
    return `<circle cx="${cx}" cy="${cy}" r="4.5" fill="${color}"/><text x="${tx}" y="${ty}" fill="#e2e8f0" font-size="12" font-family="Segoe UI, Ubuntu, sans-serif">${escXml(shortLang)}</text><text x="${px}" y="${ty}" fill="#94a3b8" font-size="11.5" font-family="Consolas, monospace" text-anchor="end">${pct}%</text>`;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="196" viewBox="0 0 440 196">
  <defs>
    <linearGradient id="tg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0d1117"/>
      <stop offset="100%" stop-color="#0a192f"/>
    </linearGradient>
    <clipPath id="barClip">
      <rect x="24" y="58" width="392" height="12" rx="6"/>
    </clipPath>
    <style>
      .hdr { font-family: 'Segoe UI', Ubuntu, sans-serif; font-weight: 700; font-size: 16px; fill: #38bdf8; }
      .sub { font-family: 'Consolas', monospace; font-size: 10px; fill: #64748b; }
    </style>
  </defs>
  <rect width="438" height="194" x="1" y="1" rx="10" fill="url(#tg)" stroke="#1e293b" stroke-width="1.5"/>
  <text x="24" y="34" class="hdr">Most Used Languages (Public Repos)</text>
  <g clip-path="url(#barClip)">
    ${bars}
  </g>
  ${legend}
  <text x="24" y="182" class="sub">* Auto-updated via GitHub Actions · Verilog-A (.va) grouped</text>
</svg>
`;
}

async function main() {
  console.log(`[stats] Fetching live stats for @${USERNAME}...`);
  const [user, repos, contribs] = await Promise.all([
    fetchJson(`https://api.github.com/users/${encodeURIComponent(USERNAME)}`),
    fetchAllPublicRepos(USERNAME),
    fetchTotalContributions(USERNAME),
  ]);

  const eceRepos = repos.filter((r) => {
    const blob = `${r.name || ''} ${r.description || ''} ${(r.topics || []).join(' ')} ${r.language || ''}`;
    return ECE_REGEX.test(blob);
  }).length;

  const totalStars = repos.reduce((acc, r) => acc + (r.stargazers_count || 0), 0);
  const totalForks = repos.reduce((acc, r) => acc + (r.forks_count || 0), 0);
  const created = user.created_at ? new Date(user.created_at) : null;
  const sinceLabel = created && !Number.isNaN(created.getTime())
    ? created.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    : 'Jan 2025';

  let totalContributions = contribs;
  if (totalContributions === null) {
    // Fallback: preserve previous count from stats.svg if run locally without token
    const prevPath = path.join(ASSETS_DIR, 'stats.svg');
    if (fs.existsSync(prevPath)) {
      const m = fs.readFileSync(prevPath, 'utf8').match(/Total Contributions<\/text>\s*<text[^>]*>(\d+)<\/text>/);
      totalContributions = m ? Number(m[1]) : 0;
    } else {
      totalContributions = 0;
    }
  }

  const langTotals = await fetchLanguageTotals(repos);
  const statsData = {
    displayName: 'Annuraj',
    publicRepos: user.public_repos ?? repos.length,
    eceRepos,
    totalContributions,
    totalStars,
    totalForks,
    followers: user.followers ?? 0,
    sinceLabel,
  };

  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  fs.writeFileSync(path.join(ASSETS_DIR, 'stats.svg'), buildStatsSvg(statsData), 'utf8');
  fs.writeFileSync(path.join(ASSETS_DIR, 'top_langs.svg'), buildTopLangsSvg(langTotals), 'utf8');

  console.log('[stats] Updated SVGs:', statsData);
  console.log('[langs] Top entries:', Object.entries(langTotals).sort((a, b) => b[1] - a[1]).slice(0, 8));
}

main().catch((err) => {
  console.error('[stats] Fatal error:', err);
  process.exit(1);
});
