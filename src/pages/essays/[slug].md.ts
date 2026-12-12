import type { APIRoute, GetStaticPaths } from 'astro';
import { formatDate, getPosts, type Post } from '../../lib/posts';

export const getStaticPaths = (async () => {
  const posts = await getPosts('essays');
  return posts.map((post) => ({ params: { slug: post.id }, props: { post } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<{ post: Post }> = ({ props: { post } }) => {
  const markdown = [
    `# ${post.data.title}`,
    '',
    formatDate(post.data.date),
    '',
    `> ${post.data.summary}`,
    '',
    (post.body ?? '').trim(),
    '',
  ].join('\n');

  return new Response(markdown, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
