'use client'

export function SourcesToolbar({ onAddClick }: { onAddClick: () => void }) {
  return (
    <button
      onClick={onAddClick}
      className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-canvas transition-opacity hover:opacity-90"
    >
      + Add Source
    </button>
  )
}
