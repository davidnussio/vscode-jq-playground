import { mkdir, rmdir } from "node:fs/promises";
import { join } from "node:path";

// One marker per walkthrough, shared by all windows in this profile.
// Keep it across patch updates and change it only for new content.
export async function showOnce(storage: string, open: () => void) {
  const marker = join(storage, "whats-new-6.2");
  await mkdir(storage, { recursive: true });
  try {
    // Two extension hosts can start together. Only one can create the directory.
    await mkdir(marker);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") {
      return;
    }
    throw error;
  }
  try {
    open();
  } catch (error) {
    await rmdir(marker);
    throw error;
  }
}
