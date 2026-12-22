const Module = require("node:module");
const { Writable } = require("node:stream");
const load = Module._load;

Module._load = function (request, parent, isMain) {
  const result = load.apply(this, arguments);
  if (request !== "tar" || !parent?.filename.endsWith("/@expo/cli/build/src/utils/npm.js")) return result;

  return {
    ...result,
    extract(options, files) {
      if (options.input || options.file) return result.extract(options, files);
      const chunks = [];
      let size = 0;
      const { onentry, ...rest } = options;
      return new Writable({
        write(chunk, _encoding, callback) {
          size += chunk.length;
          if (size > 16 * 1024 * 1024) return callback(new Error("Expo template exceeds 16 MiB"));
          chunks.push(chunk);
          callback();
        },
        final(callback) {
          Promise.resolve().then(() =>
            result.extract({ ...rest, input: Buffer.concat(chunks, size), onEntry: onentry }, files),
          ).then(() => callback(), callback);
        },
      });
    },
  };
};
