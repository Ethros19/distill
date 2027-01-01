'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { EditorContent, type Editor } from '@tiptap/react'
import { fullName } from '@/lib/newsletter-page'
import { RichTextTools, useRichText } from '../components/rich-text-editor'
import { ScreenSwitch } from '../components/screen-frame'
import { Editable } from './paper/editable'

/** What can be formatted, with what shows there while it is empty */
const PARTS = {
  intro: ['Introduction', 'Two or three sentences on what this is about.'],
  story: ['The story', 'Write the story here. Start each section with a heading.'],
  take: ['Personal take', 'What you make of it, and something you have seen yourself. Leave it empty to go without.'],
  nearby: ['Closer to home', 'A second story, from your readers\u2019 own industry. Leave it empty to go without.'],
  moment: ['One human moment', 'Something you saw, read or did lately that has nothing to do with the news. Start with a heading, or leave it empty.'],
  links: ['Also worth a click', 'A few links on other subjects. Leave it empty to go without.'],
  signoff: ['Sign-off', 'How you say goodbye, and who it is from.'],
} as const
type Part = keyof typeof PARTS

export interface ArticleWords extends Record<Part, string> {
  headline: string
  takeHeading: string
  /** Only for an article that readers already have */
  correction?: string
}

/** Words with their formatting, in the styles of the page around them */
function PageText({ part, value, onChange, disabled, onFocus }: { part: Part; value: string; onChange: (value: string) => void; disabled: boolean; onFocus: (editor: Editor | null) => void }) {
  const [label, hint] = PARTS[part]
  const editor = useRichText({ value, onChange, disabled, compact: true, attributes: { 'aria-label': label }, onFocus })
  return (
    <div className={value ? undefined : 'blank'}>
      {!value && <p aria-hidden="true" className="hint">{hint}</p>}
      <EditorContent editor={editor} />
    </div>
  )
}

/**
 * An article on its own web page, to type on. html is that page with empty
 * places (see renderForEditing), so its looks come from one source. It is in a
 * frame, where it has the width of a phone or a computer, and the styles of
 * Distill don't reach it.
 */
export function ArticleCanvas({ html, words, set, signed, takeTitle, picture, disabled, children }: {
  html: string
  words: ArticleWords
  set: (patch: Partial<ArticleWords>) => void
  /** Who the take is from. Null for the page's own author, who is named above it already. */
  signed: { name: string; photo: string | null } | null
  /** Over the take when it has no heading */
  takeTitle: string
  /** What goes in the place of the picture under the opening. In the styles of the page, not of Distill. */
  picture: ReactNode
  disabled: boolean
  /** Goes under the page, such as the button to save */
  children: ReactNode
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [slots, setSlots] = useState<Map<string, Element>>(new Map())
  const [phone, setPhone] = useState(false)
  /** The box that was typed in last, which the buttons are for */
  const [active, setActive] = useState<{ part: Part; editor: Editor } | null>(null)

  function ready() {
    const page = frame.current?.contentDocument
    const found = [...(page?.querySelectorAll('[data-slot]') ?? [])]
    if (!page || found.length === 0) return
    setSlots((now) => (now.get(found[0].getAttribute('data-slot')!) === found[0] ? now : new Map(found.map((slot) => [slot.getAttribute('data-slot')!, slot]))))
    // A link is something to edit here. Following it would take the page away.
    page.onclick = (e) => {
      if ((e.target as Element).closest?.('a')) e.preventDefault()
    }
  }
  // It can have loaded before this runs
  useEffect(ready, [html])

  const into = (slot: string, content: ReactNode) => {
    const place = slots.get(slot)
    return place && createPortal(content, place, slot)
  }
  const plain = (part: 'headline' | 'takeHeading' | 'correction', label: string, paragraphs = false) => (
    <div onFocus={() => setActive(null)}>
      <Editable label={label} value={words[part] ?? ''} onChange={(value) => set({ [part]: value })} paragraphs={paragraphs} disabled={disabled} />
    </div>
  )
  const text = (part: Part) => <PageText part={part} value={words[part]} onChange={(value) => set({ [part]: value })} disabled={disabled} onFocus={(editor) => setActive(editor && { part, editor })} />
  const name = signed && fullName(signed.name)

  return (
    <section aria-label="The article" className="overflow-clip rounded-xl border border-edge bg-panel">
      <div className="flex items-start justify-between gap-4 pr-3">
        <div className="min-w-0 flex-1 [&>*]:border-b-0">
          <RichTextTools key={active?.part} editor={active?.editor ?? null} disabled={disabled} compact firstName={active?.part === 'take'} />
        </div>
        <div className="py-1.5"><ScreenSwitch phone={phone} setPhone={setPhone} /></div>
      </div>
      <iframe ref={frame} title="The article on your web page. Click any words to change them." srcDoc={html} onLoad={ready} className={`mx-auto block h-[70vh] w-full border-t border-edge bg-white lg:h-[calc(100vh-19rem)] lg:min-h-96 ${phone ? 'max-w-[390px] sm:border-x' : ''}`} />
      {into('headline', plain('headline', 'Headline'))}
      {into('intro', text('intro'))}
      {words.correction !== undefined && into('correction', <div className="fix">{plain('correction', 'Correction note, if readers should know. Leave it empty for a small fix.', true)}</div>)}
      {into('picture', picture)}
      {into('story', text('story'))}
      {into(
        'take',
        <>
          <div className={signed ? 'who' : undefined}>
            {/* eslint-disable-next-line @next/next/no-img-element -- already small */}
            {signed?.photo && <img src={`/headshot/${signed.photo}`} alt="" width={64} height={64} />}
            <div>
              <h3>{plain('takeHeading', takeTitle)}</h3>
              {name && <p>{name}</p>}
            </div>
          </div>
          {text('take')}
        </>,
      )}
      {into('nearby', text('nearby'))}
      {into('moment', text('moment'))}
      {into('links', text('links'))}
      {into('signoff', text('signoff'))}
      <div className="space-y-3 border-t border-edge p-4">{children}</div>
    </section>
  )
}
