'use client'

import { useState, type CSSProperties } from 'react'
import { INK, PAPER, SERIF, SOFT } from '@/lib/paper/ink'
import { toParagraphs } from '@/lib/paper/issue'
import { uploadPicture } from '../../components/upload-picture'
import { SECONDARY } from '../act'
import type { Edit } from './edit-article'
import { Editable } from './editable'
import type { Article, ReportArticle, Shape } from './proof'

/**
 * One article as it is printed, with words that can be typed over. Its looks
 * are those of lib/paper/render.ts, which makes the email: change both.
 */

/** Narrower than this looks blurred in the paper */
const MIN_WIDTH = 600

const text: CSSProperties = { font: `16px/1.5 ${SERIF}`, color: INK }
const small: CSSProperties = { font: `italic 14px/1.4 ${SERIF}`, color: SOFT }
const heading = (size: number): CSSProperties => ({ font: `bold ${size}px/1.18 ${SERIF}`, color: INK, marginBottom: 8 })
const BODY = '[&>p]:mb-[11px]'
/** The same large first letter as in the email */
const INITIAL = '[&>p:first-child]:first-letter:float-left [&>p:first-child]:first-letter:pr-[7px] [&>p:first-child]:first-letter:pt-[5px] [&>p:first-child]:first-letter:text-[58px]/[46px] [&>p:first-child]:first-letter:font-bold'
const BUTTON = `${SECONDARY} inline-block bg-panel px-3 py-1.5 shadow-sm`

interface Props<T extends Article> {
  value: T
  photo?: string
  set: (part: Edit) => void
  shape: Shape
  /** The page is as narrow as on a phone, where nothing is side by side */
  phone: boolean
  /** The company's short name */
  company: string
  busy: boolean
}

function Picture({ value, photo, set, shape, busy }: Pick<Props<ReportArticle>, 'value' | 'photo' | 'set' | 'shape' | 'busy'>) {
  const [adding, setAdding] = useState(false)
  const [problem, setProblem] = useState('')
  const kept = value.picture && !value.plain ? value.picture : null
  const shown = photo ? `/product-picture/${photo}/print` : kept
  const off = busy || adding
  const add = async (file: File) => {
    setProblem('')
    setAdding(true)
    try {
      set({ photo: await uploadPicture(file, { minWidth: MIN_WIDTH, noTaller: true }), plain: false })
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Something went wrong. Try again.')
    } finally {
      setAdding(false)
    }
  }
  return (
    <div className="relative">
      {/* eslint-disable-next-line @next/next/no-img-element -- already printed at its size */}
      {shown && <img src={shown} alt="" className={`block w-full ${photo ? `object-cover ${shape === 'lead' ? 'aspect-[1288/560]' : 'aspect-[620/340]'}` : 'h-auto'}`} style={{ marginBottom: value.credit && !photo ? 5 : 13 }} />}
      <div className={`flex flex-wrap gap-2 ${shown ? 'absolute left-2 top-2' : 'mb-3'}`}>
        <label className={`${BUTTON} focus-within:outline-2 focus-within:outline-accent ${off ? 'opacity-50' : 'cursor-pointer'}`}>
          {adding ? 'Adding\u2026' : shown ? 'Use another picture' : 'Add a picture'}
          <input
            type="file"
            accept="image/*"
            disabled={off}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void add(file)
            }}
          />
        </label>
        {shown && <button type="button" disabled={off} onClick={() => set({ photo: undefined, plain: Boolean(value.picture) })} className={BUTTON}>Take it off</button>}
        {!shown && value.picture && <button type="button" disabled={off} onClick={() => set({ plain: false })} className={BUTTON}>Show its picture</button>}
      </div>
      {shown && !photo && value.credit && <p style={{ ...small, fontSize: 13, marginBottom: 13 }}>{value.credit}</p>}
      {problem && <p role="alert" className="mb-3 rounded-lg bg-panel px-3 py-2 text-sm text-sig-high">{problem}</p>}
    </div>
  )
}

function Report({ value, photo, set, shape, phone, company, busy }: Props<ReportArticle>) {
  const headline = (style: CSSProperties) => <Editable label="Headline" value={value.headline} onChange={(headline) => set({ headline })} disabled={busy} style={style} />
  const story = (className = '') => <Editable label="Write the story here" paragraphs value={value.text} onChange={(text) => set({ text })} disabled={busy} className={`${BODY} ${className}`} style={text} />
  const source = value.url && <p style={small}>{value.publication}</p>
  const picture = <Picture value={value} photo={photo} set={set} shape={shape} busy={busy} />
  const side = phone ? 18 : 28

  if (shape === 'lead') {
    const written = toParagraphs(value.text).length
    const inTwo = !phone && (written > 1 || (written > 0 && value.forUs !== ''))
    return (
      <>
        <div style={{ padding: `24px ${side}px 16px`, textAlign: 'center' }}>
          {headline({ font: `bold ${phone ? 29 : 40}px/1.1 ${SERIF}`, letterSpacing: -0.5, color: INK, maxWidth: 560, margin: '0 auto 12px' })}
          <Editable label="Line under the headline" value={value.standfirst} onChange={(standfirst) => set({ standfirst })} disabled={busy} style={{ font: `italic 18px/1.4 ${SERIF}`, color: SOFT, maxWidth: 520, margin: '0 auto' }} />
        </div>
        <div style={{ padding: `0 ${side}px` }}>{picture}</div>
        <div style={{ padding: `20px ${side}px` }}>
          <div style={inTwo ? { columns: 2, columnGap: 36, columnRule: `1px solid ${INK}` } : undefined}>
            {story(/^\p{L}/u.test(value.text) ? INITIAL : '')}
            {!value.own && (
              <div style={{ ...text, marginBottom: 11 }}>
                <b>For {company}:</b>{' '}
                <Editable label={`What it means for ${company}`} value={value.forUs} onChange={(forUs) => set({ forUs })} disabled={busy} className={value.forUs ? 'inline' : ''} />
              </div>
            )}
            {source}
          </div>
        </div>
      </>
    )
  }
  const words = <>{headline(heading(22))}{story()}{source}</>
  const shown = photo || (value.picture && !value.plain)
  return shape === 'beside' && shown && !phone ? <div className="grid grid-cols-2 gap-9"><div>{picture}</div><div>{words}</div></div> : <>{picture}{words}</>
}

export function EditInPage({ value, shape, ...rest }: Omit<Props<Article>, 'shape'> & { shape: Shape | null }) {
  const { set, busy, phone } = rest
  const leads = shape === 'lead' || (shape === null && value.kind === 'report' && value.place === 'lead')
  // One that isn't on the page yet gets the whole width of it, so it needs the margins too
  const box = { background: PAPER, colorScheme: 'light', caretColor: INK, padding: shape === null && !leads ? `20px ${phone ? 18 : 28}px` : 0 } as const
  if (value.kind === 'report') return <div style={box}><Report value={value} shape={leads ? 'lead' : (shape ?? 'stacked')} {...rest} /></div>
  return (
    <div style={box}>
      {value.kind === 'note' ? (
        <>
          <Editable label="Headline" value={value.headline} onChange={(headline) => set({ headline })} disabled={busy} style={heading(19)} />
          <Editable label="What was said" value={value.text} onChange={(text) => set({ text })} disabled={busy} style={{ ...text, marginBottom: 6 }} />
        </>
      ) : (
        <Editable label="In short" value={value.headline} onChange={(headline) => set({ headline })} disabled={busy} style={text} />
      )}
      <p style={small}>{value.publication}</p>
    </div>
  )
}
