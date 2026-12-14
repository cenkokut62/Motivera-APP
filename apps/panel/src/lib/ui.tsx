import { Alert, AuthShell } from "@motivera/ui";
import type { ReactNode } from "react";
import logo from "../../../../brand/motivera-logo-on-light.svg";

export { Field } from "@motivera/ui";

export const linkClass = "font-medium text-primary underline-offset-4 hover:underline";

/** Sign-in and e-mail link pages; the tenant name sits above the title (custom look comes with the setup wizard). */
export function AuthLayout({
  tenantName,
  title,
  description,
  children,
}: {
  tenantName?: string | null;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <AuthShell
      logo={<img src={logo} alt="Motivera" className="h-7 w-auto" />}
      eyebrow={tenantName}
      title={title}
      description={description}
      footer={`© ${new Date().getFullYear()} Motivera · Firma paneli`}
    >
      {children}
    </AuthShell>
  );
}

export function FormAlert({
  children,
  tone = "danger",
}: {
  children: ReactNode;
  tone?: "danger" | "success";
}) {
  return <Alert tone={tone}>{children}</Alert>;
}
