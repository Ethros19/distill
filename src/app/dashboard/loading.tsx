/** Shown the moment a menu item is clicked, while the page's data loads */
export default function Loading() {
  return (
    <div role="status" className="animate-pulse space-y-6">
      <span className="sr-only">Loading</span>
      <div className="h-7 w-48 rounded-lg bg-panel-alt" />
      <div className="h-40 rounded-xl border border-edge bg-panel" />
      <div className="h-40 rounded-xl border border-edge bg-panel" />
      <div className="h-40 rounded-xl border border-edge bg-panel" />
    </div>
  )
}
