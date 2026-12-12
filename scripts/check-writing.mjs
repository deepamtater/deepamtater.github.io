// Runs before `astro build`. Fails on an em or en dash in prose outside double
// quotes and code, a Tier 1 phrase from the writing rules, an image with no alt
// text, or an internal link or image that does not resolve. External links are
// not checked. Drafts are skipped because they are not published.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rel = (path) => relative(root, path).split('\\').join('/');

// Tier 1 of the forbidden list ("edit on single sighting"). Strings match
// case-insensitively on word boundaries; a pattern is for a phrase that is only
// a tell in one position.
const FORBIDDEN = [
  'And that matters.',
  'That distinction matters.',
  'Let that sink in.',
  'Which is exactly the point.',
  'This shows the importance of',
  'At its core, what really matters is',
  'Less a hammer, more a scalpel',
  'a dial worth turning',
  'the real magic happens',
  "Here's the thing.",
  'Let me be clear.',
  'The truth is,',
  'Honestly?',
  'The hard part is',
  "In today's world,",
  'It is important to note that',
  "Let's dive in.",
  'Let me unpack',
  "I'm not saying",
  "This isn't mainly about",
  'A tempting approach would be',
  'You might think',
  { label: 'wild.', pattern: /(?:^|[.!?]["”)]?\s+)(wild\.)/giu },
  '*checks notes*',
  '(yes, really)',
  'because of course it does',
  'turns out',
  "that's not nothing",
  'sit with that',
  'read that again',
  'nobody talks about',
  "can't stop thinking about this",
  'In short,',
  'At the end of the day',
  'To summarize',
  'The future looks bright',
  'Key takeaway:',
  'I hope you found this useful',
  'This concludes our journey',
  'Below is a quick preview',
  'This essay explores',
  'This note explores',
  'The table below compares',
  'This function was added to replace',
  'Compiled from',
  'I hope this helps',
  'Great question',
  "You're absolutely right",
  'While details are limited in available sources',
  'oaicite',
  'contentReference',
  '?utm_source=',
  'Over the years',
  'In life, one learns',
  'Young founders often forget',
  'True mastery requires',
  'Society made you think',
  '99.99% of people',
  'unlock your potential',
  'separate yourself from the masses',
  'The answer is simple, but not easy.',
].map((phrase) => {
  if (typeof phrase !== 'string') return phrase;
  const body = phrase
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/'/g, "['’]")
    .replace(/ /g, '\\s+');
  const start = /^\w/.test(phrase) ? '(?<![\\p{L}\\p{N}_])' : '';
  const end = /\w$/.test(phrase) ? '(?![\\p{L}\\p{N}_])' : '';
  return { label: phrase, pattern: new RegExp(`${start}(${body})${end}`, 'giu') };
});

const COLLECTIONS = [
  { dir: 'src/content/essays', url: (id) => `/essays/${id}/` },
  { dir: 'src/content/notes', url: (id) => `/notes/${id}/` },
  { dir: 'src/content/thoughts', url: () => '/2am/' },
];

const walk = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
      )
    : [];

const frontmatterEnd = (lines) => {
  if (lines[0]?.trim() !== '---') return -1;
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
  return end;
};

const isDraft = (lines) => {
  const end = frontmatterEnd(lines);
  return end > 0 && lines.slice(1, end).some((line) => /^draft:\s*true\s*$/.test(line.trim()));
};

// ── Published entries and the routes the build will generate ──────────────
const entries = COLLECTIONS.flatMap(({ dir, url }) =>
  walk(join(root, dir))
    .filter((file) => /\.mdx?$/.test(file))
    .map((file) => {
      const source = readFileSync(file, 'utf8');
      const lines = source.split(/\r?\n/);
      const id = relative(join(root, dir), file)
        .split('\\')
        .join('/')
        .replace(/\.mdx?$/, '')
        .toLowerCase();
      return { file, lines, id, url: url(id), collection: dir.split('/').pop() };
    })
    .filter(({ lines }) => !isDraft(lines)),
);

const idsOf = (collection) => entries.filter((e) => e.collection === collection).map((e) => e.id);

const siteConfig = readFileSync(join(root, 'src/site.config.ts'), 'utf8');
const topicsMatch = siteConfig.match(/TOPICS\s*=\s*\[([^\]]*)\]/);
if (!topicsMatch) throw new Error('check-writing: could not read TOPICS from src/site.config.ts');
const topics = [...topicsMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);

const DYNAMIC = {
  'essays/[...slug].astro': () => idsOf('essays').map((id) => `/essays/${id}/`),
  'essays/[slug].md.ts': () => idsOf('essays').map((id) => `/essays/${id}.md`),
  'notes/[...slug].astro': () => idsOf('notes').map((id) => `/notes/${id}/`),
  'topics/[tag].astro': () => topics.map((t) => `/topics/${t}/`),
  'tags/[tag].astro': () => topics.map((t) => `/tags/${t}/`),
  // Preview images are named by a content hash and only referenced from meta tags.
  'og/[image].png.ts': () => [],
};

// Written by @astrojs/sitemap, not by a file in src/pages.
const routes = new Set(['/sitemap-index.xml']);
const pagesDir = join(root, 'src/pages');
for (const file of walk(pagesDir)) {
  const path = relative(pagesDir, file).split('\\').join('/');
  if (path.includes('[')) {
    const expand = DYNAMIC[path];
    if (!expand) {
      throw new Error(`check-writing: no route rule for src/pages/${path}; add one to DYNAMIC.`);
    }
    for (const route of expand()) routes.add(route);
  } else if (/\.(astro|md|mdx|html)$/.test(path)) {
    const name = path.replace(/\.(astro|md|mdx|html)$/, '');
    routes.add(name === 'index' ? '/' : `/${name.replace(/(^|\/)index$/, '')}/`);
    if (name === '404') routes.add('/404.html');
  } else if (/\.(ts|js|mjs)$/.test(path)) {
    routes.add(`/${path.replace(/\.(ts|js|mjs)$/, '')}`);
  }
}
for (const file of walk(join(root, 'public'))) {
  routes.add(`/${relative(join(root, 'public'), file).split('\\').join('/')}`);
}

const isExternal = (href) => /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//');

const resolvesUrl = (href, pageUrl) => {
  const target = href.split('#')[0].split('?')[0];
  if (!target) return true;
  let path;
  try {
    path = decodeURI(new URL(target, `https://site.invalid${pageUrl}`).pathname);
  } catch {
    return false;
  }
  return (
    routes.has(path) ||
    (!path.endsWith('/') && routes.has(`${path}/`)) ||
    (path.endsWith('/index.html') && routes.has(path.slice(0, -'index.html'.length)))
  );
};

const resolvesImage = (src, entry) => {
  if (src.startsWith('/')) return resolvesUrl(src, entry.url);
  return existsSync(resolve(dirname(entry.file), decodeURI(src.split(/[?#]/)[0])));
};

// ── Line scanning ─────────────────────────────────────────────────────────
const problems = [];
const report = (entry, line, col, message, excerpt) =>
  problems.push({ file: rel(entry.file), line, col, text: `${message}${excerpt ? `  ${excerpt}` : ''}` });

const blank = (s) => s.replace(/[^\n]/g, ' ');
const maskCode = (s) => s.replace(/(`+)(?:(?!\1)[\s\S])+?\1/g, blank);
const excerptAt = (s, i) =>
  `"${s.slice(Math.max(0, i - 30), i + 30).trim().replace(/\s+/g, ' ')}"`;

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined;
};

function scanProse(entry, lineNo, text, offset, quotes) {
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') quotes.straight = !quotes.straight;
    else if (ch === '“') quotes.curly = true;
    else if (ch === '”') quotes.curly = false;
    else if ((ch === '—' || ch === '–') && !quotes.straight && !quotes.curly) {
      const name = ch === '—' ? 'em dash' : 'en dash';
      report(entry, lineNo, offset + i + 1, `${name} outside quotes`, excerptAt(text, i));
    }
  }
}

function scanPhrases(entry, lineNo, text, offset) {
  for (const { label, pattern } of FORBIDDEN) {
    pattern.lastIndex = 0;
    for (const m of text.matchAll(pattern)) {
      const at = m.index + m[0].indexOf(m[1]);
      report(entry, lineNo, offset + at + 1, `forbidden phrase ${JSON.stringify(label)}`, excerptAt(text, at));
    }
  }
}

function checkImage(entry, lineNo, col, alt, src) {
  if (alt === undefined || !alt.trim()) {
    report(entry, lineNo, col, 'image has no alt text', src ? `"${src}"` : '');
  }
  if (src && !isExternal(src) && !resolvesImage(src, entry)) {
    report(entry, lineNo, col, 'image does not resolve', `"${src}"`);
  }
}

function checkLink(entry, lineNo, col, href) {
  if (!href || href.startsWith('#') || isExternal(href)) return;
  if (!resolvesUrl(href, entry.url)) report(entry, lineNo, col, 'link does not resolve', `"${href}"`);
}

const unquoteYaml = (value) => {
  const v = value.trim();
  if (/^".*"$/.test(v)) return v.slice(1, -1).replace(/\\"/g, '"');
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  return v;
};

for (const entry of entries) {
  const { lines } = entry;
  const fmEnd = frontmatterEnd(lines);

  for (let i = 1; i < fmEnd; i++) {
    const m = lines[i].match(/^(\s*(?:-\s+)?[\w-]+:\s*)(.*)$/);
    const raw = m ? m[2] : lines[i];
    const value = unquoteYaml(raw);
    const offset = (m ? m[1].length : 0) + (/^\s*["']/.test(raw) ? 1 : 0);
    scanProse(entry, i + 1, value, offset, { straight: false, curly: false });
    scanPhrases(entry, i + 1, value, offset);
  }

  const refs = new Map();
  for (const line of lines) {
    const def = line.match(/^\s{0,3}\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s|$)/);
    if (def) refs.set(def[1].toLowerCase(), def[2]);
  }

  let fence = null;
  let comment = false;
  let quotes = { straight: false, curly: false };

  for (let i = fmEnd + 1; i < lines.length; i++) {
    const lineNo = i + 1;
    let line = lines[i];

    const fenceMark = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (fenceMark && fenceMark[1][0] === fence[0] && fenceMark[1].length >= fence.length && !line.slice(fenceMark[0].length).trim()) {
        fence = null;
      }
      continue;
    }
    if (fenceMark) {
      fence = fenceMark[1];
      continue;
    }

    if (comment) {
      const close = line.indexOf('-->');
      if (close < 0) continue;
      comment = false;
      line = blank(line.slice(0, close + 3)) + line.slice(close + 3);
    }
    line = line.replace(/<!--[\s\S]*?-->/g, blank);
    const open = line.indexOf('<!--');
    if (open >= 0) {
      comment = true;
      line = line.slice(0, open);
    }

    if (!line.trim() || /^\s{0,3}#{1,6}\s/.test(line) || /^\s*(?:[-*+]|\d+[.)])\s/.test(line)) {
      quotes = { straight: false, curly: false };
    }
    if (!line.trim()) continue;
    if (entry.file.endsWith('.mdx') && /^(?:import|export)\s/.test(line)) continue;
    if (/^\s{0,3}\[[^\]]+\]:\s/.test(line)) {
      const def = line.match(/^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/);
      checkLink(entry, lineNo, line.indexOf(def[1]) + 1, def[1]);
      continue;
    }

    const code = maskCode(line);
    let prose = code;

    for (const m of code.matchAll(/<img\b[^>]*>/gi)) {
      checkImage(entry, lineNo, m.index + 1, attr(m[0], 'alt'), attr(m[0], 'src'));
    }
    for (const m of code.matchAll(/<a\b[^>]*>/gi)) {
      checkLink(entry, lineNo, m.index + 1, attr(m[0], 'href'));
    }
    prose = prose.replace(/<\/?[A-Za-z][^>]*>/g, blank);

    for (const m of code.matchAll(/!\[([^\]]*)\]\(\s*<?([^\s)>]*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g)) {
      checkImage(entry, lineNo, m.index + 1, m[1], m[2]);
      prose = prose.slice(0, m.index + 2 + m[1].length) + blank(m[0].slice(2 + m[1].length)) + prose.slice(m.index + m[0].length);
    }
    for (const m of code.matchAll(/!\[([^\]]*)\]\[([^\]]*)\]/g)) {
      const src = refs.get((m[2] || m[1]).toLowerCase());
      checkImage(entry, lineNo, m.index + 1, m[1], src);
      if (!src) report(entry, lineNo, m.index + 1, 'image reference is not defined', `"${m[0]}"`);
    }
    for (const m of code.matchAll(/(?<!!)\[([^\]]*)\]\(\s*<?([^\s)>]*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g)) {
      checkLink(entry, lineNo, m.index + 1, m[2]);
      const urlStart = m.index + 1 + m[1].length + 1;
      prose = prose.slice(0, urlStart) + blank(code.slice(urlStart, m.index + m[0].length)) + prose.slice(m.index + m[0].length);
    }
    for (const m of code.matchAll(/(?<![!\]])\[([^\]]+)\](?:\[([^\]]*)\])?(?!\(|:)/g)) {
      const key = (m[2] || m[1]).toLowerCase();
      if (refs.has(key) && m[2] !== undefined) checkLink(entry, lineNo, m.index + 1, refs.get(key));
    }
    scanProse(entry, lineNo, prose, 0, quotes);
    scanPhrases(entry, lineNo, code, 0);
  }
}

if (problems.length) {
  console.error(`check-writing: ${problems.length} problem${problems.length === 1 ? '' : 's'}\n`);
  problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.col - b.col);
  for (const p of problems) console.error(`  ${p.file}:${p.line}:${p.col}  ${p.text}`);
  console.error('');
  process.exit(1);
}

console.log(`check-writing: ${entries.length} published file${entries.length === 1 ? '' : 's'} pass.`);
