import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import satori, { type SatoriOptions } from 'satori';
import sharp from 'sharp';
import { formatDate, kindLabel, type Post } from './posts';

const WIDTH = 1200;
const HEIGHT = 630;
const PAD_X = 88;
const COLUMN = WIDTH - 2 * PAD_X;

// Social sites cache a preview by URL. Bump this when the layout changes so
// every image gets a new URL and the new layout is fetched.
const LAYOUT_VERSION = 1;

// Must match the light theme tokens in src/styles/global.css.
const PAPER = '#F8F7F4';
const INK = '#252722';
const MUTED = '#6F7069';
const RULE = '#E6E3DC';
const ACCENT = '#496786';

/** Site-relative path of a post's preview image. */
export function ogImagePath(post: Post): string {
  const hash = createHash('sha256')
    .update(
      JSON.stringify([
        LAYOUT_VERSION,
        post.collection,
        post.data.title,
        post.data.summary,
        post.data.date.toISOString(),
      ]),
    )
    .digest('hex')
    .slice(0, 10);
  return `/og/${post.id}-${hash}.png`;
}

let fonts: SatoriOptions['fonts'] | undefined;

function loadFonts(): SatoriOptions['fonts'] {
  const dir = resolve('node_modules/@fontsource/newsreader/files');
  fonts ??= (['normal', 'italic'] as const).flatMap((style) =>
    ['latin', 'latin-ext'].map((subset) => ({
      name: 'Newsreader',
      data: readFileSync(resolve(dir, `newsreader-${subset}-400-${style}.woff`)),
      weight: 400 as const,
      style,
    })),
  );
  return fonts;
}

type Child = Element | string;
interface Element {
  type: string;
  props: { style?: Record<string, string | number>; children?: Child | Child[] };
}

const el = (type: string, style: Record<string, string | number>, ...children: Child[]): Element => ({
  type,
  props: { style, children: children.length === 1 ? children[0] : children },
});

function titleSize(title: string): number {
  if (title.length <= 40) return 80;
  if (title.length <= 70) return 68;
  return 56;
}

/** A 1200×630 PNG in the site's type and colors: name, title, summary, kind and date. */
export async function renderOgImage(post: Post, site: string): Promise<Buffer> {
  const size = titleSize(post.data.title);
  const card = el(
    'div',
    {
      width: WIDTH,
      height: HEIGHT,
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: `72px ${PAD_X}px 64px`,
      backgroundColor: PAPER,
      color: INK,
      fontFamily: 'Newsreader',
    },
    el(
      'div',
      { display: 'flex', fontSize: 34, fontStyle: 'italic', letterSpacing: -0.5 },
      'Deepam Tater',
      el('span', { color: ACCENT, fontStyle: 'normal' }, '.'),
    ),
    el(
      'div',
      { display: 'flex', flexDirection: 'column', width: COLUMN },
      el(
        'div',
        {
          display: 'block',
          fontSize: size,
          lineHeight: 1.08,
          letterSpacing: -0.025 * size,
          textWrap: 'balance',
          lineClamp: 3,
        },
        post.data.title,
      ),
      el(
        'div',
        {
          display: 'block',
          marginTop: 28,
          fontSize: 30,
          fontStyle: 'italic',
          lineHeight: 1.42,
          color: MUTED,
          lineClamp: 3,
        },
        post.data.summary,
      ),
    ),
    el(
      'div',
      {
        display: 'flex',
        justifyContent: 'space-between',
        width: COLUMN,
        paddingTop: 24,
        borderTop: `1px solid ${RULE}`,
        fontSize: 26,
        color: MUTED,
      },
      el('span', {}, `${kindLabel(post)} · ${formatDate(post.data.date)}`),
      el('span', {}, site),
    ),
  );

  // satori's typings expect a React node; this is the same plain object shape.
  const svg = await satori(card as unknown as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: HEIGHT,
    fonts: loadFonts(),
  });
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}
