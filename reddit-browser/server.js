const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { chromium } = require('playwright');

const PORT = Number(process.env.REDDIT_BROWSER_PORT || 3011);
const HOST = process.env.REDDIT_BROWSER_HOST || '127.0.0.1';

function readOption(key) {
  try {
    const options = JSON.parse(fs.readFileSync('/data/options.json', 'utf8'));
    return options && typeof options[key] === 'string' ? options[key] : '';
  } catch {
    return '';
  }
}

const TOKEN = (
  process.env.REDDIT_BROWSER_TOKEN ||
  readOption('reddit_browser_token') ||
  (fs.existsSync(path.join(__dirname, 'token.txt')) ? fs.readFileSync(path.join(__dirname, 'token.txt'), 'utf8') : '')
).trim();
const MAX_COMMENTS = Number(process.env.REDDIT_MAX_COMMENTS || 25);
const MAX_CHARS = Number(process.env.REDDIT_MAX_CHARS || 12000);
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';

if (!TOKEN) {
  console.error('reddit_browser_token is not configured');
  process.exit(1);
}

let browser = null;
let queue = Promise.resolve();

function isRedditHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  return host === 'reddit.com' || host.endsWith('.reddit.com') || host === 'redd.it' || host.endsWith('.redd.it');
}

function validateRedditUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || !isRedditHost(parsed.hostname)) return null;
  if (parsed.username || parsed.password) return null;
  return parsed.href;
}

async function ensureBrowser() {
  if (browser && browser.isConnected()) return browser;
  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  return browser;
}

function cleanText(value) {
  return String(value || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function fetchThread(url) {
  const activeBrowser = await ensureBrowser();
  const context = await activeBrowser.newContext({
    locale: 'en-US',
    userAgent: USER_AGENT,
    viewport: { width: 1366, height: 900 },
  });
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForSelector('shreddit-post', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.scrollTo(0, Math.min(document.body.scrollHeight, 1600)));
    await page.waitForTimeout(800);

    const raw = await page.evaluate((maxComments) => {
      const text = (value) => String(value || '').trim();
      const post = document.querySelector('shreddit-post');
      const bodyText = cleanText(
        post?.querySelector('[slot="text-body"]')?.innerText ||
          post?.querySelector('[slot="text-body"]')?.textContent ||
          ''
      );
      const comments = Array.from(document.querySelectorAll('shreddit-comment'))
        .map((node) => {
          const textNode = node.querySelector('[slot="comment"]');
          const body = cleanText(textNode?.innerText || textNode?.textContent || '');
          return {
            author: text(node.getAttribute('author')),
            score: Number.parseInt(node.getAttribute('score') || '0', 10) || 0,
            depth: Number.parseInt(node.getAttribute('depth') || '0', 10) || 0,
            created: text(node.getAttribute('created')),
            permalink: text(node.getAttribute('permalink')),
            body,
          };
        })
        .filter((comment) => comment.body)
        .sort((a, b) => b.score - a.score || a.depth - b.depth)
        .slice(0, maxComments);

      return {
        title: text(post?.getAttribute('post-title') || document.title),
        subreddit: text(post?.getAttribute('subreddit-prefixed-name') || ''),
        author: text(post?.getAttribute('author') || ''),
        score: Number.parseInt(post?.getAttribute('score') || '0', 10) || 0,
        commentCount: Number.parseInt(post?.getAttribute('comment-count') || '0', 10) || 0,
        created: text(post?.getAttribute('created-timestamp') || ''),
        body: bodyText,
        pageText: cleanText(document.body?.innerText || ''),
        comments,
      };

      function cleanText(value) {
        return String(value || '')
          .replace(/\r/g, '')
          .replace(/[ \t]+\n/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      }
    }, MAX_COMMENTS);

    const pageTextLower = raw.pageText.toLowerCase();
    if (
      pageTextLower.includes('blocked by network security') ||
      (!raw.title && !raw.body && raw.comments.length === 0)
    ) {
      throw new Error('Reddit returned a block page.');
    }

    const parts = [];
    if (raw.subreddit) parts.push(`Subreddit: ${raw.subreddit}`);
    parts.push(`Title: ${raw.title}`);
    if (raw.author) parts.push(`Author: u/${raw.author}`);
    parts.push(`Score: ${raw.score} | Comments: ${raw.commentCount}`);
    if (raw.created) parts.push(`Created: ${raw.created}`);
    if (raw.body) parts.push(`\nPost:\n${raw.body}`);
    if (raw.comments.length) {
      parts.push('\nTop comments (Reddit user opinions, sorted by score):');
      for (const comment of raw.comments) {
        const indent = '  '.repeat(Math.min(comment.depth, 4));
        const author = comment.author ? `u/${comment.author}` : 'u/[deleted]';
        parts.push(`${indent}- ${author} (score ${comment.score}): ${comment.body}`);
      }
    }
    let output = cleanText(parts.join('\n'));
    if (output.length > MAX_CHARS) output = `${output.slice(0, MAX_CHARS).trim()}\n\n[Content truncated...]`;
    return output;
  } finally {
    await context.close().catch(() => {});
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    return sendJson(res, 200, { ok: true });
  }
  if (req.method !== 'POST' || req.url !== '/fetch') {
    return sendJson(res, 404, { ok: false, error: 'Not found' });
  }
  if ((req.headers.authorization || '') !== `Bearer ${TOKEN}`) {
    return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
  }
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > 8000) req.destroy();
  });
  req.on('end', () => {
    let url;
    try {
      url = validateRedditUrl(JSON.parse(body || '{}').url);
    } catch {
      url = null;
    }
    if (!url) return sendJson(res, 400, { ok: false, error: 'Only https Reddit URLs are supported.' });
    queue = queue
      .catch(() => {})
      .then(async () => {
        try {
          const text = await fetchThread(url);
          sendJson(res, 200, { ok: true, url, text });
        } catch (error) {
          sendJson(res, 502, { ok: false, error: String(error && error.message ? error.message : error).slice(0, 300) });
        }
      });
  });
});

server.listen(PORT, HOST, () => {
  console.log(`reddit browser service listening on http://${HOST}:${PORT}`);
});
