export const MAX_DRIVE_SELECTION = 30;

export function selectedDriveIds(files: { id: string }[]): string[] {
  const ids = [...new Set(files.map((file) => file.id))];
  if (ids.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{8,200}$/.test(id))) {
    throw new Error("Google returned an invalid file selection. Choose the files again.");
  }
  if (ids.length > MAX_DRIVE_SELECTION) {
    throw new Error(`Select up to ${MAX_DRIVE_SELECTION} files at a time.`);
  }
  return ids;
}

export async function importDriveSelection<T extends { id: string; title: string }>(
  ids: string[],
  importOne: (fileId: string) => Promise<T>,
  indexOne: (document: T) => Promise<void>,
  isCurrent: () => boolean = () => true,
) {
  const unique = selectedDriveIds(ids.map((id) => ({ id })));
  const imported: T[] = [];
  const indexed: T[] = [];
  const failures: { fileId: string; documentId?: string; message: string }[] = [];
  const skipped: string[] = [];
  for (let position = 0; position < unique.length; position++) {
    const fileId = unique[position];
    if (!isCurrent()) { skipped.push(...unique.slice(position)); break; }
    let document: T;
    try {
      document = await importOne(fileId);
      imported.push(document);
    } catch (error) {
      failures.push({ fileId, message: (error as Error).message });
      continue;
    }
    if (!isCurrent()) { skipped.push(...unique.slice(position + 1)); break; }
    try {
      await indexOne(document);
      indexed.push(document);
    } catch (error) {
      failures.push({ fileId, documentId: document.id, message: `${document.title}: imported, but indexing failed. ${(error as Error).message}` });
    }
  }
  return { imported, indexed, failures, skipped };
}
