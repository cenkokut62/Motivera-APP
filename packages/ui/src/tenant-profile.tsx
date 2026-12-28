import { t } from "./i18n";
import { type AnimatedIcon, Block, blockBodyClass } from "./components/overview";
import {
  TENANT_PROFILE_FIELDS,
  TENANT_PROFILE_LABELS,
  TENANT_PROFILE_SECTIONS,
  type TenantProfile,
  type TenantProfileField,
  tenantProfileText,
} from "@motivera/shared";
import { Check, Copy, FileText, House, MapPin, ShieldCheck } from "./icons";
import { useState } from "react";
import { Button } from "./components/button";
import { PhoneText } from "./components/phone";
import { toast } from "./components/toast";
import { cn } from "./lib";

/** The firm's logo on a light tile (dark logos stay visible in the dark theme), or its first letter. */
export function TenantLogo({
  name,
  src,
  className,
}: {
  name: string;
  src?: string;
  className?: string;
}) {
  return src ? (
    <img
      src={src}
      alt={`${name} logosu`}
      className={cn(
        "size-20 shrink-0 rounded-card bg-white object-contain p-2 ring-1 ring-border",
        className,
      )}
    />
  ) : (
    <span
      aria-hidden
      className={cn(
        "grid size-20 shrink-0 place-items-center rounded-card bg-accent-soft font-heading text-3xl font-semibold text-on-accent-soft",
        className,
      )}
    >
      {name.charAt(0).toLocaleUpperCase("tr-TR")}
    </span>
  );
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={t("{label} kopyala", { label })}
      onClick={() =>
        navigator.clipboard.writeText(value).then(
          () => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          },
          () => toast.error(t("Kopyalanamadı")),
        )
      }
    >
      {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
      <span role="status" className="sr-only">
        {copied && t("Kopyalandı")}
      </span>
    </Button>
  );
}

/** Filled fields of the profile, logo included. */
export function profileProgress(p: TenantProfile) {
  const missing = TENANT_PROFILE_FIELDS.filter((f) => tenantProfileText(f, p) === null);
  const total = TENANT_PROFILE_FIELDS.length + 1;
  return { missing, total, done: total - missing.length - (p.logo_path ? 0 : 1) };
}

const COPY: TenantProfileField[] = [
  "legal_name",
  "tax_no",
  "mersis_no",
  "trade_registry_no",
  "kep_address",
  "sgk_workplace_no",
];
const MONO: TenantProfileField[] = [
  "tax_no",
  "mersis_no",
  "trade_registry_no",
  "sgk_workplace_no",
  "nace_code",
];

function Value({ field, profile }: { field: TenantProfileField; profile: TenantProfile }) {
  const v = tenantProfileText(field, profile);
  if (v === null) return <span className="text-foreground-muted">{t("Girilmedi")}</span>;
  const link =
    field === "website"
      ? v
      : field === "email"
        ? `mailto:${v}`
        : field === "phone"
          ? `tel:${v}`
          : null;
  const shown =
    field === "phone" ? (
      <PhoneText value={v} />
    ) : field === "website" ? (
      v.replace(/^https?:\/\/|\/$/g, "")
    ) : (
      v
    );
  return (
    <span className="flex min-w-0 items-center gap-1">
      {link ? (
        <a
          href={link}
          {...(field === "website" ? { target: "_blank", rel: "noreferrer" } : {})}
          className="min-w-0 break-words text-primary underline-offset-4 hover:underline"
        >
          {shown}
        </a>
      ) : (
        <span
          className={cn(
            "min-w-0 [overflow-wrap:anywhere] whitespace-pre-line",
            MONO.includes(field) && "font-mono text-[0.8125rem]",
          )}
        >
          {shown}
        </span>
      )}
      {COPY.includes(field) && <CopyButton value={v} label={t(TENANT_PROFILE_LABELS[field])} />}
    </span>
  );
}

/** Icon of each profile section, by its id. */
export const SECTION_ICONS: Record<string, AnimatedIcon> = {
  genel: House,
  ticari: FileText,
  iletisim: MapPin,
  isyeri: ShieldCheck,
};

/** Every profile field, read only: HQ, and panel users without settings.edit. */
export function TenantProfileDetails({ profile }: { profile: TenantProfile }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {TENANT_PROFILE_SECTIONS.map((s) => (
        <Block
          key={s.id}
          title={t(s.title)}
          icon={SECTION_ICONS[s.id]}
          bodyClassName={blockBodyClass}
        >
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            {s.fields.map((f) => (
              <div
                key={f}
                className={cn(
                  "flex min-w-0 flex-col gap-0.5",
                  ["about", "address", "legal_name", "sgk_workplace_no"].includes(f) &&
                    "sm:col-span-2",
                )}
              >
                <dt className="text-[0.8125rem] text-foreground-muted">
                  {t(TENANT_PROFILE_LABELS[f])}
                </dt>
                <dd className="flex min-h-8 items-center text-sm">
                  <Value field={f} profile={profile} />
                </dd>
              </div>
            ))}
          </dl>
        </Block>
      ))}
    </div>
  );
}
