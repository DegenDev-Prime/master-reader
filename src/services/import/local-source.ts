/** Everything imported locally lives under this pseudo-source; network sync never touches it. */
export const LOCAL_SOURCE_ID = 'local';

/** Whether a novel belongs to the local pseudo-source. */
export function isLocalNovel(sourceId: string): boolean {
  return sourceId === LOCAL_SOURCE_ID;
}
