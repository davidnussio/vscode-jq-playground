import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { showOnce } from "../commands/release-notes";

it("opens the walkthrough once across simultaneous windows and reloads", async () => {
  const dir = await mkdtemp(join(tmpdir(), "jqpg-news-"));
  try {
    const open = vi.fn();
    await Promise.all([showOnce(dir, open), showOnce(dir, open)]);
    await showOnce(dir, open);
    expect(open).toHaveBeenCalledTimes(1);
    await showOnce(join(dir, "other-profile"), open);
    expect(open).toHaveBeenCalledTimes(2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("retries when the webview could not be opened", async () => {
  const dir = await mkdtemp(join(tmpdir(), "jqpg-news-"));
  try {
    await expect(
      showOnce(dir, () => {
        throw new Error("unavailable");
      })
    ).rejects.toThrow("unavailable");
    const open = vi.fn();
    await showOnce(dir, open);
    expect(open).toHaveBeenCalledTimes(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
