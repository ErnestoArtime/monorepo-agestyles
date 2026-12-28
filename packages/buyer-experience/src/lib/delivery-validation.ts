export type AddressField = "firstName" | "lastName" | "address" | "city" | "phone";
export type AddressErrors = Partial<Record<AddressField, string>>;
export type DeliveryField = "email" | `shipping-${AddressField}` | `billing-${AddressField}`;

const fieldOrder: AddressField[] = ["firstName", "lastName", "address", "city", "phone"];

function validateAddress(
  address: Record<AddressField, string>,
  isMunicipality: (city: string) => unknown,
): AddressErrors {
  return {
    ...(!address.firstName.trim() && { firstName: "Escribe el nombre." }),
    ...(!address.lastName.trim() && { lastName: "Escribe el apellido." }),
    ...(!address.address.trim() && { address: "Escribe la calle y el número o entrecalles." }),
    ...(!isMunicipality(address.city) && { city: "Selecciona un municipio de La Habana." }),
    ...(!address.phone.trim()
      ? { phone: "Escribe un número de teléfono." }
      : !validPhone(address.phone) && {
          phone: "Escribe un teléfono válido, por ejemplo 5 123 4567.",
        }),
  };
}

/** Enough digits to call: a Cuban number has 8, an international one up to 15. */
export function validPhone(phone: string) {
  const digits = phone.replace(/\D/g, "").length;
  return /^\+?[\d\s().-]+$/.test(phone.trim()) && digits >= 8 && digits <= 15;
}

export function validContactEmail(contact: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
}

export function deliveryErrors(
  email: string,
  shipping: Record<AddressField, string>,
  billing: Record<AddressField, string>,
  useSameForBilling: boolean,
  isMunicipality: (city: string) => unknown,
  /** Whoever picks the order up only says who they are. */
  pickup = false,
) {
  const contact = email.trim();
  const emailError = !contact
    ? "Escribe tu correo electrónico."
    : !validContactEmail(contact)
      ? "Escribe un correo válido, por ejemplo nombre@ejemplo.com."
      : undefined;
  const shippingErrors = validateAddress(shipping, isMunicipality);
  if (pickup) {
    delete shippingErrors.address;
    delete shippingErrors.city;
  }
  const billingErrors = useSameForBilling || pickup ? {} : validateAddress(billing, isMunicipality);
  const shippingField = fieldOrder.find((field) => shippingErrors[field]);
  const billingField = fieldOrder.find((field) => billingErrors[field]);
  const first: DeliveryField | undefined = emailError
    ? "email"
    : shippingField
      ? `shipping-${shippingField}`
      : billingField
        ? `billing-${billingField}`
        : undefined;
  return { first, emailError, shippingErrors, billingErrors };
}

type ContactAddress = {
  first_name?: string | null;
  last_name?: string | null;
  address_1?: string | null;
  city?: string | null;
  postal_code?: string | null;
  country_code?: string | null;
  phone?: string | null;
};

export function sameContactAddress(a?: ContactAddress | null, b?: ContactAddress | null) {
  const fields: (keyof ContactAddress)[] = [
    "first_name",
    "last_name",
    "address_1",
    "city",
    "postal_code",
    "country_code",
    "phone",
  ];
  return fields.every(
    (key) => (a?.[key] ?? "").trim().toLowerCase() === (b?.[key] ?? "").trim().toLowerCase(),
  );
}
