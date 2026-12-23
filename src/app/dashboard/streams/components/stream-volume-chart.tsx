interface VolumePoint {
  stream: string
  label: string
  count: number
}

export function StreamVolumeChart({ data }: { data: VolumePoint[] }) {
  if (data.length === 0) {
    return (
      <p className="py-8 text-center text-sm italic text-muted">
        No stream data available yet.
      </p>
    )
  }

  const max = Math.max(1, ...data.map((d) => d.count))
  return (
    <ul className="flex gap-2 sm:gap-4">
      {data.map((d) => (
        <li key={d.stream} className="min-w-0 flex-1 text-center text-[11px] text-muted">
          <div className="flex h-40 flex-col justify-end">
            <span className="mb-1 font-mono text-dim">{d.count}</span>
            <div className="rounded-t bg-accent" style={{ height: `${(d.count / max) * 85}%` }} />
          </div>
          <span className="mt-2 line-clamp-2 break-words" title={d.label}>{d.label}</span>
        </li>
      ))}
    </ul>
  )
}
