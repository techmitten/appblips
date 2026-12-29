// Which stored files go when projects are deleted: the PDFs and pictures of
// Document projects, unless another project still uses the same file. Pure.
import { normalizeGallery } from '../galleryImages.js';
import { storedHashes } from './model.js';

const usedBy = (row) => {
  const hashes = storedHashes(row?.data?.document);
  for (const { hash } of normalizeGallery(row?.data?.images)) hashes.add(hash);
  for (const version of Array.isArray(row?.data?.versions) ? row.data.versions : []) {
    for (const problem of Array.isArray(version?.qualityReview?.problems) ? version.qualityReview.problems : []) if (problem?.photo) hashes.add(problem.photo);
  }
  return hashes;
};

export function orphanedDocumentHashes(removed, remaining) {
  const gone = new Set(removed.flatMap((row) => [...storedHashes(row?.data?.document)]));
  if (gone.size) for (const row of remaining) for (const hash of usedBy(row)) gone.delete(hash);
  return [...gone];
}
