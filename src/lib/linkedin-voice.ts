/** Safe to import from client components */
export const VOICES = ['me', 'company'] as const
export type Voice = (typeof VOICES)[number]

export const HEX = /^#[0-9a-f]{6}$/i
export const FIGURE_MAX = 24
export const LINE_MAX = 160

/** LinkedIn's limit for a post */
export const POST_MAX = 3000
