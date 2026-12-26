const activeTurns = new Set<string>();

export function tryAcquireTurn(
  userId: string,
): (() => void) | null {
  if (activeTurns.has(userId)) {
    return null;
  }
  activeTurns.add(userId);
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    activeTurns.delete(userId);
  };
}
