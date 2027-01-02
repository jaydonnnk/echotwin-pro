/**
 * Lets Node run this project's TypeScript directly: `@/` means `src/`, and local
 * imports may leave out `.ts`, the same as in Next.js and Vitest.
 */
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const SRC = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, next) {
    const isLocal =
      /^\.{1,2}\//.test(specifier) &&
      context.parentURL &&
      !context.parentURL.includes("/node_modules/");
    let file = null;
    if (specifier.startsWith("@/")) {
      file = new URL(`${specifier.slice(2)}.ts`, SRC);
    } else if (isLocal) {
      file = new URL(`${specifier}.ts`, context.parentURL);
    }
    return file && existsSync(fileURLToPath(file))
      ? { url: file.href, format: "module-typescript", shortCircuit: true }
      : next(specifier, context);
  },
});
