import { describe, expect, it } from 'vitest'
import { formatted } from '@/lib/formatted'
import { toLink } from '@/lib/to-link'

const html = (markdown: string) => formatted(markdown, { heading: 'h3', firstName: 'Lucy', base: 'https://d.example' })

describe('formatted text', () => {
  it('shows what the editor can make', () => {
    expect(html('**Bold**, *italic*, ~~gone~~ and `a < b`')).toBe('<p><strong>Bold</strong>, <em>italic</em>, <del>gone</del> and <code>a &lt; b</code></p>')
    expect(html('## Head\n\n- one\n  - in\n- two\n\n3. three')).toBe('<h3>Head</h3><ul><li>one<ul><li>in</li></ul></li><li>two</li></ul><ol start="3"><li>three</li></ol>')
    expect(html('> quote\n>\n> more\n\n```\nif (a < b) {\n  x\n}\n```')).toBe('<blockquote><p>quote</p><p>more</p></blockquote><pre>if (a &lt; b) {\n  x\n}</pre>')
    expect(html('[site](https://a.example/?a=1&b=2)')).toBe('<p><a href="https://a.example/?a=1&amp;b=2">site</a></p>')
  })

  it('shows a horizontal line, and not a heading made of the text above it', () => {
    expect(html('a\n\n---\n\nb')).toBe('<p>a</p><hr><p>b</p>')
    expect(formatted('---', { heading: 'h3', firstName: 'Lucy', base: 'https://d.example', styles: { hr: 'x:1;' } })).toBe('<hr style="x:1;">')
  })

  it("puts in the reader's first name, however it was typed", () => {
    expect(html('Hi {first name}, **{First Name}** {{firstname}} { first name }')).toBe('<p>Hi Lucy, <strong>Lucy</strong> Lucy Lucy</p>')
    expect(html('`{first name}` {last name}')).toBe('<p><code>{first name}</code> {last name}</p>')
    expect(formatted('{first name}', { heading: 'h3', firstName: '$& <b>', base: '' })).toBe('<p>$&amp; &lt;b&gt;</p>')
  })

  it('shows pictures that were uploaded here, and only those', () => {
    const src = `/product-picture/${'a1'.repeat(16)}`
    expect(html(`Look:\n\n![Bo's "desk" & <b>](${src})\n\nNice.`)).toBe(`<p>Look:</p><img src="https://d.example${src}" alt="Bo&#39;s &quot;desk&quot; &amp; &lt;b&gt;"><p>Nice.</p>`)
    expect(formatted(`![](${src})`, { heading: 'h3', firstName: '', base: '', styles: { img: 'x:1;' }, pictureWidth: 544 })).toBe(`<img src="${src}" alt="" width="544" style="x:1;">`)
    for (const other of ['https://a.example/p.png', '//a.example/p.png', `https://a.example${src}`, `${src}/../../x`, '/api/me']) expect(html(`![desc](${other})`)).toBe('<p>desc</p>')
  })

  it('reads a take from before there was formatting the same way as then', () => {
    expect(html("It's 5% up.\nMore & better.\n\nNext.")).toBe('<p>It&#39;s 5% up.<br>More &amp; better.</p><p>Next.</p>')
  })

  it('gives back characters the editor had to escape', () => {
    expect(html('5 \\* 3 &lt;b&gt; AT&amp;T snake\\_case')).toBe('<p>5 * 3 &lt;b&gt; AT&amp;T snake_case</p>')
    expect(html('a\n\n&nbsp;\n\nb')).toBe('<p>a</p><p>b</p>')
  })

  it('never lets HTML or unsafe links through', () => {
    const nasty = html('<script>alert(1)</script>\n\nhi <img src=x onerror=alert(1)> [x](javascript:alert(1)) [y](data:text/html,1) [z](https://a.example/"onclick="b) ![p](https://a.example/p.png)\n\n| a |\n|---|\n| <b> |')
    expect(nasty.replace(/<\/?(?:p|a href="https:\/\/a\.example\/[^"]*")>/g, '').replace(/<\/a>/g, '')).not.toMatch(/[<>]/)
    expect(nasty).not.toMatch(/href="(?!https:)/)
  })

  it('puts styles on each element for mail apps', () => {
    expect(formatted('> [a](https://a.example)', { heading: 'h3', firstName: 'Lucy', base: 'https://d.example', styles: { blockquote: 'x:1;', a: 'y:2;' } })).toBe('<blockquote style="x:1;"><p><a href="https://a.example" style="y:2;">a</a></p></blockquote>')
  })
})

it('makes a link of what someone types', () => {
  expect(toLink(' example.com/a?b=c ')).toBe('https://example.com/a?b=c')
  expect(toLink('http://example.com')).toBe('http://example.com')
  expect(toLink('bo@example.com')).toBe('mailto:bo@example.com')
  for (const bad of ['', 'hello', 'two words.com', 'javascript:alert(1)', 'data:text/html,1']) expect(toLink(bad)).toBeNull()
})
