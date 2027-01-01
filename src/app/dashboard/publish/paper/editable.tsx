'use client'

import { useLayoutEffect, useRef, type ClipboardEvent, type CSSProperties, type KeyboardEvent } from 'react'
import { toParagraphs, toText } from '@/lib/paper/issue'

const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

interface Props {
  value: string
  onChange: (value: string) => void
  /** What it is, for a screen reader, and shown while it is empty */
  label: string
  /** Takes more than one paragraph, with an empty line between them in `value` */
  paragraphs?: boolean
  disabled: boolean
  className?: string
  style?: CSSProperties
}

/**
 * Words that are changed where they are printed. Only ever plain text: what is
 * pasted loses its looks, and nothing in it can be made bold. React leaves the
 * words alone, or the cursor would jump with every letter.
 */
export function Editable({ value, onChange, label, paragraphs = false, disabled, className = '', style }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const clean = (text: string) => (paragraphs ? toText(toParagraphs(text)) : oneLine(text))

  useLayoutEffect(() => {
    const element = ref.current
    // Also when it is changed from outside, such as by Undo
    if (!element || (element.hasChildNodes() && clean(element.innerText) === value)) return
    if (!paragraphs) {
      element.textContent = value
      return
    }
    const parts = toParagraphs(value).map((text) => {
      const part = document.createElement('p')
      part.textContent = text
      return part
    })
    if (parts.length === 0) {
      const empty = document.createElement('p')
      empty.append(document.createElement('br'))
      parts.push(empty)
    }
    element.replaceChildren(...parts)
  })

  function press(e: KeyboardEvent) {
    if (e.key === 'Enter' && !paragraphs && !e.nativeEvent.isComposing) e.preventDefault()
    if ((e.metaKey || e.ctrlKey) && ['b', 'i', 'u'].includes(e.key.toLowerCase())) e.preventDefault()
  }

  /** execCommand keeps the browser's own undo working */
  function paste(e: ClipboardEvent) {
    e.preventDefault()
    const text = e.clipboardData.getData('text/plain')
    const parts = paragraphs ? toParagraphs(text) : [oneLine(text)]
    if (parts.length > 1) document.execCommand('insertHTML', false, parts.map((part) => `<p>${escaped(part)}</p>`).join(''))
    else if (parts[0]) document.execCommand('insertText', false, parts[0])
  }

  return (
    <div
      ref={ref}
      role="textbox"
      aria-label={label}
      aria-multiline={paragraphs}
      data-label={label}
      contentEditable={!disabled}
      suppressContentEditableWarning
      spellCheck
      onFocus={() => document.execCommand('defaultParagraphSeparator', false, 'p')}
      onInput={(e) => onChange(clean(e.currentTarget.innerText))}
      onKeyDown={press}
      onPaste={paste}
      onDrop={(e) => e.preventDefault()}
      className={`cursor-text rounded-sm outline-none hover:bg-black/[0.03] focus:bg-black/[0.03] ${value === '' ? 'relative before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:opacity-50 before:content-[attr(data-label)]' : ''} ${className}`}
      style={style}
    />
  )
}
