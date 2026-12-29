export interface IdPerson {
  firstName: string;
  lastName: string;
  employeeNo: string;
  hireDate: string;
  title: string;
  department: string;
  email: string;
  mobile: string;
  extension: string;
  photoUrl?: string | undefined;
}

export interface IdFirm {
  name: string;
  phone: string;
  accent: string;
  logo?: string | undefined;
}

const escape = (v: string) => v.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");

export function vcard(p: IdPerson, firm: IdFirm) {
  const line = (key: string, value: string) => (value ? `${key}:${escape(value)}` : "");
  return [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${escape(p.lastName)};${escape(p.firstName)};;;`,
    line("FN", `${p.firstName} ${p.lastName}`),
    line("ORG", firm.name),
    line("TITLE", p.title),
    line("EMAIL;TYPE=WORK", p.email),
    line("TEL;TYPE=CELL", p.mobile),
    line("TEL;TYPE=WORK", firm.phone),
    // An extension cannot be dialled by itself.
    line("NOTE", p.extension && `Dahili ${p.extension}`) /* i18n-stored */,
    "END:VCARD",
  ]
    .filter(Boolean)
    .join("\r\n");
}
