export const labelKey = (value: string) =>
  value.trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
export type Choices = { values: string[]; pending: string };
export const emptyChoices = (): Choices => ({ values: [], pending: "" });

export function distinct(values: string[], excluded: string[] = []) {
  const seen = new Set(excluded.map(labelKey));
  return values
    .map((value) => value.trim())
    .filter((value) => {
      const key = labelKey(value);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Include the last unfinished entry even if the user goes straight to Save. */
export function chosen({ values, pending }: Choices, excluded: string[] = []) {
  return distinct([...values, ...pending.split(/[,;\n]/)], excluded);
}

export type DirectoryEntry = {
  email: string;
  first_name?: string | null;
  last_name?: string | null;
  user_id?: string | null;
  has_password?: boolean;
};
const searchKey = (s: string) =>
  labelKey(s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
export function matchingPeople(people: DirectoryEntry[], query: string, excluded: string[]) {
  const term = searchKey(query);
  const skip = new Set(excluded.map(labelKey));
  return people
    .filter((person) => {
      const email = labelKey(person.email);
      if (!email || skip.has(email) || email === labelKey(query)) return false;
      return searchKey(
        [person.first_name, person.last_name, email].filter(Boolean).join(" "),
      ).includes(term);
    })
    .slice(0, 6);
}
export function inviteIssue(email: string, existing: string[], pending: string[] = []) {
  const key = labelKey(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))
    return "Elige una persona o escribe un correo válido.";
  if (existing.some((item) => labelKey(item) === key))
    return "Esta persona ya forma parte del equipo.";
  if (pending.some((item) => labelKey(item) === key))
    return "Hay una invitación pendiente para este correo.";
  return "";
}

export function calendarMonth(month: string) {
  const [year, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, m - 1, 1));
  const days = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const shift = (delta: number) =>
    new Date(Date.UTC(year, m - 1 + delta, 1)).toISOString().slice(0, 7);
  return { previous: shift(-1), next: shift(1), offset: (first.getUTCDay() + 6) % 7, days };
}
export function validDay(date: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(date)) return false;
  const day = Number(date.slice(8));
  return day >= 1 && day <= calendarMonth(date).days;
}

/** Suppress numeric suggestions for letter sizes and vice versa. Custom input stays available. */
export function compatibleSizes(pool: string[], existing: string[]) {
  const numeric = (value: string) => /^\d+([.,]\d+)?$/.test(value.trim());
  const styles = new Set(existing.map(numeric));
  return distinct(pool, existing).filter((value) => !styles.size || styles.has(numeric(value)));
}
