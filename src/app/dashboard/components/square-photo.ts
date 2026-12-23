const SIDE = 480

/** A small square from the middle of a picture, so a photo straight from a phone is fine */
export async function squarePhoto(file: File): Promise<string> {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error("That picture couldn't be opened. Try a JPG or PNG.")
  })
  const side = Math.min(picture.width, picture.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = Math.min(side, SIDE)
  const pen = canvas.getContext('2d')!
  // A JPEG has no see-through parts: without this they turn black
  pen.fillStyle = '#ffffff'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.88)
}
