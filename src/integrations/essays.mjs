// @ts-check
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** @typedef {{ type: string, tagName?: string, value?: string, properties?: Record<string, unknown>, children?: HastNode[] }} HastNode */

let outDir = /** @type {URL | undefined} */ (undefined);
let basePath = '/';

/**
 * Build-time markup for essays: inline SVG charts, and split each body
 * paragraph into its first sentence and the rest for the Skim view.
 * @returns {import('astro').AstroIntegration}
 */
export function essays() {
  return {
    name: 'essays',
    hooks: {
      'astro:config:setup': ({ config }) => {
        const options = /** @type {any} */ (config.markdown.processor)?.options;
        if (!Array.isArray(options?.hastPlugins)) {
          throw new Error('essays: the markdown processor does not accept hast plugins.');
        }
        const essaysDir = new URL('./src/content/essays/', config.root).href.toLowerCase();
        options.hastPlugins.push(essayPlugin(config.publicDir, essaysDir));
      },
      'astro:config:done': ({ config }) => {
        outDir = config.outDir;
        basePath = config.base;
      },
    },
  };
}

/**
 * Sitemap `serialize` hook: an essay's lastmod is the modified time its own
 * page declares, so the sitemap and the page cannot disagree.
 * @param {import('@astrojs/sitemap').SitemapItem} item
 */
export function withEssayLastmod(item) {
  if (!outDir) return item;
  const base = basePath.replace(/\/?$/, '/');
  const path = new URL(item.url).pathname;
  if (!path.startsWith(base)) return item;
  const route = path.slice(base.length);
  if (!/^essays\/[^/]+\/$/.test(route)) return item;
  const file = new URL(`${route}index.html`, outDir);
  if (!existsSync(file)) return item;
  const match = readFileSync(file, 'utf8').match(
    /<meta property="article:modified_time" content="([^"]+)"/,
  );
  return match ? { ...item, lastmod: match[1] } : item;
}

/**
 * Astro reuses an essay's rendered HTML until the markdown file or the
 * serializable config changes. Charts and this file are inputs to that HTML,
 * so their hash rides along in the config as `cacheKey`.
 * @param {URL} publicDir
 */
function cacheKey(publicDir) {
  const hash = createHash('sha256').update(readFileSync(new URL(import.meta.url)));
  const images = new URL('./images/', publicDir);
  if (existsSync(images)) {
    for (const name of readdirSync(images).filter((n) => n.endsWith('.svg')).sort()) {
      hash.update(name).update(readFileSync(new URL(name, images)));
    }
  }
  return hash.digest('hex');
}

/**
 * @param {URL} publicDir
 * @param {string} essaysDir lowercased file URL of src/content/essays/
 */
function essayPlugin(publicDir, essaysDir) {
  return {
    name: 'essay-markup',
    cacheKey: cacheKey(publicDir),
    element: {
      filter: ['p'],
      /**
       * @param {HastNode} node
       * @param {any} ctx
       */
      visit(node, ctx) {
        if (!ctx.fileURL?.href.toLowerCase().startsWith(essaysDir)) return;
        const parent = ctx.parent(node);
        if (parent?.type !== 'root') return;
        const kids = meaningful(node.children ?? []);

        if (isImage(kids)) {
          const chart = inlineChart(kids[0], publicDir);
          ctx.replaceNode(node, {
            type: 'element',
            tagName: 'p',
            properties: { ...node.properties, className: ['skim-hide'] },
            children: chart ? [chart] : node.children ?? [],
          });
          return;
        }

        if (isCaption(kids, node, parent, ctx)) {
          ctx.setProperty(node, 'className', ['skim-hide']);
          return;
        }

        const children = splitFirstSentence(node.children ?? []);
        if (children) {
          ctx.replaceNode(node, {
            type: 'element',
            tagName: 'p',
            properties: { ...node.properties },
            children,
          });
        }
      },
    },
  };
}

/** @param {HastNode[]} children */
const meaningful = (children) =>
  children.filter((c) => !(c.type === 'text' && !c.value?.trim()));

/** @param {HastNode[]} kids */
const isImage = (kids) =>
  kids.length === 1 && kids[0].type === 'element' && kids[0].tagName === 'img';

/**
 * A caption is a paragraph that is one emphasis run, right after an image.
 * @param {HastNode[]} kids
 * @param {HastNode} node
 * @param {HastNode} parent
 * @param {any} ctx
 */
function isCaption(kids, node, parent, ctx) {
  if (kids.length !== 1 || kids[0].type !== 'element' || kids[0].tagName !== 'em') return false;
  const siblings = parent.children ?? [];
  for (let i = ctx.indexOf(node) - 1; i >= 0; i--) {
    const prev = siblings[i];
    if (prev.type === 'text' && !prev.value?.trim()) continue;
    return prev.type === 'element' && prev.tagName === 'p' && isImage(meaningful(prev.children ?? []));
  }
  return false;
}

/**
 * Replace a local `/images/*.svg` image with the SVG itself, so the chart
 * takes the page's fonts and theme colors. The alt text becomes its label.
 * @param {HastNode} img
 * @param {URL} publicDir
 * @returns {HastNode | null}
 */
function inlineChart(img, publicDir) {
  const src = String(img.properties?.src ?? '');
  if (!/^\/images\/[^?#]+\.svg$/.test(src)) return null;
  const file = new URL(`.${decodeURI(src)}`, publicDir);
  if (!existsSync(file)) return null;
  const svg = readFileSync(file, 'utf8')
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[^>]*>\s*/, '')
    .trim();
  if (!svg.startsWith('<svg')) {
    throw new Error(`essays: ${fileURLToPath(file)} does not start with <svg>.`);
  }
  const alt = String(img.properties?.alt ?? '');
  return {
    type: 'raw',
    value: svg.replace(
      /^<svg\b/,
      `<svg class="chart" role="img" aria-label="${escapeAttribute(alt)}"`,
    ),
  };
}

/** @param {string} value */
const escapeAttribute = (value) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * Wrap everything after the first sentence in `<span class="skim-rest">`.
 * Returns null when the paragraph is one sentence or has no safe split.
 * @param {HastNode[]} children
 * @returns {HastNode[] | null}
 */
function splitFirstSentence(children) {
  /** @type {{ child: number, offset: number }[]} */
  const at = [];
  let text = '';
  /** @type {boolean[]} */
  const code = [];

  children.forEach((child, index) => {
    if (child.type === 'text') {
      for (let i = 0; i < (child.value ?? '').length; i++) {
        at.push({ child: index, offset: i });
        code.push(false);
      }
      text += child.value ?? '';
    } else {
      const inner = flatten(child);
      for (const c of inner) {
        at.push({ child: -1, offset: -1 });
        code.push(c.code);
      }
      text += inner.map((c) => c.char).join('');
    }
  });

  const split = firstSentenceEnd(text, code);
  if (split < 0) return null;
  const { child, offset } = at[split];
  if (child < 0) return null;

  const head = /** @type {HastNode} */ (children[child]);
  const value = head.value ?? '';
  return [
    ...children.slice(0, child),
    ...(offset > 0 ? [{ type: 'text', value: value.slice(0, offset) }] : []),
    {
      type: 'element',
      tagName: 'span',
      properties: { className: ['skim-rest'] },
      children: [{ type: 'text', value: value.slice(offset) }, ...children.slice(child + 1)],
    },
  ];
}

/**
 * @param {HastNode} node
 * @param {boolean} [inCode]
 * @returns {{ char: string, code: boolean }[]}
 */
function flatten(node, inCode = false) {
  const isCode = inCode || (node.type === 'element' && node.tagName === 'code');
  if (node.type === 'text') {
    return [...(node.value ?? '')].map((char) => ({ char, code: isCode }));
  }
  if (node.type === 'element' && node.tagName === 'img') {
    return [{ char: '\uFFFC', code: true }];
  }
  if (node.type === 'element' && node.tagName === 'br') {
    return [{ char: '\n', code: false }];
  }
  return (node.children ?? []).flatMap((c) => flatten(c, isCode));
}

const NOT_AN_END = /^(?:vs|e\.g|i\.e|mr|mrs|ms|dr)$/i;
const OPENERS = /^["“‘(\[]+/;

/**
 * Index where the second sentence begins (the whitespace after the first
 * sentence), or -1 when the text is a single sentence or the end of the first
 * sentence is ambiguous. Periods in decimals, money, "vs.", "e.g.", "i.e.",
 * initials, and inside quotes or parentheses never end a sentence; when one of
 * those quoted or parenthesized periods looks like it ends the sentence, the
 * paragraph has no safe split.
 * @param {string} text
 * @param {boolean[]} [code] characters to ignore (inline code)
 */
export function firstSentenceEnd(text, code = []) {
  let straight = false;
  let curly = 0;
  let paren = 0;

  for (let i = 0; i < text.length; i++) {
    if (code[i]) continue;
    const ch = text[i];
    if (ch === '"') straight = !straight;
    else if (ch === '“') curly++;
    else if (ch === '”') curly = Math.max(0, curly - 1);
    else if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;
    if (ch === '.' && (text[i - 1] === '.' || text[i + 1] === '.')) continue;
    if (!code[i + 1] && /[.!?]/.test(text[i + 1] ?? '')) continue;

    const inside = straight || curly > 0 || paren > 0;
    let j = i + 1;
    /** @type {boolean} */
    let s = straight;
    /** @type {number} */
    let c = curly;
    /** @type {number} */
    let p = paren;
    while (j < text.length && !code[j] && /["”’)]/.test(text[j])) {
      if (text[j] === '"') s = !s;
      else if (text[j] === '”') c = Math.max(0, c - 1);
      else if (text[j] === ')') p = Math.max(0, p - 1);
      j++;
    }
    if (!text.slice(j).trim()) return -1;
    if (!/\s/.test(text[j])) continue;

    let k = j;
    while (/\s/.test(text[k])) k++;
    const startsSentence = /[\p{Lu}\p{N}"“‘(\[$]/u.test(text[k]);

    if (inside) {
      if (!s && c === 0 && p === 0 && startsSentence) return -1;
      straight = s;
      curly = c;
      paren = p;
      i = j - 1;
      continue;
    }

    const word = (text.slice(0, i).match(/(\S+)$/)?.[1] ?? '').replace(OPENERS, '');
    if (NOT_AN_END.test(word) || /^\p{Lu}$/u.test(word)) continue;
    return startsSentence ? j : -1;
  }
  return -1;
}
