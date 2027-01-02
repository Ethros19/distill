import { FIRST_NAME, esc, shortName, textOn, type Brand, type Kit } from './digest'
import { FONTS, headlineFont, type EmailDesign } from './email-design'
import { formatted } from './formatted'
import { INK, PAPERS, SOFT } from './paper/ink'

/**
 * The newsletter laid out like the daily paper: black on light paper, black bars
 * over its sections, and stories side by side. The company's colour is only
 * where the company itself comes up, like a marker pen on newsprint. It is laid
 * out for a phone, and gets its columns where the screen is wide and the mail
 * app reads the rules for that.
 */

/** As wide as a picture across the page */
const WIDE = 644
/** A longer name takes more than one line */
const ONE_LINE = 22

const rule = (weight = 1, style = '') => `<div style="border-top:${weight}px solid ${INK};font-size:0;line-height:0;${style}">&nbsp;</div>`
/** What someone typed: blank lines make paragraphs */
const paragraphs = (text: string) => text.split(/\n\s*\n/).filter((part) => part.trim())
const lines = (text: string) => esc(text).replace(/\n/g, '<br>')

/** The end of an address where a headshot is printed in dots, and a picture in smooth tones: dots would make its words hard to read */
const inBlack = (on: EmailDesign['look']['background']) => {
  const paper = on === 'warm' ? '' : `?paper=${on}`
  return { headshot: `/print${paper}`, picture: `/tones${paper}` }
}
const IN_COLOR = { headshot: '', picture: '' }

/** Under each other on a phone, with a line between them unless the right carries on from the left */
const pair = (left: string, right: string, carriesOn = false) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="col" valign="top" style="display:block;">${left}</td><td class="col col2" valign="top" style="display:block;${carriesOn ? '' : `margin:6px 0 0;padding:16px 0 0;border-top:1px solid ${INK};`}">${right}</td></tr></table>`

/** Where the name is a word of its own, and not a part of &amp; */
function findName(text: string, name: string): number {
  let at = text.indexOf(name)
  while (at >= 0 && (/(?:[\p{L}\p{N}]|&#?)$/u.test(text.slice(0, at)) || /^[\p{L}\p{N}]/u.test(text.slice(at + name.length)))) at = text.indexOf(name, at + 1)
  return at
}

/** Marks a name the first time it is in the words. Not inside a link, which has a line of its own. */
function markFirst(html: string, name: string | undefined, style: string): string {
  if (!name) return html
  const word = esc(name)
  let linked = 0
  let done = false
  return html
    .split(/(<[^>]*>)/)
    .map((part) => {
      if (part.startsWith('<')) {
        if (/^<a\b/.test(part)) linked++
        else if (part === '</a>') linked--
        return part
      }
      const at = done || linked > 0 ? -1 : findName(part, word)
      if (at < 0) return part
      done = true
      return `${part.slice(0, at)}<span style="${style}">${word}</span>${part.slice(at + word.length)}`
    })
    .join('')
}

export function paperKit({ look, newsletter: { pictureInk } }: EmailDesign, brand: Brand): Omit<Kit, 'face' | 'surface'> {
  const ends = pictureInk === 'color' ? IN_COLOR : inBlack(look.background)
  const { paper } = PAPERS[look.background]
  const SANS = FONTS[look.font].css
  const SERIF = headlineFont(look).css
  const onColor = textOn(look.color)
  const company = shortName(brand.companyName)
  const marker = `padding:0 3px;background:${look.color};color:${onColor};`
  const marked = (html: string) => markFirst(html, company, marker)
  const bar = (html: string) => `<h2 style="margin:10px 0 18px;padding:11px 8px;background:${INK};color:${paper};text-align:center;font:bold 21px/1.2 ${SERIF};">${html}</h2>`
  /** The first letter large, as on a front page. A screen that reads aloud, or a name to mark, needs the word whole. A list or picture right after would run into it. */
  const opened = (html: string) => {
    const [, tag, first, rest] = /^(<p [^>]*>)(\p{L})([^<]*)/u.exec(html) ?? []
    if (!tag || (company && (first + rest).startsWith(esc(company))) || /^<p (?:(?!<\/p>)[\s\S])*<\/p>(?!<p |$)/.test(html)) return html
    const after = html.slice(tag.length + first.length)
    // The next paragraph starts under the letter, also when this one is a single line
    return `${tag}<span style="float:left;font:bold 58px/46px ${SERIF};padding:5px 7px 0 0;">${first}</span>${after.replace('</p><p style="', '</p><p style="clear:both;')}`
  }
  const text = `font:16px/1.55 ${SANS};color:${INK};`
  const p = (html: string, style = '') => `<p style="margin:0 0 12px;${text}${style}">${html}</p>`
  const typed = (words: string, style = '') => paragraphs(words).map((part) => p(lines(part), style)).join('')
  const underlined = `color:${INK};text-decoration:none;border-bottom:1px solid #8d8778;`
  const a = (url: string, label: string) => `<a href="${esc(url)}" style="${underlined}">${esc(label)}</a>`
  const small = (html: string) => p(html, `font-size:14px;color:${SOFT};`)
  const button = (url: string, label: string, background: string, color: string) =>
    `<p style="margin:6px 0 16px;text-align:center;"><a class="button" href="${esc(url)}" style="display:block;padding:15px 28px;background:${background};color:${color};font:bold 18px/1.3 ${SANS};text-align:center;text-decoration:none;">${esc(label)}</a></p>`
  const picture: Kit['picture'] = ({ kind, src, alt }, url) => {
    const img = `<img src="${esc(kind === 'product' ? src : `${src}${ends.picture}`)}" alt="${esc(alt)}" width="${WIDE}" style="display:block;width:100%;height:auto;margin:4px 0 16px;border:0;font:14px/1.4 ${SANS};color:${SOFT};">`
    return url ? `<a href="${esc(url)}" style="text-decoration:none;">${img}</a>` : img
  }
  const heading = `margin:0 0 8px;font:bold 22px/1.2 ${SERIF};color:${INK};`
  const h1: Kit['h1'] = (words) => `<h1 class="title" style="margin:0 0 14px;text-align:center;text-wrap:balance;font:bold 30px/1.12 ${SERIF};letter-spacing:-.5px;color:${INK};">${esc(words)}</h1>`
  const series: Kit['series'] = ({ name, icon }) =>
    `<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto 12px;"><tr>${icon ? `<td width="34" style="width:34px;padding:0 10px 0 0;"><img src="${esc(icon)}" alt="" width="34" height="34" style="display:block;width:34px;height:34px;border:0;"></td>` : ''}<td valign="middle" style="font:bold 18px/1.25 ${SERIF};color:${INK};">${esc(name)}</td></tr></table>`
  const rich = (markdown: string, base: string, size = '') =>
    formatted(markdown, {
      heading: 'h3',
      firstName: FIRST_NAME,
      base,
      pictureEnd: ends.picture,
      pictureWidth: WIDE / 2,
      styles: {
        heading: `margin:14px 0 6px;font:bold 18px/1.3 ${SERIF};color:${INK};`,
        p: `margin:0 0 12px;${text}${size}`,
        a: underlined,
        ul: 'margin:0 0 12px;padding:0 0 0 20px;',
        ol: 'margin:0 0 12px;padding:0 0 0 22px;',
        li: `margin:0 0 6px;${text}${size}`,
        blockquote: `margin:0 0 12px;padding:2px 0 0 14px;border-left:3px solid ${INK};`,
        pre: `margin:0 0 12px;padding:10px 12px;border:1px solid ${INK};font:14px/1.5 Menlo,Consolas,'Courier New',monospace;color:${INK};white-space:pre-wrap;`,
        code: `font:14px/1.5 Menlo,Consolas,'Courier New',monospace;color:${INK};`,
        img: `display:block;width:100%;height:auto;margin:4px 0 14px;border:0;font:14px/1.4 ${SANS};color:${SOFT};`,
        hr: `margin:4px 0 16px;border:0;border-top:1px solid ${INK};`,
      },
    })

  return {
    ink: INK,
    onColor,
    p,
    a,
    typed,
    formatted: (markdown, base) => rich(markdown, base),
    h1,
    h2: (words) => `<h2 style="${heading}">${esc(words)}</h2>`,
    series,
    take: ({ title, name, photo }, html) =>
      `${bar(esc(title))}<div class="narrow">${
        name || photo
          ? `<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto 14px;"><tr>${photo ? `<td width="64" style="width:64px;padding:0 ${name ? 14 : 0}px 0 0;"><img src="${esc(`${photo}${ends.headshot}`)}" alt="" width="64" height="64" style="display:block;width:64px;height:64px;border:0;"></td>` : ''}${name ? `<td valign="middle" style="font:16px/1.4 ${SANS};color:${SOFT};">${esc(name)}</td>` : ''}</tr></table>`
          : ''
      }${marked(html)}</div>`,
    button: (url, label) => button(url, label, look.color, onColor),
    cta: (url, label) => button(url, label, onColor === '#ffffff' ? paper : INK, onColor === '#ffffff' ? INK : paper),
    contents: (all) => {
      const half = Math.ceil(all.length / 2)
      const list = (some: typeof all) => some.map(({ title, url }) => `<a href="${esc(url)}" style="display:block;padding:12px 0;border-bottom:1px solid ${INK};font:bold 17px/1.35 ${SERIF};color:${INK};text-decoration:none;">${esc(title)}</a>`).join('')
      return all.length > 1 ? pair(list(all.slice(0, half)), list(all.slice(half)), true) : list(all)
    },
    small,
    helps: (label, words, after = '') => p(`<b style="${marker}">${label}:</b> ${esc(words)}${after}`),
    labelled: (label, words, after = '') => p(`<b>${label}:</b> ${esc(words)}${after}`),
    picture,
    line: rule(1, 'margin:4px 0 12px;'),
    open: (html) => `<div class="narrow" style="padding:8px 0 6px;">${html}</div>`,
    panel: (html) => `<div class="narrow" style="padding:0 0 8px;">${html}</div>`,
    section: (title, html, across) => `<div style="padding:0 0 18px;">${bar(esc(title))}${across ? html : `<div class="narrow">${html}</div>`}</div>`,
    bold: (html) => `<div style="margin:10px 0 0;padding:22px 20px 10px;background:${look.color};text-align:center;">${html}</div>`,
    opening: ({ series: mark, headline, welcome, greeting, intro, base, picture: pic, more }) =>
      [
        // Under the name, where a paper has its motto
        welcome ? `<div class="narrow">${marked(typed(welcome, `margin-bottom:8px;text-align:center;color:${SOFT};`))}</div>${rule()}` : '',
        `<div style="padding:20px 0 4px;">${mark ? series(mark) : ''}${h1(headline)}</div>`,
        pic ? picture(pic, more?.url) : '',
        `<div class="narrow" style="padding:4px 0 10px;">${p(greeting, 'font-weight:bold;font-size:18px;margin-bottom:8px;')}${marked(opened(rich(intro, base, 'font-size:18px;')))}<div style="clear:both;font-size:0;line-height:0;">&nbsp;</div>${more ? button(more.url, more.label, look.color, onColor) : ''}</div>`,
      ].join(''),
    columns: (blocks) => {
      const rows: string[] = []
      for (let i = 0; i < blocks.length; i += 2) rows.push(blocks[i + 1] === undefined ? `<div class="narrow">${blocks[i]}</div>` : pair(blocks[i], blocks[i + 1]))
      return rows.map((html) => `${rule(1, 'margin:0 0 16px;')}${html}`).join('\n')
    },
  }
}

/** Takes what page() takes, so either can hold the newsletter */
export function paperPage(design: EmailDesign, brand: Brand, name: string, dates: string, body: string, footer: string, preview = '', issue = ''): string {
  const SANS = FONTS[design.look.font].css
  const { paper, desk } = PAPERS[design.look.background]
  const short = name.length <= ONE_LINE
  // One line of any screen, however long the name is
  const [phone, wide] = short ? [Math.min(50, Math.floor(620 / name.length)), Math.min(84, Math.floor(1190 / name.length))] : [28, 46]
  const logo = design.look.logo && brand.logoUrl ? `<img src="${esc(brand.logoUrl)}" alt="${esc(brand.companyName ?? '')}" height="22" style="display:inline-block;height:22px;width:auto;max-width:120px;border:0;vertical-align:middle;">` : ''
  const from = logo || (brand.companyName && !dates.includes(esc(brand.companyName)) && brand.companyName !== name ? esc(brand.companyName) : '')
  // On the left, in the middle and on the right, under the name
  const under = [issue, dates, from].filter(Boolean)
  const line = under.map((html, i) => `<td${i === 0 ? '' : ` align="${i === under.length - 1 ? 'right' : 'center'}"`} valign="middle" style="padding:7px 0 7px ${i === 0 ? 0 : 14}px;font:15px/1.4 ${SANS};color:${INK};${html === issue ? 'white-space:nowrap;' : ''}">${html}</td>`).join('')
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light only">
<style>
@media (min-width: 621px) {
  .outer { padding: 24px 0 !important; }
  .sheet { padding: 26px 28px 28px !important; }
  .mast { font-size: ${wide}px !important; }
  .title { font-size: 40px !important; max-width: 580px; margin-left: auto !important; margin-right: auto !important; }
  .narrow { max-width: 520px; margin-left: auto !important; margin-right: auto !important; }
  .col .narrow { max-width: none; }
  .col { display: table-cell !important; width: 50%; padding-right: 18px !important; }
  .col2 { padding: 0 0 0 18px !important; margin: 0 !important; border-top: 0 !important; border-left: 1px solid ${INK}; }
  .button { display: inline-block !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background:${desk};-webkit-text-size-adjust:100%;">
${preview ? `<div style="display:none;max-height:0;overflow:hidden;">${esc(preview)}</div>\n` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${desk}" style="background:${desk};"><tr><td class="outer" align="center" style="padding:0;">
<table role="presentation" width="700" cellpadding="0" cellspacing="0" bgcolor="${paper}" style="width:100%;max-width:700px;background:${paper};font-family:${SANS};word-break:break-word;overflow-wrap:anywhere;">
<tr><td class="sheet" style="padding:20px 18px 22px;">
<div class="mast" style="padding:0 0 14px;text-align:center;font:bold ${phone}px/1.02 ${headlineFont(design.look).css};letter-spacing:-.03em;${short ? 'white-space:nowrap;' : ''}color:${INK};">${esc(name)}</div>
${rule(3)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${line}</tr></table>
${rule(1, 'margin:0 0 10px;')}
${body}
${rule(3, 'margin:22px 0 16px;')}
<div style="text-align:center;">${footer}</div>
</td></tr>
</table>
</td></tr></table>
</body>
</html>`
}
