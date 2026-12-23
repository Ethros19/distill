'use client'

import { useEffect, useRef } from 'react'
import { TableKit } from '@tiptap/extension-table'
import { Markdown } from '@tiptap/markdown'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'

const CONTENT_CLASS =
  'prose prose-sm max-w-none min-h-72 px-4 py-3 leading-relaxed text-ink outline-none prose-headings:text-ink prose-headings:mb-2 prose-headings:mt-5 prose-strong:text-ink prose-a:text-accent prose-p:my-2 prose-li:my-0.5 prose-ul:my-2 prose-ol:my-2 prose-blockquote:text-dim [&_blockquote_p]:before:content-none [&_blockquote_p]:after:content-none [&>:first-child]:mt-0 [&_li>p]:my-0 [&_td]:border [&_td]:border-edge [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_th]:border [&_th]:border-edge [&_th]:bg-panel-alt [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_td>p]:my-0 [&_th>p]:my-0'

const BUTTONS: { label: string; short: string; active: (e: Editor) => boolean; run: (e: Editor) => void }[] = [
  { label: 'Heading', short: 'Heading', active: (e) => e.isActive('heading'), run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { label: 'Bold', short: 'B', active: (e) => e.isActive('bold'), run: (e) => e.chain().focus().toggleBold().run() },
  { label: 'Italic', short: 'I', active: (e) => e.isActive('italic'), run: (e) => e.chain().focus().toggleItalic().run() },
  { label: 'Bulleted list', short: '\u2022 List', active: (e) => e.isActive('bulletList'), run: (e) => e.chain().focus().toggleBulletList().run() },
  { label: 'Numbered list', short: '1. List', active: (e) => e.isActive('orderedList'), run: (e) => e.chain().focus().toggleOrderedList().run() },
]

/** Text copied without its formatting, such as a Markdown file */
const LOOKS_LIKE_MARKDOWN = /^(#{1,6} |[-*] |\d+\. |\|.*\|)|\*\*\S/m

/** Formatted text in and out as Markdown. Pasting keeps headings, lists, tables and bold, and drops colours and fonts. */
export function RichTextEditor({ value, onChange, disabled, placeholder, labelledBy, describedBy }: {
  value: string
  onChange: (markdown: string) => void
  disabled: boolean
  placeholder: string
  labelledBy: string
  describedBy: string
}) {
  /** What the editor holds, to tell someone's typing from a new value */
  const shown = useRef(value)
  const current = useRef<Editor | null>(null)
  const editor = useEditor({
    // Line breaks count, as they did when this was a plain text box
    extensions: [StarterKit.configure({ link: { openOnClick: false } }), TableKit, Markdown.configure({ markedOptions: { gfm: true, breaks: true } })],
    content: value,
    contentType: 'markdown',
    immediatelyRender: false,
    editorProps: {
      attributes: { class: CONTENT_CLASS, role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': labelledBy, 'aria-describedby': describedBy },
      handlePaste: (_view, event) => {
        const text = event.clipboardData?.getData('text/plain') ?? ''
        if (event.clipboardData?.getData('text/html') || !LOOKS_LIKE_MARKDOWN.test(text)) return false
        return current.current?.commands.insertContent(text, { contentType: 'markdown' }) ?? false
      },
    },
    onCreate: ({ editor }) => {
      current.current = editor
    },
    onUpdate: ({ editor }) => {
      shown.current = editor.isEmpty ? '' : editor.getMarkdown()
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

  const active = useEditorState({ editor, selector: ({ editor }) => BUTTONS.map((b) => (editor ? b.active(editor) : false)) })

  return (
    <div className={`rounded-lg border border-edge bg-canvas focus-within:border-accent focus-within:ring-1 focus-within:ring-accent ${disabled ? 'opacity-60' : ''}`}>
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap gap-1 border-b border-edge px-2 py-1.5">
        {BUTTONS.map((b, i) => (
          <button
            key={b.label}
            type="button"
            aria-label={b.label}
            aria-pressed={active?.[i] ?? false}
            disabled={disabled || !editor}
            // Keeps the selection in the text
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor && b.run(editor)}
            className={`rounded px-2 py-1 text-xs hover:bg-panel-alt hover:text-ink ${active?.[i] ? 'bg-panel-alt text-accent' : 'text-dim'} ${b.short === 'B' ? 'font-bold' : b.short === 'I' ? 'italic' : 'font-medium'}`}
          >
            {b.short}
          </button>
        ))}
      </div>
      <div className="relative max-h-[36rem] min-h-72 overflow-auto">
        {!value && <p aria-hidden="true" className="pointer-events-none absolute left-4 top-3 whitespace-pre-line text-sm leading-relaxed text-muted">{placeholder}</p>}
        <EditorContent editor={editor} />
      </div>
    </div>
  )
}
