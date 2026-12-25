const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { chromium } = require('playwright');

const PORT = Number(process.env.REDDIT_BROWSER_PORT || 3011);
const HOST = process.env.REDDIT_BROWSER_HOST || '127.0.0.1';
const LAUNCH_CHANNEL = (process.env.REDDIT_BROWSER_CHANNEL || '').trim();

function readOption(key, fallback = '') {
  try {
    const options = JSON.parse(fs.readFileSync('/data/options.json', 'utf8'));
    return options && typeof options[key] === 'string' ? options[key] : fallback;
  } catch {
    return fallback;
  }
}

const TOKEN = (
  process.env.REDDIT_BROWSER_TOKEN ||
  readOption('reddit_browser_token') ||
  (fs.existsSync(path.join(__dirname, 'token.txt')) ? fs.readFileSync(path.join(__dirname, 'token.txt'), 'utf8') : '')
).trim();
const MAX_ROOT_THREADS = Number(process.env.REDDIT_MAX_ROOT_THREADS || 10);
const MAX_COMMENTS = Number(process.env.REDDIT_MAX_COMMENTS || 80);
const MAX_COMMENTS_PER_ROOT = Number(process.env.REDDIT_MAX_COMMENTS_PER_ROOT || 20);
const MAX_DEPTH = Number(process.env.REDDIT_MAX_DEPTH || 5);
const MAX_CHARS = Number(process.env.REDDIT_MAX_CHARS || 18000);
const MAX_POST_CHARS = Number(process.env.REDDIT_MAX_POST_CHARS || 4000);
const EXPAND_LIMIT = Number(process.env.REDDIT_EXPAND_LIMIT || 30);
const EXPAND_BUDGET_MS = Number(process.env.REDDIT_EXPAND_BUDGET_MS || 28000);
const SCROLL_ROUNDS = Number(process.env.REDDIT_SCROLL_ROUNDS || 12);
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
  const launchOptions = {
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  };
  if (LAUNCH_CHANNEL) launchOptions.channel = LAUNCH_CHANNEL;
  browser = await chromium.launch(launchOptions);
  return browser;
}

function cleanText(value) {
  return String(value || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function truncateText(value, limit) {
  const text = String(value || '');
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 24)).trimEnd()}\n[Content truncated...]`;
}

async function commentCount(page) {
  return page.evaluate(() => document.querySelectorAll('shreddit-comment').length);
}

async function clickNextMoreReplies(page) {
  return page.evaluate(() => {
    const partials = [...document.querySelectorAll('faceplate-partial.more-comments-partial')]
      .filter((partial) => {
        const rect = partial.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && partial.querySelector('button');
      })
      .map((partial) => {
        const owner = partial.closest('shreddit-comment');
        const score = owner ? Number.parseInt(owner.getAttribute('score') || '0', 10) || 0 : 0;
        return { partial, score, text: (partial.innerText || '').trim().slice(0, 80) };
      })
      .sort((a, b) => b.score - a.score);
    if (!partials.length) return null;
    const target = partials[0];
    target.partial.scrollIntoView({ block: 'center' });
    const button = target.partial.querySelector('button');
    button.click();
    return target.text;
  });
}

async function expandThread(page) {
  const deadline = Date.now() + EXPAND_BUDGET_MS;
  let clicks = 0;
  let stableRounds = 0;

  for (let round = 0; round < SCROLL_ROUNDS && Date.now() < deadline; round += 1) {
    const before = await commentCount(page);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(900);

    let clickedThisRound = 0;
    while (clicks < EXPAND_LIMIT && Date.now() < deadline) {
      const label = await clickNextMoreReplies(page);
      if (label === null) break;
      clicks += 1;
      clickedThisRound += 1;
      await page.waitForTimeout(1200);
      const afterClick = await commentCount(page);
      if (afterClick > before + 40) break;
    }

    const after = await commentCount(page);
    if (after === before && clickedThisRound === 0) {
      stableRounds += 1;
      if (stableRounds >= 2) break;
      await page.waitForTimeout(500);
    } else {
      stableRounds = 0;
    }
  }
  return clicks;
}

async function extractPage(page) {
  return page.evaluate(() => {
    function clean(value) {
      return String(value || '')
        .replace(/\r/g, '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }

    const post = document.querySelector('shreddit-post');
    const postBodyNode = post?.querySelector('[slot="text-body"]');
    const postData = {
      title: clean(post?.getAttribute('post-title') || document.title),
      subreddit: clean(post?.getAttribute('subreddit-prefixed-name') || ''),
      author: clean(post?.getAttribute('author') || ''),
      score: Number.parseInt(post?.getAttribute('score') || '0', 10) || 0,
      commentCount: Number.parseInt(post?.getAttribute('comment-count') || '0', 10) || 0,
      created: clean(post?.getAttribute('created-timestamp') || ''),
      postId: clean(post?.getAttribute('id') || '').replace(/^t3_/, ''),
      body: clean(postBodyNode?.innerText || postBodyNode?.textContent || ''),
      pageText: clean(document.body?.innerText || ''),
    };

    const comments = [...document.querySelectorAll('shreddit-comment')]
      .map((node) => {
        const bodyNode = node.querySelector('[slot="comment"] .md') || node.querySelector('[slot="comment"]');
        const id = clean(node.getAttribute('thingid') || '').replace(/^t1_/, '');
        const parentId = clean(node.getAttribute('parentid') || '').replace(/^t[13]_/, '');
        return {
          id,
          parentId,
          depth: Number.parseInt(node.getAttribute('depth') || '0', 10) || 0,
          author: clean(node.getAttribute('author') || ''),
          score: Number.parseInt(node.getAttribute('score') || '0', 10) || 0,
          created: clean(node.getAttribute('created-timestamp') || ''),
          permalink: clean(node.getAttribute('permalink') || ''),
          body: clean(bodyNode?.innerText || bodyNode?.textContent || ''),
        };
      })
      .filter((comment) => comment.id);

    const partialMarkers = [...document.querySelectorAll('faceplate-partial.more-comments-partial')]
      .map((partial) => {
        const owner = partial.closest('shreddit-comment');
        const text = clean(partial.innerText || partial.textContent || '');
        if (!text) return null;
        return {
          parentId: owner ? clean(owner.getAttribute('thingid') || '').replace(/^t1_/, '') : '',
          label: text.slice(0, 80),
        };
      })
      .filter(Boolean);

    const continueMarkers = [...document.querySelectorAll('a, button')]
      .map((node) => {
        const text = clean(node.innerText || node.textContent || '');
        if (!/continue this thread/i.test(text)) return null;
        const owner = node.closest('shreddit-comment');
        return {
          parentId: owner ? clean(owner.getAttribute('thingid') || '').replace(/^t1_/, '') : '',
          label: text.slice(0, 80),
        };
      })
      .filter(Boolean);

    return { post: postData, comments, partialMarkers: [...partialMarkers, ...continueMarkers] };
  });
}

function buildTree(comments) {
  const byId = new Map();
  for (const comment of comments) {
    if (!byId.has(comment.id)) {
      byId.set(comment.id, { ...comment, children: [] });
    }
  }

  const roots = [];
  for (const comment of byId.values()) {
    const parent = comment.parentId && comment.parentId !== comment.id ? byId.get(comment.parentId) : null;
    if (parent) parent.children.push(comment);
    else roots.push(comment);
  }

  const sortNodes = (nodes) => {
    nodes.sort((a, b) => b.score - a.score || String(a.created).localeCompare(String(b.created)));
    for (const node of nodes) sortNodes(node.children);
  };
  sortNodes(roots);
  return { roots, byId };
}

function countSubtree(node) {
  return 1 + (node.children || []).reduce((total, child) => total + countSubtree(child), 0);
}

function renderTree(extraction) {
  const { post } = extraction;
  const { roots, byId } = buildTree(extraction.comments);
  const totalLoaded = byId.size;
  const reported = post.commentCount || totalLoaded;
  const partialsByParent = new Map();
  const orphanPartials = [];
  for (const marker of extraction.partialMarkers) {
    if (marker.parentId && byId.has(marker.parentId)) {
      const list = partialsByParent.get(marker.parentId) || [];
      list.push(marker.label);
      partialsByParent.set(marker.parentId, list);
    } else {
      orphanPartials.push(marker.label);
    }
  }

  const lines = [];
  const renderedIds = new Set();
  let charCount = 0;
  let shown = 0;
  let omittedByLimit = 0;
  let truncated = false;

  const pushLine = (line) => {
    const text = String(line ?? '');
    if (charCount + text.length + 1 > MAX_CHARS) {
      truncated = true;
      return false;
    }
    lines.push(text);
    charCount += text.length + 1;
    return true;
  };

  const pushBody = (text, indent) => {
    const value = String(text || '').trim();
    if (!value) return true;
    for (const rawLine of value.split('\n')) {
      let line = `${indent}${rawLine}`.trimEnd();
      if (!line) continue;
      const remaining = MAX_CHARS - charCount - 1;
      if (remaining <= 0) {
        truncated = true;
        return false;
      }
      if (line.length > remaining) {
        line = `${line.slice(0, Math.max(0, remaining - 12)).trimEnd()}…`;
        truncated = true;
        pushLine(line);
        return false;
      }
      if (!pushLine(line)) {
        truncated = true;
        return false;
      }
    }
    return true;
  };

  if (post.subreddit) pushLine(`Subreddit: ${post.subreddit}`);
  pushLine(`Title: ${post.title}`);
  if (post.author) pushLine(`Author: u/${post.author}`);
  pushLine(`Score: ${post.score} | Comments: ${reported}${reported !== totalLoaded ? ` (loaded ${totalLoaded})` : ''}`);
  if (post.created) pushLine(`Created: ${post.created}`);
  if (post.body) {
    const postBody = truncateText(post.body, MAX_POST_CHARS);
    pushLine('Post:');
    for (const rawLine of postBody.split('\n')) {
      if (!pushLine(rawLine.trimEnd())) break;
    }
  } else {
    pushLine('Post: (no text body)');
  }
  pushLine('');
  pushLine(`Top comments (threaded, sorted by score; ${totalLoaded} loaded of ${reported} reported):`);

  const appendMarker = (indent, text) => {
    pushLine(`${indent}[${text}]`);
  };

  const renderNode = (node, depth, numbering, indent, perRootState) => {
    if (truncated) return 0;

    const suffix = partialsByParent.get(node.id) || [];
    if (depth > MAX_DEPTH) {
      const hidden = countSubtree(node);
      omittedByLimit += hidden;
      return hidden;
    }
    if (shown >= MAX_COMMENTS || perRootState.shown >= MAX_COMMENTS_PER_ROOT) {
      const hidden = countSubtree(node);
      omittedByLimit += hidden;
      return hidden;
    }

    const header = `${indent}${numbering}. u/${node.author || '[deleted]'} (score ${node.score}):`;
    if (!pushLine(header)) {
      const hidden = countSubtree(node);
      omittedByLimit += hidden;
      return hidden;
    }
    shown += 1;
    perRootState.shown += 1;
    renderedIds.add(node.id);

    const bodyIndent = `${indent}  `;
    if (node.body) {
      const remaining = Math.max(200, MAX_CHARS - charCount - 80);
      const bodyText = truncateText(node.body, Math.min(2500, remaining));
      if (!pushBody(bodyText, `${bodyIndent}`)) {
        truncated = true;
        return 0;
      }
    }

    for (const marker of suffix) {
      appendMarker(bodyIndent, marker);
    }

    let hiddenChildren = 0;
    let startedChildren = 0;
    for (let index = 0; index < node.children.length; index += 1) {
      const child = node.children[index];
      if (truncated) {
        hiddenChildren += countSubtree(child);
        continue;
      }
      if (depth + 1 > MAX_DEPTH || shown >= MAX_COMMENTS || perRootState.shown >= MAX_COMMENTS_PER_ROOT) {
        hiddenChildren += countSubtree(child);
        continue;
      }
      if (!startedChildren) {
        if (charCount > MAX_CHARS - 120) {
          hiddenChildren += countSubtree(child);
          truncated = true;
          continue;
        }
      }
      startedChildren += 1;
      renderNode(child, depth + 1, `${numbering}.${startedChildren}`, `${indent}   `, perRootState);
    }
    if (hiddenChildren > 0) {
      appendMarker(bodyIndent, `${hiddenChildren} more repl${hiddenChildren === 1 ? 'y' : 'ies'} not shown (depth/limit)`);
      omittedByLimit += hiddenChildren;
    }
    return hiddenChildren;
  };

  for (let index = 0; index < roots.length; index += 1) {
    const root = roots[index];
    if (truncated || index >= MAX_ROOT_THREADS || shown >= MAX_COMMENTS) {
      omittedByLimit += countSubtree(root) + roots.slice(index + 1).reduce((n, r) => n + countSubtree(r), 0);
      break;
    }
    if (charCount > MAX_CHARS - 300) {
      omittedByLimit += roots.slice(index).reduce((n, r) => n + countSubtree(r), 0);
      truncated = true;
      break;
    }
    renderNode(root, 1, `${index + 1}`, '', { shown: 0 });
  }

  // Partials for branches that weren't rendered at all.
  for (const [parentId, labels] of partialsByParent.entries()) {
    if (!renderedIds.has(parentId)) {
      for (const label of labels) orphanPartials.push(label);
    }
  }
  void byId;

  if (orphanPartials.length) {
    const uniqueOrphans = [...new Set(orphanPartials)];
    pushLine('');
    for (const label of uniqueOrphans) pushLine(`[Not expanded: ${label}]`);
  }
  const hiddenOverall = Math.max(0, totalLoaded - shown);
  if (truncated || hiddenOverall > 0 || roots.length > MAX_ROOT_THREADS) {
    const parts = [];
    if (shown < totalLoaded) parts.push(`${hiddenOverall} loaded comment${hiddenOverall === 1 ? '' : 's'} not shown`);
    if (reported > totalLoaded) parts.push(`${reported - totalLoaded} comments not loaded from page`);
    if (omittedByLimit > 0 && !parts.length) parts.push(`${omittedByLimit} comments omitted`);
    if (parts.length) pushLine(`[Truncated: ${parts.join('; ')}]`);
  }

  let output = cleanText(lines.join('\n'));
  if (output.length > MAX_CHARS) {
    output = `${output.slice(0, MAX_CHARS - 28).trimEnd()}\n[Truncated to fit output limit]`;
  }
  return output;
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
    await page.waitForTimeout(2000);
    await page.waitForSelector('shreddit-comment', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(800);

    const clicks = await expandThread(page);
    const extraction = await extractPage(page);
    const pageTextLower = (extraction.post.pageText || '').toLowerCase();
    if (
      pageTextLower.includes('blocked by network security') ||
      (!extraction.post.title && !extraction.post.body && extraction.comments.length === 0)
    ) {
      throw new Error('Reddit returned a block page.');
    }
    if (!extraction.post.title && !extraction.comments.length) {
      throw new Error('Reddit returned no readable thread.');
    }
    const output = renderTree(extraction);
    if (!output || output.length < 20) {
      throw new Error('Reddit returned an empty thread.');
    }
    console.log(
      `thread ${url} comments=${extraction.comments.length} partials=${extraction.partialMarkers.length} clicks=${clicks} chars=${output.length}`
    );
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
