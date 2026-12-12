// Where finished builds go. Production: R2, uploaded once, never served from
// home. "local" keeps them on this machine and is for testing only.

import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileSlug } from './meta.js'
import { createR2Client } from './r2.js'

const CONTENT_TYPES = {
  apk: 'application/vnd.android.package-archive',
  aab: 'application/octet-stream',
}

export function artifactKey(job, type) {
  return `builds/${job.id}/${fileSlug(job.meta.appName)}-${job.meta.versionName}.${type}`
}

export function createR2Storage(options) {
  const client = createR2Client(options)
  return {
    kind: 'r2',
    client,
    async upload({ job, artifact, onState, onProgress }) {
      const key = artifactKey(job, artifact.type)
      artifact.uploadState ||= {}
      await client.uploadFile({
        key,
        filePath: artifact.file,
        contentType: CONTENT_TYPES[artifact.type],
        state: artifact.uploadState,
        onState,
        onProgress,
      })
      return { r2Key: key, uploadState: {} }
    },
  }
}

export function createLocalStorage({ dir }) {
  return {
    kind: 'local',
    async upload({ job, artifact, onProgress }) {
      const dest = path.join(dir, artifactKey(job, artifact.type))
      await mkdir(path.dirname(dest), { recursive: true })
      await copyFile(artifact.file, dest)
      onProgress(artifact.size)
      return { localPath: dest }
    },
  }
}
