import { getCollection, render, type CollectionEntry } from 'astro:content';
import { THOUGHTS, type InlineThought } from '../data/thoughts';
import { getPosts, postUrl } from './posts';

export interface ThoughtLink {
  id: string;
  shortDate: string;
  time: string;
}

export interface RenderedThought {
  id: string;
  date: Date;
  time: string;
  shortDate: string;
  monthYear: string;
  showMonth: boolean;
  plainText: string;
  words: number;
  /** Minutes after noon (0–1439), so one night reads as one continuous span. */
  minuteOfNight: number;
  /** The earlier thought this one picks up, when both are published. */
  continues?: ThoughtLink;
  /** Published thoughts that pick this one up, oldest first. */
  continuedBy: ThoughtLink[];
  /** The essay this thought grew into, once that essay is published. */
  became?: { id: string; title: string; url: string };
  entry?: CollectionEntry<'thoughts'>;
  inline?: InlineThought;
}

const shortFmt = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

const monthFmt = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const stripHtml = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const parseInlineDate = (raw: string): Date => {
  if (raw.includes('T')) {
    return new Date(raw.endsWith('Z') ? raw : `${raw}Z`);
  }
  return new Date(`${raw}T00:00:00Z`);
};

const entryId = (entry: CollectionEntry<'thoughts'>) => entry.id.replace(/[^a-zA-Z0-9-]/g, '-');

/** "02:10 AM" → minutes after noon. */
function minuteOfNight(id: string, time: string): number {
  const m = time.trim().match(/^(\d{1,2}):([0-5]\d)\s*([AP])M$/i);
  if (!m || +m[1] < 1 || +m[1] > 12) {
    throw new Error(`2AM thought "${id}": time "${time}" must look like "02:10 AM".`);
  }
  const hours = (+m[1] % 12) + (m[3].toUpperCase() === 'P' ? 12 : 0);
  return (hours * 60 + +m[2] + 720) % 1440;
}

interface Source {
  id: string;
  date: Date;
  time: string;
  plainText: string;
  continues?: string;
  became?: string;
  entry?: CollectionEntry<'thoughts'>;
  inline?: InlineThought;
}

const toSources = (entries: CollectionEntry<'thoughts'>[]): Source[] => [
  ...entries.map((entry) => ({
    id: entryId(entry),
    date: entry.data.date,
    time: entry.data.time,
    plainText: (entry.body ?? '').replace(/[#>*_`[\]()-]/g, ' ').replace(/\s+/g, ' ').trim(),
    continues: entry.data.continues,
    became: entry.data.became,
    entry,
  })),
  ...THOUGHTS.map((inline) => ({
    id: inline.id,
    date: parseInlineDate(inline.date),
    time: inline.time,
    plainText: stripHtml(inline.html),
    continues: inline.continues,
    became: inline.became,
    inline,
  })),
];

/**
 * Every `continues` and `became` must name something that exists, drafts
 * included, so a typo fails the build instead of quietly dropping a link.
 */
async function validate(all: Source[]) {
  const byId = new Map<string, Source>();
  for (const t of all) {
    if (byId.has(t.id)) throw new Error(`2AM thought id "${t.id}" is used twice.`);
    byId.set(t.id, t);
  }
  const essayDates = new Map((await getCollection('essays')).map((e) => [e.id, e.data.date]));
  const day = (d: Date) => d.toISOString().slice(0, 10);
  for (const t of all) {
    if (t.continues !== undefined) {
      const earlier = byId.get(t.continues);
      if (!earlier) {
        throw new Error(`2AM thought "${t.id}": continues "${t.continues}", which is not a thought id.`);
      }
      if (earlier.date.valueOf() >= t.date.valueOf()) {
        throw new Error(`2AM thought "${t.id}": continues "${t.continues}", which is not earlier.`);
      }
    }
    if (t.became !== undefined) {
      const published = essayDates.get(t.became);
      if (!published) {
        throw new Error(`2AM thought "${t.id}": became "${t.became}", which is not an essay slug.`);
      }
      if (day(t.date) > day(published)) {
        throw new Error(
          `2AM thought "${t.id}" (${day(t.date)}) is dated after the essay it became, "${t.became}" (${day(published)}).`,
        );
      }
    }
  }
}

export async function getThoughts(): Promise<RenderedThought[]> {
  const all = toSources(await getCollection('thoughts'));
  await validate(all);

  const published = all
    .filter((t) => !(import.meta.env.PROD && t.entry?.data.draft))
    .sort((a, b) => b.date.valueOf() - a.date.valueOf());
  const shown = new Map(published.map((t) => [t.id, t]));
  const link = (t: Source): ThoughtLink => ({
    id: t.id,
    shortDate: shortFmt.format(t.date),
    time: t.time,
  });
  const essays = new Map((await getPosts('essays')).map((p) => [p.id, p]));

  let lastMonth = '';
  return published.map((t) => {
    const monthYear = monthFmt.format(t.date);
    const showMonth = monthYear !== lastMonth;
    lastMonth = monthYear;
    const earlier = t.continues ? shown.get(t.continues) : undefined;
    const essay = t.became ? essays.get(t.became) : undefined;
    return {
      id: t.id,
      date: t.date,
      time: t.time,
      shortDate: shortFmt.format(t.date),
      monthYear,
      showMonth,
      plainText: t.plainText,
      words: t.plainText.split(/\s+/).filter(Boolean).length,
      minuteOfNight: minuteOfNight(t.id, t.time),
      continues: earlier ? link(earlier) : undefined,
      continuedBy: published
        .filter((later) => later.continues === t.id)
        .sort((a, b) => a.date.valueOf() - b.date.valueOf())
        .map(link),
      became: essay ? { id: essay.id, title: essay.data.title, url: postUrl(essay) } : undefined,
      entry: t.entry,
      inline: t.inline,
    };
  });
}

/** Published thoughts that grew into the given essay, oldest first. */
export async function thoughtsThatBecame(essayId: string): Promise<RenderedThought[]> {
  return (await getThoughts())
    .filter((t) => t.became?.id === essayId)
    .sort((a, b) => a.date.valueOf() - b.date.valueOf());
}

export const getPublishedThoughts = getThoughts;
export { render };
