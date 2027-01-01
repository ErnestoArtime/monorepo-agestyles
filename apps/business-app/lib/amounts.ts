const grouped = { useGrouping: "always" } as unknown as Intl.NumberFormatOptions;

/** «2.910», «727,5»: a rate or an amount in CUP, always with its thousands apart (AG-304). */
export const plainNumber = (value: number) =>
  value.toLocaleString("es-ES", { ...grouped, maximumFractionDigits: 2 });

/** «12,50 USD» and «9.700 CUP», like in the rest of the product. */
export const amountLabel = (value: number, currency: string) =>
  currency.toLowerCase() === "cup"
    ? `${plainNumber(value)} CUP`
    : `${value.toLocaleString("es-ES", {
        ...grouped,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })} ${currency.toUpperCase()}`;
