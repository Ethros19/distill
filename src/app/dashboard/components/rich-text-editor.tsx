'use client'

import { useEffect, useRef, useState } from 'react'
import { Image } from '@tiptap/extension-image'
import { TableKit } from '@tiptap/extension-table'
import { Markdown } from '@tiptap/markdown'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { FIRST_NAME_WORDS, PICTURE_PATH } from '@/lib/newsletter-page'
import { toLink } from '@/lib/to-link'
import { uploadPicture } from './upload-picture'

const CONTENT_CLASS =
  'prose prose-sm max-w-none px-4 py-3 leading-relaxed text-ink outline-none prose-headings:text-ink prose-headings:mb-2 prose-headings:mt-5 prose-strong:text-ink prose-a:text-accent prose-p:my-2 prose-li:my-0.5 prose-ul:my-2 prose-ol:my-2 prose-blockquote:text-dim [&_blockquote_p]:before:content-none [&_blockquote_p]:after:content-none [&>:first-child]:mt-0 [&_li>p]:my-0 [&_td]:border [&_td]:border-edge [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_th]:border [&_th]:border-edge [&_th]:bg-panel-alt [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_td>p]:my-0 [&_th>p]:my-0'

interface Button {
  label: string
  short: string
  look?: string
  /** Left out for something that is put in, not turned on and off */
  active?: (e: Editor) => boolean
  run: (e: Editor) => void
}

/** Quotes and code as readers will see them */
const COMPACT_CLASS =
  'min-h-32 prose-blockquote:font-normal prose-blockquote:not-italic prose-code:rounded prose-code:bg-panel-alt prose-code:px-1 prose-code:font-normal prose-code:text-ink prose-code:before:content-none prose-code:after:content-none prose-pre:whitespace-pre-wrap prose-pre:bg-panel-alt prose-pre:text-ink prose-img:my-3 prose-img:rounded-lg [&_img]:cursor-pointer [&_img.ProseMirror-selectednode]:outline-2 [&_img.ProseMirror-selectednode]:outline-accent prose-hr:my-4 prose-hr:border-edge [&_pre_code]:p-0'

const BUTTONS: Button[] = [
  { label: 'Heading', short: 'Heading', active: (e) => e.isActive('heading'), run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { label: 'Bold', short: 'B', look: 'font-bold', active: (e) => e.isActive('bold'), run: (e) => e.chain().focus().toggleBold().run() },
  { label: 'Italic', short: 'I', look: 'italic', active: (e) => e.isActive('italic'), run: (e) => e.chain().focus().toggleItalic().run() },
  { label: 'Bulleted list', short: '\u2022 List', active: (e) => e.isActive('bulletList'), run: (e) => e.chain().focus().toggleBulletList().run() },
  { label: 'Numbered list', short: '1. List', active: (e) => e.isActive('orderedList'), run: (e) => e.chain().focus().toggleOrderedList().run() },
]

/** For something short that gets published */
const MORE: Button[] = [
  { label: 'Strikethrough', short: 'S', look: 'line-through', active: (e) => e.isActive('strike'), run: (e) => e.chain().focus().toggleStrike().run() },
  { label: 'Quote', short: 'Quote', active: (e) => e.isActive('blockquote'), run: (e) => e.chain().focus().toggleBlockquote().run() },
  { label: 'Code', short: 'Code', look: 'font-mono', active: (e) => e.isActive('code'), run: (e) => e.chain().focus().toggleCode().run() },
  { label: 'Code block', short: 'Code block', active: (e) => e.isActive('codeBlock'), run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { label: 'Horizontal line', short: '\u2014 Line', run: (e) => e.chain().focus().setHorizontalRule().run() },
]
const ALL = [...BUTTONS, ...MORE]

/** words: text without pictures or tables, for a page that can't show them */
type Kind = boolean | 'words'

/** Narrower than this looks blurred across the email */
const MIN_WIDTH = 400

/** Only pictures uploaded here: readers never see one from another site, so pasting doesn't bring it in */
const Picture = Image.extend({
  parseHTML: () => [{ tag: 'img[src]', getAttrs: (el) => (PICTURE_PATH.test(el.getAttribute('src') ?? '') ? null : false) }],
  addInputRules: () => [],
})
/** The same in Markdown, where one from another site becomes a link to it */
const picturesToLinks = (markdown: string) => markdown.replace(/!(?=\[[^\]]*\]\((?!\/product-picture\/))/g, '')

/** Text copied without its formatting, such as a Markdown file */
const LOOKS_LIKE_MARKDOWN = /^(#{1,6} |[-*] |\d+\. |\|.*\|)|\*\*\S/m

/** Formatted text in and out as Markdown. Pasting keeps headings, lists, tables and bold, and drops colours and fonts. compact: with links, pictures, quotes and code in place of tables. attributes: of the box that is typed in. now: it is never on the server, so it can be there at once. */
export function useRichText({ value, onChange, disabled, compact = false, attributes, onFocus, now = false }: {
  value: string
  onChange: (markdown: string) => void
  disabled: boolean
  compact?: Kind
  now?: boolean
  attributes: Record<string, string>
  onFocus?: (editor: Editor) => void
}): Editor | null {
  /** What the editor holds, to tell someone's typing from a new value */
  const shown = useRef(value)
  const current = useRef<Editor | null>(null)
  const editor = useEditor({
    // Line breaks count, as they did when this was a plain text box
    extensions: [StarterKit.configure({ link: { openOnClick: false }, ...(compact ? { underline: false } : {}) }), ...(compact === 'words' ? [] : [compact ? Picture : TableKit]), Markdown.configure({ markedOptions: { gfm: true, breaks: true } })],
    content: value,
    contentType: 'markdown',
    immediatelyRender: now,
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', ...attributes },
      handlePaste: (_view, event) => {
        const text = event.clipboardData?.getData('text/plain') ?? ''
        // Without table support a table would vanish, so it stays as text
        if (compact && /^\|.*\|/m.test(text)) return false
        if (event.clipboardData?.getData('text/html') || !LOOKS_LIKE_MARKDOWN.test(text)) return false
        return current.current?.commands.insertContent(compact ? picturesToLinks(text) : text, { contentType: 'markdown' }) ?? false
      },
    },
    onCreate: ({ editor }) => {
      current.current = editor
    },
    onFocus: ({ editor }) => onFocus?.(editor),
    onUpdate: ({ editor }) => {
      shown.current = editor.isEmpty ? '' : editor.getMarkdown().trimEnd()
      onChange(shown.current)
    },
  })

  useEffect(() => {
    if (!editor || value === shown.current) return
    shown.current = value
    editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false })
  }, [editor, value])

  useEffect(() => {
    editor?.setEditable(!disabled, false)
  }, [editor, disabled])

  return editor
}

/** The buttons for the text in `editor`, which may be elsewhere on the page. They wait while it is null. */
export function RichTextTools({ editor, disabled, compact = false, firstName = false }: {
  editor: Editor | null
  disabled: boolean
  compact?: Kind
  /** Offers the reader's first name, for text that goes out by email */
  firstName?: boolean
}) {
  const buttons = compact === true ? ALL : BUTTONS
  const active = useEditorState({ editor, selector: ({ editor }) => ALL.map((b) => (editor ? (b.active?.(editor) ?? false) : false)) })
  const linked = useEditorState({ editor, selector: ({ editor }) => (editor?.isActive('link') ? String(editor.getAttributes('link').href ?? '') : null) })
  /** The address being typed. Null when nobody is adding a link. */
  const [address, setAddress] = useState<string | null>(null)
  const [badLink, setBadLink] = useState(false)

  /** The description of the picture that is selected. Null when none is. */
  const described = useEditorState({ editor, selector: ({ editor }) => (editor?.isActive('image') ? String(editor.getAttributes('image').alt ?? '') : null) })
  const [adding, setAdding] = useState(false)
  const [badPicture, setBadPicture] = useState('')

  async function addPicture(file: File) {
    setAdding(true)
    setBadPicture('')
    try {
      const id = await uploadPicture(file, { minWidth: MIN_WIDTH, noTaller: true })
      // The cursor goes on a line of its own under it, or typing would replace the picture
      if (editor && !editor.isDestroyed) editor.chain().focus().insertContent([{ type: 'image', attrs: { src: `/product-picture/${id}`, alt: '' } }, { type: 'paragraph' }]).run()
    } catch (e) {
      setBadPicture(e instanceof Error ? e.message : "The picture wasn't added. Try again.")
    } finally {
      setAdding(false)
    }
  }

  function closeLink() {
    setAddress(null)
    setBadLink(false)
  }

  function applyLink() {
    if (!editor || address === null) return
    const href = toLink(address)
    if (!href) return setBadLink(true)
    // Without any words chosen, the address itself is the link
    // The space after it keeps what is typed next out of the link
    if (editor.state.selection.empty && linked === null) editor.chain().focus().insertContent([{ type: 'text', text: address.trim(), marks: [{ type: 'link', attrs: { href } }] }, { type: 'text', text: ' ' }]).run()
    else editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
    closeLink()
  }

  const tool = (on: boolean) => `rounded px-2 py-1 text-xs hover:bg-panel-alt hover:text-ink disabled:pointer-events-none disabled:opacity-40 ${on ? 'bg-panel-alt text-accent' : 'text-dim'}`

  return (
    <>
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap gap-1 border-b border-edge px-2 py-1.5">
        {buttons.map((b, i) => (
          <button
            key={b.label}
            type="button"
            aria-label={b.label}
            aria-pressed={b.active && (active?.[i] ?? false)}
            disabled={disabled || !editor}
            // Keeps the selection in the text
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor && b.run(editor)}
            className={`${tool(active?.[i] ?? false)} ${b.look ?? 'font-medium'}`}
          >
            {b.short}
          </button>
        ))}
        {compact && (
          <button type="button" aria-pressed={linked !== null} aria-expanded={address !== null} disabled={disabled || !editor} onMouseDown={(e) => e.preventDefault()} onClick={() => (address === null ? setAddress(linked ?? '') : closeLink())} className={`${tool(linked !== null)} font-medium`}>
            Link
          </button>
        )}
        {compact === true && (
          <label className={`${tool(described !== null)} font-medium focus-within:outline-2 focus-within:outline-accent ${disabled || adding || !editor ? 'pointer-events-none opacity-40' : 'cursor-pointer'}`}>
            {adding ? 'Adding\u2026' : 'Picture'}
            <input
              type="file"
              accept="image/*"
              aria-label="Add a picture"
              disabled={disabled || adding || !editor}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) addPicture(file)
              }}
            />
          </label>
        )}
        {firstName && (
          <button type="button" aria-label="Insert the reader's first name" disabled={disabled || !editor} onMouseDown={(e) => e.preventDefault()} onClick={() => editor?.chain().focus().insertContent({ type: 'text', text: FIRST_NAME_WORDS }).run()} className={`${tool(false)} font-medium`}>
            First name
          </button>
        )}
      </div>
      {address !== null && (
        <div className="space-y-1 border-b border-edge px-3 py-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <input
              autoFocus
              aria-label="Link address"
              aria-invalid={badLink}
              placeholder="example.com/article"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value)
                setBadLink(false)
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== 'Escape') return
                // Enter would send a form that this is in
                e.preventDefault()
                if (e.key === 'Enter') return applyLink()
                closeLink()
                editor?.commands.focus()
              }}
              className="min-w-0 flex-1 basis-40 rounded-md border border-edge bg-canvas px-2 py-1 text-sm text-ink focus:border-accent focus:outline-none"
            />
            <button type="button" onClick={applyLink} className="font-medium text-accent hover:text-ink">{linked === null ? 'Add link' : 'Change link'}</button>
            {linked !== null && (
              <button
                type="button"
                onClick={() => {
                  editor?.chain().focus().extendMarkRange('link').unsetLink().run()
                  closeLink()
                }}
                className="text-dim hover:text-sig-high"
              >
                Remove link
              </button>
            )}
          </div>
          {badLink && <p role="alert" className="text-xs text-sig-high">Enter a web or email address.</p>}
        </div>
      )}
      {badPicture && <p role="alert" className="border-b border-edge px-3 py-2 text-xs text-sig-high">{badPicture}</p>}
      {described !== null && !disabled && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-edge px-3 py-2 text-sm">
          <input
            aria-label="Describe the picture"
            placeholder="Describe it, for people who can't see it"
            maxLength={200}
            value={described}
            // Brackets would end the description early in Markdown
            onChange={(e) => editor?.commands.updateAttributes('image', { alt: e.target.value.replace(/[[\]\\]/g, '') })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault()
            }}
            className="min-w-0 flex-1 basis-40 rounded-md border border-edge bg-canvas px-2 py-1 text-sm text-ink focus:border-accent focus:outline-none"
          />
          <button type="button" onClick={() => editor?.chain().focus().deleteSelection().run()} className="text-dim hover:text-sig-high">
            Remove picture
          </button>
        </div>
      )}
    </>
  )
}

/** Both together, as one box */
export function RichTextEditor({ value, onChange, disabled, placeholder = '', labelledBy, describedBy, compact = false, firstName }: {
  value: string
  onChange: (markdown: string) => void
  disabled: boolean
  placeholder?: string
  labelledBy: string
  describedBy?: string
  compact?: boolean
  firstName?: boolean
}) {
  const editor = useRichText({ value, onChange, disabled, compact, attributes: { class: `${CONTENT_CLASS} ${compact ? COMPACT_CLASS : 'min-h-72'}`, 'aria-labelledby': labelledBy, ...(describedBy ? { 'aria-describedby': describedBy } : {}) } })
  return (
    <div className={`rounded-lg border border-edge bg-canvas focus-within:border-accent focus-within:ring-1 focus-within:ring-accent ${disabled ? 'opacity-60' : ''}`}>
      <RichTextTools editor={editor} disabled={disabled} compact={compact} firstName={firstName} />
      <div className={`relative max-h-[36rem] overflow-auto ${compact ? 'min-h-32' : 'min-h-72'}`}>
        {!value && <p aria-hidden="true" className="pointer-events-none absolute left-4 top-3 whitespace-pre-line text-sm leading-relaxed text-muted">{placeholder}</p>}
        <EditorContent editor={editor} />
      </div>
    </div>
  )
}
