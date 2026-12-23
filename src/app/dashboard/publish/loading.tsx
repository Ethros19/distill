/** Shown the moment a tab is clicked, while the page's data loads */
export default function Loading() {
  return (
    <div role="status" className="animate-pulse space-y-6">
      <span className="sr-only">Loading</span>
      <div className="h-8 w-2/3 max-w-xl rounded-lg bg-panel-alt" />
      <div className="h-96 rounded-xl border border-edge bg-panel" />
    </div>
  )
}
