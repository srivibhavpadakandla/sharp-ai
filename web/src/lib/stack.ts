import config from '../../../worker/wrangler.toml?raw';

/** Read from the Worker's own settings, so the page names the model that is running. */
const setting = (key: string) => {
  const value = config.match(new RegExp(`^${key}\\s*=\\s*"([^"]+)"`, 'm'))?.[1];
  if (!value) throw new Error(`${key} is missing from worker/wrangler.toml`);
  return value;
};
/** `gemini-3.7-flash` -> `Gemini 3.7 Flash` */
const modelName = (id: string) => id.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ').replace('Flash Lite', 'Flash-Lite');

export interface Tool {name: string; url: string; does: string}
export interface ToolGroup {title: string; tools: Tool[]}

export const STACK: ToolGroup[] = [
  {title: 'Writing the answer', tools: [
    {name: modelName(setting('GEMINI_MODEL')), url: 'https://ai.google.dev/gemini-api/docs/models', does: 'Google’s language model. It writes every answer from the sections the search found.'},
    {name: modelName(setting('GEMINI_FAST_MODEL')), url: 'https://ai.google.dev/gemini-api/docs/models', does: 'Rewrites a search that came back weak, and steps in when the main model is out of quota.'},
  ]},
  {title: 'Finding the right page', tools: [
    {name: 'Cloudflare Vectorize', url: 'https://developers.cloudflare.com/vectorize/', does: 'Search by meaning, so “robot drifts sideways” finds the page on strafing correction.'},
    {name: 'BGE Base v1.5', url: 'https://huggingface.co/BAAI/bge-base-en-v1.5', does: 'The open model that turns each section and each question into numbers for that search.'},
    {name: 'Cloudflare D1', url: 'https://developers.cloudflare.com/d1/', does: 'SQLite full-text search, for exact method names, error text and rule numbers.'},
    {name: 'Workers AI', url: 'https://developers.cloudflare.com/workers-ai/', does: 'Runs BGE when you ask something.'},
  ]},
  {title: 'Building the index', tools: [
    {name: 'Node.js', url: 'https://nodejs.org', does: 'Our own scripts split every page at its headings, so a citation lands on the right section.'},
    {name: 'Transformers.js', url: 'https://huggingface.co/docs/transformers.js', does: 'Runs BGE on our computer when the index is rebuilt.'},
    {name: 'Poppler', url: 'https://poppler.freedesktop.org', does: 'Reads the text out of the Competition Manual PDF.'},
  ]},
  {title: 'Running it', tools: [
    {name: 'Cloudflare Pages', url: 'https://pages.cloudflare.com', does: 'Serves this site.'},
    {name: 'Cloudflare Workers', url: 'https://workers.cloudflare.com', does: 'Takes your question, runs the search and streams the answer back.'},
    {name: 'Workers KV', url: 'https://developers.cloudflare.com/kv/', does: 'Remembers recent answers and keeps count of the daily limit.'},
    {name: 'Turnstile', url: 'https://www.cloudflare.com/products/turnstile/', does: 'Keeps bots out without a puzzle.'},
    {name: 'GitHub Actions', url: 'https://github.com/features/actions', does: 'Publishes each update.'},
  ]},
  {title: 'What you see', tools: [
    {name: 'Astro', url: 'https://astro.build', does: 'Builds the pages.'},
    {name: 'React', url: 'https://react.dev', does: 'The chat, the path planner and the source search.'},
    {name: 'Three.js', url: 'https://threejs.org', does: 'The honeycomb loading screen, the pollen KG shoots and the CAD viewer.'},
    {name: 'React Bits', url: 'https://reactbits.dev', does: 'The glass, the cursor, the light behind the page and several chat effects.'},
    {name: 'Anime.js', url: 'https://animejs.com', does: 'Plays the home page as you scroll, and draws routes in the planner.'},
    {name: 'Motion', url: 'https://motion.dev', does: 'Small movements in the chat.'},
    {name: 'Hugeicons', url: 'https://hugeicons.com', does: 'Icons in the chat.'},
    {name: 'Pedro Pathing Visualizer', url: 'https://github.com/Pedro-Pathing/Visualizer', does: 'The path planner’s motion model started here.'},
  ]},
];
