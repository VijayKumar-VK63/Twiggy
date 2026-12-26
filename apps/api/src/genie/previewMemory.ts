export type PreviewMemoryEntry = {
  confirmationId: string;
  expiresAtMs: number;
};

const previews = new Map<string, PreviewMemoryEntry>();

export function setPreviewMemory(
  userId: string,
  confirmationId: string,
  expiresAtMs: number,
): void {
  previews.set(userId, { confirmationId, expiresAtMs });
}

export function getPreviewMemory(
  userId: string,
  nowMs: number,
): PreviewMemoryEntry | null {
  const entry = previews.get(userId);
  if (!entry) {
    return null;
  }
  if (nowMs >= entry.expiresAtMs) {
    previews.delete(userId);
    return null;
  }
  return entry;
}

export function clearPreviewMemory(userId: string): void {
  previews.delete(userId);
}

export function resetPreviewMemory(): void {
  previews.clear();
}
