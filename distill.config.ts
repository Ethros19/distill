// ---------------------------------------------------------------------------
// Distill Configuration — the stream shape and the starter streams
// ---------------------------------------------------------------------------
// Each stream is a domain of intelligence that Distill tracks, synthesizes and
// displays. Set yours in the app (Setup or Settings): saved streams replace
// these everywhere, including how the AI classifies inputs.
// ---------------------------------------------------------------------------

export interface StreamConfig {
  /** Unique slug used in URLs and database (e.g., 'competitors') */
  id: string
  /** Human-readable label shown in the UI (e.g., 'Competitors') */
  label: string
  /** Short description used in LLM prompts to guide classification */
  description: string
  /** Hex color for UI elements — charts, dots, borders, badges */
  hex: string
  /** Pin this stream first on the Intelligence Radar page */
  pinFirst?: boolean
  /** A stream with a lot of news: the weekly summary reads up to 80 of its stories instead of 50 */
  highVolume?: boolean
  /** Feed source categories that map to this stream (used by RSS feed ingestion) */
  categories?: string[]
}

// ---------------------------------------------------------------------------
// Starter streams, used until a workspace saves its own. Deliberately not
// about any one industry: Setup proposes streams from a company's description.
// ---------------------------------------------------------------------------

export const streams: StreamConfig[] = [
  {
    // Direct feedback. Synthesis treats every other stream as outside context.
    id: 'product',
    label: 'Customer Feedback',
    description: 'Direct customer feedback, feature requests, complaints and praise about our own product',
    hex: '#3D8A4A',
  },
  {
    id: 'industry',
    label: 'Industry & Market',
    description: 'Trends, demand, regulation and news in our industry',
    hex: '#f59e0b',
    pinFirst: true,
    categories: ['Industry News', 'Market Trends', 'Regulation'],
  },
  {
    id: 'competitors',
    label: 'Competitors',
    description: 'Competitor launches, pricing, positioning and customer wins',
    hex: '#f97316',
    categories: ['Competitor Intel'],
  },
  {
    id: 'technology',
    label: 'Technology',
    description: 'Technology changes that affect what we can build or what customers expect',
    hex: '#a855f7',
    highVolume: true,
    categories: ['Technology', 'AI News'],
  },
  {
    id: 'business',
    label: 'Business & Funding',
    description: 'Funding rounds, acquisitions and business model shifts',
    hex: '#3b82f6',
    categories: ['Business', 'Funding'],
  },
]
