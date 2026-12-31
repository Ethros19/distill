'use client'

import { useState } from 'react'
import { toIssueFile } from '@/lib/issue-file'
import type { TopicWords } from '@/lib/topic-issue'
import { SECONDARY } from './act'

async function fetchPicture(src: string): Promise<string> {
  const res = await fetch(src).catch(() => null)
  if (!res?.ok) throw new Error("A picture in this issue couldn't be opened, so the file wasn't saved. Try again.")
  const blob = await res.blob()
  return new Promise((done, failed) => {
    const reader = new FileReader()
    reader.onload = () => done(String(reader.result))
    reader.onerror = () => failed(new Error("A picture in this issue couldn't be read, so the file wasn't saved."))
    reader.readAsDataURL(blob)
  })
}

const fileName = (headline: string) => `${headline.toLowerCase().replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '') || 'issue'}.distill.json`

/** Puts the issue, as it is on the screen, in a file that can be loaded into any week or special issue */
export function SaveFile({ words, topic, series, take, takeHeading, picture, disabled }: { words: TopicWords; topic: string; series?: string; take: string; takeHeading: string; picture?: { src: string; alt: string }; disabled: boolean }) {
  const [working, setWorking] = useState(false)
  const [problem, setProblem] = useState('')

  async function save() {
    setWorking(true)
    setProblem('')
    try {
      const file = await toIssueFile({ words, topic, series, take, takeHeading, picture }, fetchPicture)
      const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = fileName(words.headline)
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The file wasn't saved. Try again.")
    } finally {
      setWorking(false)
    }
  }

  return (
    <>
      <button type="button" onClick={save} disabled={disabled || working} title="Save this issue as a file, to use another time or as a special issue" className={SECONDARY}>{working ? 'Saving\u2026' : 'Save as file'}</button>
      {problem && <p role="alert" className="order-last basis-full rounded-lg bg-sig-high/10 px-3 py-2 text-sm text-sig-high">{problem}</p>}
    </>
  )
}
