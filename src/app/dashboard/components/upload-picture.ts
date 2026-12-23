/** Twice as wide as the email shows it, so it is sharp on phones */
const PICTURE_WIDTH = 1088

interface Limits {
  /** Narrower than this looks blurred when it fills the email */
  minWidth?: number
  /** Trims a tall picture to a square from its middle, so it doesn't push the words off the screen */
  noTaller?: boolean
}

/** Makes it small enough for an email, then saves it. Answers with its id. Drawing it again also drops where a photo was taken. */
export async function uploadPicture(file: File, { minWidth = 0, noTaller = false }: Limits = {}): Promise<string> {
  const picture = await createImageBitmap(file).catch(() => null)
  if (!picture) throw new Error("That picture couldn't be opened. Choose a PNG or JPEG.")
  const { width } = picture
  if (width < minWidth) throw new Error(`That picture is too small to look sharp. Use one at least ${minWidth} pixels wide.`)
  const height = noTaller ? Math.min(picture.height, width) : picture.height
  const scale = Math.min(1, PICTURE_WIDTH / width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const pen = canvas.getContext('2d')!
  const save = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.88))
  pen.drawImage(picture, 0, (picture.height - height) / 2, width, height, 0, 0, canvas.width, canvas.height)
  // PNG keeps the text in screenshots crisp, but makes photos large
  let blob = await save('image/png')
  if (!blob || blob.size > 500_000) {
    pen.globalCompositeOperation = 'destination-over'
    pen.fillStyle = '#ffffff'
    pen.fillRect(0, 0, canvas.width, canvas.height)
    blob = await save('image/jpeg')
  }
  const res = await fetch('/api/settings/product-context/picture', { method: 'POST', body: blob })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? "The picture wasn't added. Try again.")
  return data.id
}
