/** A page of a channel that has just been read, and behind it what came in meanwhile: the stream's later messages, and yours still on their way (ids below zero). */
export function withNewer<M extends { id: number }>(page: M[], has: M[]): M[] {
  const last = page.at(-1)?.id ?? 0;
  return [...page, ...has.filter((m) => m.id < 0 || m.id > last)];
}
