import fs from 'node:fs'
import path from 'node:path'
import { env, supabaseStorage, uploadsDir } from '../config/env.js'

export function logStorageMode() {
  if (supabaseStorage) {
    console.log(`Imágenes: Supabase Storage (bucket "${supabaseStorage.bucket}").`)
  } else if (env.NODE_ENV === 'production') {
    console.warn('AVISO: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_STORAGE_BUCKET no están configuradas. '
      + 'Las imágenes se guardarán en backend/uploads, que en Render/Railway es un disco efímero: se perderán en cada deploy o reinicio.')
  }
}

/** Saves a validated image and returns the URL to store in questions.image_url. */
export async function saveImage(filename: string, buffer: Buffer, mimeType: string): Promise<string> {
  if (supabaseStorage) {
    const { url, key, bucket } = supabaseStorage
    const objectPath = `questions/${filename}`
    const res = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': mimeType, 'x-upsert': 'false' },
      body: new Uint8Array(buffer),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      console.error(`Supabase Storage respondió ${res.status}: ${detail}`)
      throw Object.assign(new Error('No se pudo guardar la imagen en el almacenamiento.'), { status: 502 })
    }
    return `${url}/storage/v1/object/public/${encodeURIComponent(bucket)}/${objectPath}`
  }
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true })
  await fs.promises.writeFile(path.join(uploadsDir, filename), buffer)
  return `/uploads/${filename}`
}
