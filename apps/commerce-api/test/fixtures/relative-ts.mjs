import { registerHooks } from "node:module";

/** Lets a test load a `src/` file that imports others without extension, as TypeScript writes it. */
registerHooks({
  resolve(specifier, context, next) {
    const local = /^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier);
    const ours = /\/src\/[^?]*\.ts$/.test(context.parentURL ?? "");
    return next(local && ours ? `${specifier}.ts` : specifier, context);
  },
});
