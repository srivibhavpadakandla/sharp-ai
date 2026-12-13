/** Files under a vendor checkout, sorted, with a clear error when it is missing. */
import fs from 'node:fs';
import path from 'node:path';

export const vendor = (...parts) => path.join(process.cwd(), 'vendor', ...parts);

export function filesUnder(root, keep) {
  if (!fs.existsSync(root)) throw new Error(`Source checkout not found at ${root}. Run ingest/scripts/fetch-vendor.sh`);
  return fs.readdirSync(root, { recursive: true }).map(String).filter((f) => keep.test(f) && fs.statSync(path.join(root, f)).isFile()).sort();
}
