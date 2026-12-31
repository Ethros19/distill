import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ReactNode } from 'react'
import { ImageResponse } from 'next/og'
import { textOn } from './digest'
import { ICONS, type Icon } from './graphic-icons'
import type { Graphic } from './story-graphic'

/** Shown at about a third of this on a phone, which is where most people read it. Words below 44 are too small to read there. */
const WIDTH = 1088
const INK = '#141414'
const HEIGHTS: Record<Graphic['kind'], number> = { swap: 600, sum: 540, share: 480, figure: 500 }

const fonts = Promise.all(
  ([500, 700] as const).map(async (weight) => ({ name: 'Inter', weight, style: 'normal' as const, data: await readFile(join(process.cwd(), `src/lib/fonts/inter-${weight}.woff`)) })),
)

const svg = (inner: string, box: string, attributes = '') => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" ${attributes}>${inner}</svg>`)}`
const lines = (color: string, weight: number) => `fill="none" stroke="${color}" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round"`

function Picture({ src, width, height }: { src: string; width: number; height: number }) {
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn into the picture, not shown on a page
  return <img src={src} width={width} height={height} />
}

export const Drawn = ({ icon, size, color, weight = 1.4 }: { icon: Icon; size: number; color: string; weight?: number }) => (
  <Picture src={svg(ICONS[icon], '0 0 24 24', lines(color, weight))} width={size} height={size} />
)

/** The bar has an edge in the background's colour, so it reads as crossing the drawing out */
const CrossedOut = ({ icon, size, color, behind }: { icon: Icon; size: number; color: string; behind: string }) => (
  <Picture
    src={svg(`<g ${lines(color, 1.1)}>${ICONS[icon]}</g><path d="M1.5 21.5L22.5 2.5" stroke="${behind}" stroke-width="3.2"/><path d="M1.5 21.5L22.5 2.5" stroke="${color}" stroke-width="1.2"/>`, '0 0 24 24')}
    width={size}
    height={size}
  />
)

const RISING = [124, 160, 196, 232, 266, 300]

function layout(g: Graphic, brand: string): ReactNode {
  const pale = textOn(brand) === INK
  // The strongest block: the brand colour on black, or white on a dark brand colour
  const strong = pale ? { background: INK, color: brand } : { background: brand, color: '#ffffff' }
  const quiet = pale ? { background: brand, color: INK } : { background: '#ffffff', color: INK }
  const bright = { background: brand, color: textOn(brand) }

  switch (g.kind) {
    case 'swap':
      return (
        <div style={{ display: 'flex', width: '100%', height: '100%', ...quiet }}>
          <div style={{ width: 380, padding: '52px 24px 52px 52px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', height: 300, alignItems: 'center' }}><CrossedOut icon={g.not.icon} size={208} color={INK} behind={quiet.background} /></div>
            <div style={{ display: 'flex', fontSize: 44, lineHeight: 1.15 }}>{g.not.label}</div>
          </div>
          <div style={{ flex: 1, padding: 52, borderRadius: '40px 0 0 40px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', ...strong }}>
            <div style={{ display: 'flex', height: 300, alignItems: g.but.rising ? 'flex-end' : 'center' }}>
              {g.but.rising
                ? RISING.map((height) => (
                    <div key={height} style={{ display: 'flex', justifyContent: 'center', width: 86, height, marginRight: 16, paddingTop: 17, borderRadius: 43, background: strong.color }}>
                      <Drawn icon={g.but.icon} size={52} color={strong.background} weight={2} />
                    </div>
                  ))
                : <Drawn icon={g.but.icon} size={270} color={strong.color} weight={1.2} />}
            </div>
            <div style={{ display: 'flex', fontSize: g.but.label.length > 24 ? 56 : 68, fontWeight: 700, lineHeight: 1.08, letterSpacing: '-0.03em' }}>{g.but.label}</div>
          </div>
        </div>
      )
    case 'sum': {
      // The sign between two parts takes some of the width
      const cell = Math.min(320, (1040 - 36 * (g.parts.length - 1)) / g.parts.length)
      return (
        <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: '#ffffff', color: INK }}>
          <div style={{ flex: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 48 }}>
            {g.parts.map(({ op, icon, label }, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'flex-start' }}>
                {i > 0 && <div style={{ display: 'flex', width: 36, height: 128, alignItems: 'center', justifyContent: 'center', fontSize: 72, fontWeight: 700 }}>{op === '+' ? '+' : '\u2212'}</div>}
                <div style={{ width: cell, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <Drawn icon={icon} size={128} color={INK} />
                  <div style={{ display: 'flex', justifyContent: 'center', textAlign: 'center', marginTop: 20, fontSize: g.parts.length > 3 ? 38 : 44, lineHeight: 1.15 }}>{label}</div>
                </div>
              </div>
            ))}
          </div>
          <div style={{ height: 172, display: 'flex', alignItems: 'center', justifyContent: 'center', ...bright }}>
            <Drawn icon={g.result.icon} size={104} color={bright.color} weight={1.6} />
            <div style={{ display: 'flex', marginLeft: 28, fontSize: 60, fontWeight: 700, letterSpacing: '-0.03em' }}>{g.result.label}</div>
          </div>
        </div>
      )
    }
    case 'share':
      return (
        <div style={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center', padding: 52, ...strong }}>
          <Picture
            src={svg(Array.from({ length: 100 }, (_, i) => `<circle cx="${(i % 10) * 10 + 5}" cy="${Math.floor(i / 10) * 10 + 5}" r="3.7" fill="${strong.color}" opacity="${i < g.percent ? 1 : 0.24}"/>`).join(''), '0 0 100 100')}
            width={336}
            height={336}
          />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', marginLeft: 60 }}>
            <div style={{ display: 'flex', fontSize: 168, fontWeight: 700, lineHeight: 1, letterSpacing: '-0.05em' }}>{`${g.percent}%`}</div>
            <div style={{ display: 'flex', marginTop: 20, fontSize: 46, lineHeight: 1.2 }}>{g.label}</div>
          </div>
        </div>
      )
    case 'figure':
      return (
        <div style={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'space-between', padding: '44px 60px', ...bright }}>
          <div style={{ width: 660, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: Math.min(200, Math.floor(1000 / g.figure.length)), fontWeight: 700, lineHeight: 1, letterSpacing: '-0.05em' }}>{g.figure}</div>
            <div style={{ display: 'flex', marginTop: 22, fontSize: 46, lineHeight: 1.2 }}>{g.label}</div>
          </div>
          <Drawn icon={g.icon} size={270} color={bright.color} weight={1.1} />
        </div>
      )
  }
}

/** A PNG in the company's colour */
export async function drawGraphic(g: Graphic, brand: string): Promise<ArrayBuffer> {
  return new ImageResponse(
    <div style={{ display: 'flex', width: '100%', height: '100%', borderRadius: 32, overflow: 'hidden', fontFamily: 'Inter', fontWeight: 500 }}>{layout(g, brand)}</div>,
    { width: WIDTH, height: HEIGHTS[g.kind], fonts: await fonts },
  ).arrayBuffer()
}

/** Shown at 44 pixels, so this is sharp on any phone */
const ICON_WIDTH = 132

/** One icon on a block of colour, to go beside a name */
export async function drawIcon(icon: Icon, brand: string): Promise<ArrayBuffer> {
  return new ImageResponse(
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', borderRadius: 30, background: brand }}>
      <Drawn icon={icon} size={82} color={textOn(brand)} weight={1.8} />
    </div>,
    { width: ICON_WIDTH, height: ICON_WIDTH },
  ).arrayBuffer()
}
