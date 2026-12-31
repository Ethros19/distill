const INK = '#141414'

/** 0 for black to 1 for white */
export function brightness(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Text that can be read on a block of this colour */
export const textOn = (hex: string) => (brightness(hex) < 0.18 ? '#ffffff' : INK)
