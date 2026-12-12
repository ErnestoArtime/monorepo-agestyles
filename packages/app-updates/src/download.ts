// Web updates arrive through the web deployment.
export async function downloadIfAllowed(): Promise<boolean> {
  return false;
}
export const info = null;
export const installRequired: (createdAt: string) => Promise<void> = async () => {
  throw Error("Solo Android");
};
