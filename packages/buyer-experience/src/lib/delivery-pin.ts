type Draft = { address: string; city: string };

export function isCurrentDeliveryDraft(before: Draft, current: Draft): boolean {
  return before.address === current.address && before.city === current.city;
}

/** Only an agreed and verified municipality can attach a point to a shipping quote. */
export function deliveryPinDecision(
  mapped: string | null | undefined,
  typed: string | null | undefined,
) {
  if (!mapped) return "unverified";
  if (typed && typed !== mapped) return "mismatch";
  return "accept";
}
