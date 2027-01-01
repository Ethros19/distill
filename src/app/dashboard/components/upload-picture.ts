import { GIF_UPLOAD_MAX_BYTES } from '@/lib/picture-limits'

/** Twice as wide as the email shows it, so it is sharp on phones */
const PICTURE_WIDTH = 1088

interface Limits {
  /** Narrower than this looks blurred when it fills the email */
  minWidth?: number
  /** Trims a tall picture to a square from its middle, so it doesn't push the words off the screen */
  noTaller?: boolean
}

async function save(body: Blob | null, square = false): Promise<string> {
  const res = await fetch(`/api/settings/product-context/picture${square ? '?square' : ''}`, { method: 'POST', body })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? "The picture wasn't added. Try again.")
  return data.id
}

/** Makes it small enough for an email, then saves it. Answers with its id. Drawing it again also drops where a photo was taken. */
export async function uploadPicture(file: File, { minWidth = 0, noTaller = false }: Limits = {}): Promise<string> {
  const picture = await createImageBitmap(file).catch(() => null)
  if (!picture) throw new Error("That picture couldn't be opened. Choose a PNG, JPEG or GIF.")
  const { width } = picture
  if (width < minWidth) throw new Error(`That picture is too small to look sharp. Use one at least ${minWidth} pixels wide.`)
  // Drawing it here would keep only its first frame, so the server makes it smaller
  if (file.type === 'image/gif') {
    if (file.size > GIF_UPLOAD_MAX_BYTES) throw new Error('That GIF is too large. Use one under 4 MB.')
    return save(file, noTaller)
  }
  const height = noTaller ? Math.min(picture.height, width) : picture.height
  const scale = Math.min(1, PICTURE_WIDTH / width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const pen = canvas.getContext('2d')!
  const draw = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.88))
  pen.drawImage(picture, 0, (picture.height - height) / 2, width, height, 0, 0, canvas.width, canvas.height)
  // PNG keeps the text in screenshots crisp, but makes photos large
  let blob = await draw('image/png')
  if (!blob || blob.size > 500_000) {
    pen.globalCompositeOperation = 'destination-over'
    pen.fillStyle = '#ffffff'
    pen.fillRect(0, 0, canvas.width, canvas.height)
    blob = await draw('image/jpeg')
  }
  return save(blob)
}
