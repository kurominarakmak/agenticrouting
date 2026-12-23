import { readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, relative, sep } from "node:path";

/** The full browser suite mutates data. Only the private throwaway launcher can supply a target. */
export function fixtureTarget() {
  const marker = process.env.SYNTROPIC_FIXTURE_RECEIPT;
  if (process.env.SYNTROPIC_UI_FIXTURE !== "1" || !marker)
    throw new Error(
      "Browser checks require a disposable service: use tools/check_workspace_ui.py.",
    );
  const receiptPath = realpathSync(marker);
  const root = dirname(receiptPath);
  const receipt = JSON.parse(readFileSync(receiptPath, "utf8")) as {
    schema?: string;
    url?: string;
    tokenFile?: string;
  };
  if (
    !basename(root).startsWith("syntropic-ui-check-") ||
    basename(receiptPath) !== "fixture.json" ||
    receipt.schema !== "syntropic-disposable-ui-v1" ||
    !receipt.url ||
    !receipt.tokenFile ||
    receipt.url !== process.env.SYNTROPIC_URL ||
    receipt.tokenFile !== process.env.SYNTROPIC_TOKEN_FILE
  )
    throw new Error("Missing or mismatched disposable fixture receipt.");
  const url = new URL(receipt.url);
  const tokenFile = realpathSync(receipt.tokenFile);
  const rel = relative(root, tokenFile);
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.pathname !== "/ui/" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !rel.startsWith("tmp" + sep) ||
    basename(tokenFile) !== "token" ||
    dirname(tokenFile).split(sep).pop() !== "state" ||
    !statSync(tokenFile).isFile()
  )
    throw new Error("Refusing to test a non-disposable target.");
  return { url: url.href, origin: url.origin, tokenFile };
}
