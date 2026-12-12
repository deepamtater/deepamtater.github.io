// @ts-check
import sitemap from '@astrojs/sitemap';
import { existsSync, readFileSync } from 'node:fs';

/**
 * @astrojs/sitemap, driven by what each built page says about itself: a page
 * whose robots meta says noindex is left out, and a page that declares
 * article:modified_time gets it as lastmod.
 * @returns {import('astro').AstroIntegration[]}
 */
export function sitemapFromPages() {
  /** @type {URL | undefined} */
  let outDir;
  let base = '/';

  /** @param {string} url */
  const builtPage = (url) => {
    if (!outDir) return undefined;
    const prefix = base.replace(/\/?$/, '/');
    const path = new URL(url).pathname;
    if (!path.startsWith(prefix)) return undefined;
    const route = path.slice(prefix.length);
    const file = new URL(route === '' || route.endsWith('/') ? `${route}index.html` : route, outDir);
    return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  };

  return [
    {
      name: 'sitemap-from-pages',
      hooks: {
        'astro:config:done': ({ config }) => {
          outDir = config.outDir;
          base = config.base;
        },
      },
    },
    sitemap({
      serialize(item) {
        const html = builtPage(item.url);
        if (!html) return item;
        if (/<meta name="robots" content="noindex\b/.test(html)) return undefined;
        const modified = html.match(/<meta property="article:modified_time" content="([^"]+)"/);
        return modified ? { ...item, lastmod: modified[1] } : item;
      },
    }),
  ];
}
