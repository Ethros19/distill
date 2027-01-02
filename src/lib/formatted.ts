import { Marked, type Token, type Tokens } from 'marked'
import { esc } from './digest'
import { FIRST_NAME_TYPED, PICTURE_PATH } from './newsletter-page'
import { isSafeLink } from './to-link'

/**
 * Markdown that someone wrote in Distill, as HTML for an email or a public
 * page. Built from the parsed text and not by cleaning HTML: only what is
 * listed here can come out, and everything else shows as it was typed.
 */

// Line breaks count, as in the editor
const marked = new Marked({ gfm: true, breaks: true })

type Tag = 'p' | 'a' | 'ul' | 'ol' | 'li' | 'blockquote' | 'pre' | 'code' | 'hr'
export interface Look {
  /** What headings become, to suit the page around them */
  heading: 'h3' | 'h4'
  /** What to show for the reader's first name */
  firstName: string
  /** Goes before the address of a picture, without a slash at the end. Null where a picture can't be shown: its description stays. */
  base: string | null
  /** Goes after it, for a picture that is served in more than one way */
  pictureEnd?: string
  /** Mail apps need each style on the element itself */
  styles?: Partial<Record<Tag | 'heading' | 'img', string>>
  /** For Outlook, which ignores the style */
  pictureWidth?: number
}

/** The editor saves these as entities */
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': '\u00a0' }
const decoded = (raw: string) => raw.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity])

export function formatted(markdown: string, { heading, firstName, base, pictureEnd = '', styles = {}, pictureWidth }: Look): string {
  const text = (raw: string) => esc(decoded(raw).replace(FIRST_NAME_TYPED, () => firstName))
  const open = (tag: string, style: string | undefined, more = '') => `<${tag}${more}${style ? ` style="${style}"` : ''}>`
  const wrap = (tag: Tag, html: string, more = '') => `${open(tag, styles[tag], more)}${html}</${tag}>`
  const all = (tokens: Token[] = []): string => tokens.map(one).join('')

  function one(token: Token): string {
    switch (token.type) {
      case 'space':
      case 'def':
        return ''
      case 'paragraph': {
        const html = all(token.tokens)
        // A picture on its own needs no paragraph around it
        if (token.tokens?.length === 1 && html.startsWith('<img ')) return html
        return html.replace(/\u00a0|<br>/g, '').trim() ? wrap('p', html) : ''
      }
      case 'heading':
        return `${open(heading, styles.heading)}${all(token.tokens)}</${heading}>`
      case 'list': {
        const { ordered, start, items } = token as Tokens.List
        return wrap(ordered ? 'ol' : 'ul', items.map((item) => wrap('li', all(item.tokens))).join(''), ordered && Number(start) > 1 ? ` start="${Number(start)}"` : '')
      }
      case 'blockquote':
        return wrap('blockquote', all(token.tokens))
      case 'code':
        return wrap('pre', esc(token.text))
      case 'hr':
        return open('hr', styles.hr)
      case 'strong':
      case 'em':
      case 'del':
        return `<${token.type}>${all(token.tokens)}</${token.type}>`
      case 'codespan':
        return wrap('code', esc(token.text))
      case 'br':
        return '<br>'
      case 'link':
        return isSafeLink(token.href) ? wrap('a', all(token.tokens), ` href="${esc(token.href)}"`) : all(token.tokens)
      case 'text':
        return token.tokens ? all(token.tokens) : text(token.text)
      case 'escape':
        return esc(token.text)
      case 'image':
        // One from another site shows as its description
        return base !== null && PICTURE_PATH.test(token.href) ? open('img', styles.img, ` src="${esc(base + token.href + pictureEnd)}" alt="${esc(decoded(token.text))}"${pictureWidth ? ` width="${pictureWidth}"` : ''}`) : text(token.text)
      default:
        // HTML that was typed, a table and so on
        return esc(token.raw)
    }
  }
  return all(marked.lexer(markdown))
}

/** The first picture and the first words of a part, each still Markdown, for where the rest is a click away. Null without a picture to show. */
export function pictured(markdown: string): { picture: string; words: string } | null {
  const paragraphs = marked.lexer(markdown).filter((token): token is Tokens.Paragraph => token.type === 'paragraph')
  const isPicture = ({ tokens }: Tokens.Paragraph) => tokens.length === 1 && tokens[0].type === 'image' && PICTURE_PATH.test(tokens[0].href)
  const picture = paragraphs.find(isPicture)
  return picture ? { picture: picture.raw, words: paragraphs.find((token) => !isPicture(token))?.raw ?? '' } : null
}
