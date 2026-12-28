/** A file chosen on this device: its size is known before reading it. */
export type PickedFile = { name: string; size: number; bytes(): Promise<Uint8Array<ArrayBuffer>> };

/** Opens the browser's file chooser; empty if the person closes it without choosing. */
export function pickFiles(accept = "", multiple = true): Promise<PickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () =>
      resolve(
        Array.from(input.files ?? []).map((file) => ({
          name: file.name,
          size: file.size,
          bytes: async () => new Uint8Array(await file.arrayBuffer()),
        })),
      );
    input.oncancel = () => resolve([]);
    input.click();
  });
}
