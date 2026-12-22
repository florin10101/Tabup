/** Browser-only helpers for shrinking photos before sending them over the wire. */

async function resizeToBlob(file: File, maxDimension: number, quality: number): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  } catch {
    return null
  }
}

/** Small JPEG data URL that is cheap to send to the AI for grouping. Null if the image can't be decoded. */
export async function makeGroupingThumbnail(file: File): Promise<string | null> {
  const blob = await resizeToBlob(file, 768, 0.7)
  if (!blob) return null
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(blob)
  })
}

/** Re-encodes a page so several of them fit in a single upload request. Falls back to the original file. */
export async function compressPage(file: File): Promise<File> {
  if (file.type === 'application/pdf' || file.size < 600 * 1024) return file
  const blob = await resizeToBlob(file, 2200, 0.85)
  if (!blob || blob.size >= file.size) return file
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
}

const MAX_GROUPED_PHOTOS = 20

/**
 * Asks the AI which of the selected photos belong to the same expense.
 * Returns the files arranged into groups; on any problem every file stays its own expense.
 */
export async function groupFilesWithAI(files: File[], accessToken: string | null): Promise<File[][]> {
  const separate = files.map((file) => [file])
  if (!accessToken || files.length < 2) return separate

  try {
    const candidates: { file: File; thumbnail: string }[] = []
    const rest: File[] = []
    for (const file of files) {
      const thumbnail =
        file.type.startsWith('image/') && candidates.length < MAX_GROUPED_PHOTOS
          ? await makeGroupingThumbnail(file)
          : null
      if (thumbnail) candidates.push({ file, thumbnail })
      else rest.push(file)
    }
    if (candidates.length < 2) return separate

    const response = await fetch('/api/receipts/group', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ images: candidates.map((c) => c.thumbnail) }),
    })
    if (!response.ok) return separate

    const { groups } = (await response.json()) as { groups: number[][] }
    return [...groups.map((group) => group.map((index) => candidates[index].file)), ...rest.map((file) => [file])]
  } catch {
    return separate
  }
}
