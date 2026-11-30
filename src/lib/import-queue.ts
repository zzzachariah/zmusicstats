/** Two in-flight requests hide network latency without flooding a music provider. */
export async function runImportQueue<T>(items: readonly T[], work: (item: T, index: number) => Promise<void>, active: () => boolean = () => true) {
  let cursor = 0;
  let failure: unknown;
  let failed = false;
  const worker = async () => {
    while (!failed && active()) {
      const index = cursor++;
      if (index >= items.length) return;
      try { await work(items[index], index); }
      catch (error) { failed = true; failure = error; }
    }
  };
  // Wait for both in-flight operations before reporting failure, so no late worker
  // can overwrite the caller's final failed/cancelled progress state.
  await Promise.all(Array.from({ length: Math.min(2, items.length) }, worker));
  if (failed) throw failure;
}
