'use client'

import { useState } from 'react'
import { PasteModal } from './paste-form'
import { UrlModal } from './url-modal'

const BUTTON = 'rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim transition-colors hover:border-accent/40 hover:text-accent'

/** Adding one thing by hand: some text, or a link */
export function AddButtons() {
  const [modalOpen, setModalOpen] = useState(false)
  const [urlModalOpen, setUrlModalOpen] = useState(false)

  return (
    <>
      <button type="button" onClick={() => setModalOpen(true)} className={BUTTON}>
        + Add Feedback
      </button>
      <button type="button" onClick={() => setUrlModalOpen(true)} className={BUTTON}>
        + Add Source
      </button>
      <PasteModal open={modalOpen} onClose={() => setModalOpen(false)} />
      <UrlModal open={urlModalOpen} onClose={() => setUrlModalOpen(false)} />
    </>
  )
}
