import { ImageResponse } from 'next/og'
import { textOn } from './digest'

/** Portrait, which takes up the most room in the LinkedIn feed */
const WIDTH = 1080
const HEIGHT = 1350

export interface Card {
  /** Large number or word. Blank gives the whole space to the line. */
  figure: string
  line: string
  credit: string
  color: string
  companyName?: string
  /** Data URL */
  logo?: string
}

const figureSize = (text: string) => Math.min(300, Math.floor(1500 / Math.max(text.length, 1)))
const lineSize = (text: string, alone: boolean) => (text.length > 110 ? 58 : alone ? 92 : text.length > 60 ? 66 : 76)

/** A PNG with one point on it, in the company's colour */
export async function drawCard({ figure, line, credit, color, companyName, logo }: Card): Promise<ArrayBuffer> {
  const ink = textOn(color)
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: '#ffffff' }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 90, background: color, color: ink }}>
          <div style={{ display: 'flex', width: 120, height: 10, background: ink }} />
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {figure && <div style={{ display: 'flex', fontSize: figureSize(figure), lineHeight: 1.05, letterSpacing: '-0.04em', marginBottom: 40 }}>{figure}</div>}
            <div style={{ display: 'flex', fontSize: lineSize(line, !figure), lineHeight: 1.2, letterSpacing: '-0.02em' }}>{line}</div>
          </div>
          <div style={{ display: 'flex', fontSize: 34, opacity: 0.85 }}>{credit ? `Source: ${credit}` : ''}</div>
        </div>
        {(logo || companyName) && (
          <div style={{ height: 170, display: 'flex', alignItems: 'center', padding: '0 90px', borderTop: '2px solid #e8e8e8', color: '#141414', fontSize: 44 }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- drawn into the picture, not shown on a page */}
            {logo && <img src={logo} alt="" height={80} style={{ height: 80, maxWidth: 360, objectFit: 'contain', marginRight: 28 }} />}
            {companyName}
          </div>
        )}
      </div>
    ),
    { width: WIDTH, height: HEIGHT },
  ).arrayBuffer()
}
