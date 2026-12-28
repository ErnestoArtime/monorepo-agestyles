/** Where a private file is downloaded from, with the session that may read it. */
export type PrivateFile = { url: string; headers: Record<string, string> };

export async function readPrivateFile({ url, headers }: PrivateFile, _name: string) {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error("No se pudo descargar el archivo.");
  return new Uint8Array(await response.arrayBuffer());
}

/** Saves it in the browser's downloads. */
export async function savePrivateFile(file: PrivateFile, name: string, mime: string) {
  const url = URL.createObjectURL(new Blob([await readPrivateFile(file, name)], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return "Archivo descargado.";
}
