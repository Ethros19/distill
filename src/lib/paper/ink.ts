/** What the daily paper and a newsletter in its style are printed in */
export const INK = '#1b1a17'
export const PAPER = '#fbf8ef'
/** Smaller print */
export const SOFT = '#55514a'
/** The table it lies on */
export const DESK = '#e9e4d6'
/** What a newsletter can be printed on. The daily paper is always on cream. */
export const PAPERS = {
  warm: { paper: PAPER, desk: DESK },
  cool: { paper: '#f5f7fa', desk: '#dfe4eb' },
  white: { paper: '#ffffff', desk: '#ffffff' },
}
export type PaperColour = keyof typeof PAPERS
export const SERIF = "Georgia,'Times New Roman',serif"
