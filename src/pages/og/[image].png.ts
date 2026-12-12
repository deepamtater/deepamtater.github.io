import type { APIRoute, GetStaticPaths } from 'astro';
import { ogImagePath, renderOgImage } from '../../lib/og';
import { getPosts, type Post } from '../../lib/posts';
import { url } from '../../lib/url';

export const getStaticPaths = (async () => {
  const posts = await getPosts('essays');
  return posts.map((post) => ({
    params: { image: ogImagePath(post).slice('/og/'.length, -'.png'.length) },
    props: { post },
  }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<{ post: Post }> = async ({ props: { post }, site }) => {
  const home = new URL(url('/'), site ?? 'https://deepamtater.github.io');
  const label = `${home.host}${home.pathname}`.replace(/\/$/, '');
  const png = await renderOgImage(post, label);
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
