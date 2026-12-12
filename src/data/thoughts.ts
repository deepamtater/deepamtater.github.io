export interface InlineThought {
  id: string;
  date: string;
  time: string;
  html: string;
  /** Id of the earlier thought this one picks up. */
  continues?: string;
  /** Slug of the essay this thought grew into. */
  became?: string;
}

/**
 * Append a quick 2AM thought here (or add a Markdown file in src/content/thoughts/).
 */
export const THOUGHTS: InlineThought[] = [];
