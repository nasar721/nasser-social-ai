export type OwnerScopedDraft = {
  id: string;
  updatedAt: string;
};

export function mergeDraftsForCurrentOwner<T extends OwnerScopedDraft>(
  expectedOwner: string,
  getCurrentOwner: () => string,
  previous: T[],
  remoteDrafts: T[],
): T[] {
  if (getCurrentOwner() !== expectedOwner) return previous;

  const merged = new Map(previous.map((draft) => [draft.id, draft]));
  for (const draft of remoteDrafts) {
    const local = merged.get(draft.id);
    if (!local || new Date(draft.updatedAt).getTime() > new Date(local.updatedAt).getTime()) {
      merged.set(draft.id, draft);
    }
  }

  return [...merged.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
