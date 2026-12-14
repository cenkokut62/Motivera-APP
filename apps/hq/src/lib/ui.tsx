import { AuthShell } from "@motivera/ui";
import type { ReactNode } from "react";
import logo from "../../../../brand/motivera-logo-on-light.svg";

export const linkClass = "font-medium text-primary underline-offset-4 hover:underline";

/** Sign-in, 2FA and e-mail link pages of HQ. */
export function AuthLayout({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <AuthShell
      logo={<img src={logo} alt="Motivera" className="h-7 w-auto" />}
      eyebrow="HQ"
      title={title}
      description={description}
      footer={`© ${new Date().getFullYear()} Motivera · HQ`}
    >
      {children}
    </AuthShell>
  );
}
