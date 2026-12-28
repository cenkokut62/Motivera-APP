import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AUDIT_ACTIONS,
  AUDIT_TABLES,
  COMPANY_TYPES,
  CORE_FEATURES,
  FEATURES,
  FEATURE_PAGES,
  HAZARD_CLASSES,
  LEGAL_TEXT_LABELS,
  MODULE_LABELS,
  PACKAGE_MODULES,
  PAY_TYPES,
  PERMISSIONS,
  SUBSCRIPTION_STATUS,
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUS,
  TENANT_PROFILE_LABELS,
  TENANT_PROFILE_SECTIONS,
} from "@motivera/shared";
import { loadCatalog, t, turkishOf } from "@motivera/ui/i18n";
import { describe, expect, it } from "vitest";
import { scan } from "./i18n-scan";
import de from "./locales/de";
import en from "./locales/en";
import es from "./locales/es";
import fr from "./locales/fr";

const UI = "../../packages/ui/src/components";
/** Files already translated. Each batch adds its files; the guard then keeps them that way. */
const DONE = [
  ...[
    "app-shell",
    "auth-shell",
    "avatar-stack",
    "data-table",
    "dialog",
    "global-search",
    "language-select",
    "phone",
    "plan-card",
    "search-select",
    "sidebar",
    "theme-toggle",
  ].map((f) => `${UI}/${f}.tsx`),
  ...[
    "email-link",
    "forgot-password",
    "login",
    "signup",
    "signup-form",
    "support-entry",
    "tenant-home",
    "tenant-invite",
    "two-factor",
  ].map((f) => `src/pages/${f}.tsx`),
  "src/app.tsx",
  "src/lib/device-name.ts",
  "src/lib/tour.ts",
  "src/pages/advance-documents-state.ts",
  "src/pages/calendar-week.ts",
  "src/pages/calendar-views.tsx",
  "src/pages/setup-wizard.tsx",
  "src/pages/setup-wizard-art.tsx",
  "src/pages/setup-wizard-data.ts",
  "src/pages/employee-import.ts",
  "src/pages/employee-list-fields.ts",
  "src/pages/leave-calendar.ts",
  "src/pages/notification-text.ts",
  "src/pages/request-state.ts",
  "src/pages/request-timeline.ts",
  "src/pages/audit-page.tsx",
  "../../packages/ui/src/audit-log.tsx",
  "../../packages/ui/src/support.tsx",
  "../../packages/ui/src/tenant-profile.tsx",
  "src/pages/flow-editor/test-dialog.tsx",
  "src/pages/flow-editor/condition-editor.tsx",
  "src/pages/flow-editor/expr.ts",
  "src/pages/flow-editor/editor-layout.tsx",
  "src/pages/flow-editor/flow-canvas.tsx",
  "src/pages/flow-editor/flow-editor.tsx",
  "src/pages/flow-editor/flow-model.ts",
  "src/pages/flow-editor/flow-text.ts",
  "src/pages/flow-editor/flow-values.ts",
  "src/pages/flow-editor/flows.tsx",
  "src/pages/flow-editor/form-editor.tsx",
  "src/pages/flow-editor/form-model.ts",
  "src/pages/flow-editor/lookups.ts",
  "src/pages/flow-editor/node-forms.tsx",
  "src/pages/flow-editor/rule-dialogs.tsx",
  "src/pages/flow-editor/step-icons.ts",
  "src/pages/flow-editor/trigger-panel.tsx",
  "src/pages/flow-editor/webhooks-dialog.tsx",
  "src/pages/report-defs.ts",
  "src/pages/report-export.ts",
  "src/pages/report-filters.tsx",
  "src/pages/report-log.tsx",
  "src/pages/report-people.tsx",
  "src/pages/reports-page.tsx",
  "src/pages/saved-reports.tsx",
  "src/pages/report-period.ts",
  "src/pages/data-export.ts",
  "src/pages/data-export-page.tsx",
  "src/pages/advance-documents.tsx",
  "src/pages/advances-dialogs.tsx",
  "src/pages/advances.ts",
  "src/pages/advances-page.tsx",
  "src/pages/calendars.tsx",
  "src/pages/policies.tsx",
  "src/pages/policy-extras.tsx",
  "src/pages/policy-diff.ts",
  "src/pages/phone-frame.tsx",
  "src/pages/policy-rule-dialogs.tsx",
  "src/pages/policy-values.ts",
  "src/pages/checklists-page.tsx",
  "src/pages/discipline-cases.tsx",
  "src/pages/discipline-pdf.ts",
  "src/pages/document-editor.tsx",
  "src/pages/document-design-page.tsx",
  "src/pages/pdf-frame.ts",
  "src/pages/request-view.tsx",
  "src/pages/request-thread.tsx",
  "src/pages/request-draft.ts",
  "src/pages/request-path.ts",
  "src/pages/pdf-firm.ts",
  "src/pages/document-pdf.ts",
  "src/pages/document-publish-page.tsx",
  "src/pages/document-settings.tsx",
  "src/pages/legal-texts.tsx",
  "src/pages/library-page.tsx",
  "src/pages/pdf-pane.tsx",
  "src/pages/performance-page.tsx",
  "src/pages/performance-data.ts",
  "src/pages/performance-flags.tsx",
  "src/pages/performance-calibration.tsx",
  "src/pages/performance-new.tsx",
  "src/pages/performance-weighted.tsx",
  "src/pages/performance-detail.tsx",
  "src/pages/surveys-page.tsx",
  "src/pages/survey-editor.tsx",
  "src/pages/survey-export.ts",
  "src/pages/survey-manage.tsx",
  "src/pages/survey-model.ts",
  "src/pages/survey-results.tsx",
  "src/pages/training-page.tsx",
  "src/pages/announcement-file.tsx",
  "src/pages/announcement-poll.tsx",
  "src/pages/announcement-preview.tsx",
  "src/pages/announcements-page.tsx",
  "src/pages/announcements.ts",
  "src/pages/assets-import-dialog.tsx",
  "src/pages/assets-import.ts",
  "src/pages/assets-item-dialog.tsx",
  "src/pages/assets-page.tsx",
  "src/pages/assets-print.ts",
  "src/pages/audience-picker.tsx",
  "src/pages/audience.ts",
  "src/pages/announcement-celebrations.tsx",
  "src/pages/announcement-editor.tsx",
  "src/pages/announcement-inbox.tsx",
  "src/pages/announcement-links.tsx",
  "src/pages/announcement-manage.tsx",
  "src/pages/announcement-parts.tsx",
  "src/pages/announcement-report-export.ts",
  "src/pages/chat-dialogs.tsx",
  "src/pages/chat-format.ts",
  "src/pages/chat-page.tsx",
  "src/pages/chat-thread.tsx",
  "src/pages/rich-editor.tsx",
  "src/pages/support-access-page.tsx",
  "src/pages/support-page.tsx",
  "src/pages/retention-card.tsx",
  "src/pages/api-keys-card.tsx",
  "src/pages/flow-editor/controls.tsx",
  "src/pages/billing-parts.ts",
  "src/pages/billing.tsx",
  "src/pages/billing-invoice.tsx",
  "src/pages/billing-transfer.tsx",
  "src/pages/billing-ui.tsx",
  "src/pages/company-page.tsx",
  "src/pages/org-dialogs.tsx",
  "src/pages/org-import-dialog.tsx",
  "src/pages/org-import.ts",
  "src/pages/organization.tsx",
  "src/pages/owner-card.tsx",
  "src/pages/plan-picker.tsx",
  "src/pages/roles.tsx",
  "src/pages/roles-detail.tsx",
  "src/pages/roles-areas.ts",
  "src/lib/nav.tsx",
  ...[
    "employee-card",
    "employee-header",
    "employee-nav",
    "employee-steps",
    "employee-overview",
    "card-lists",
    "card-roles",
    "payroll-section",
    "skills-section",
    "special-section",
    "history-section",
    "advance-card-section",
    "leave-section",
    "assets-section",
    "documents-section",
    "discipline-section",
    "seat-note",
    "custom-fields",
    "probation-dialog",
    "checklists-template",
    "checklists-parts",
    "absence-block",
    "absence-dialog",
    "absence-section",
    "advance-documents",
    "advances-dialogs",
    "approvals",
    "delete-account-card",
    "employee-import-dialog",
    "employees",
    "expense-lines",
    "flow-tasks",
    "iban-section",
    "leave-calendar-page",
    "notification-bell",
    "overview",
    "overview-parts",
    "overview-charts",
    "narrowed",
    "panel-search",
    "profile",
    "push-test-card",
    "push-topics-card",
    "quiet-hours-card",
    "request-fields",
    "requests",
    "sales-hero",
    "sessions-card",
    "setup-checklist",
    "storage-menu-item",
    "support-session",
    "system-news",
    "trial-notice",
    ...["chart", "page", "panel", "setup", "ui", "views"].map((f) => `org/${f}`),
  ].map((f) => `src/pages/${f}.tsx`),
  ...[
    "employee-sections",
    "employee-form",
    "employee-dates",
    "leave",
    "documents",
    "discipline",
    "account-notice",
    "org/model",
    "org/data",
    "org/export",
  ].map((f) => `src/pages/${f}.ts`),
];
/** Names, addresses and sample initials: the same in every language. */
const SAME =
  /^(Motivera( ·)?|panel\.motivera\.app\/|destek@motivera\.app|ZÇ|SÖ|Türkçe|English|Deutsch|Français|Español|Android|iPhone \/ iPad|Windows|Mac|Linux|Edge|Opera|Firefox|Chrome|Safari|CSV|PDF)$/;

const sources = [UI, "src"].flatMap((dir) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test.") && !f.startsWith("locales"))
    .map((f) => join(dir, f)),
);
// Sentences the shared package builds for a screen are keys too.
const SAID = ["audit", "file-check", "messages", "plans", "support", "tenant-profile"].map(
  (f) => `../../packages/shared/src/${f}.ts`,
);

describe("translations", () => {
  const keys = [...new Set([...sources, ...SAID].flatMap((f) => scan(f).keys))];

  it.each(Object.entries({ en, de, fr, es }))("%s has every key", (_, catalog) => {
    expect(keys.filter((k) => !(k in catalog))).toEqual([]);
  });

  it.each(Object.entries({ en, de, fr, es }))("%s keeps the placeholders", (_, catalog) => {
    const names = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    const wrong = Object.entries(catalog).filter(([k, v]) =>
      Object.values(typeof v === "string" ? [v] : v).some(
        (form) => names(k.split("|")[0]!) !== names(form),
      ),
    );
    expect(wrong).toEqual([]);
  });

  it("translated files hold no bare text", () => {
    expect(readFileSync(DONE[0]!, "utf8")).toContain("t(");
    const bare = DONE.flatMap((f) =>
      scan(f)
        .bare.filter((b) => !SAME.test(b))
        .map((b) => `${f}: ${b}`),
    );
    expect(bare).toEqual([]);
    expect(DONE.flatMap((f) => scan(f).logic.map((b) => `${f}: ${b}`))).toEqual([]);
  });

  it("translated files write dates in the screen's language", () => {
    const fixed =
      /(DateTimeFormat|RelativeTimeFormat|toLocaleDateString|toLocaleTimeString)\(\s*"tr-TR"/;
    expect(DONE.filter((f) => fixed.test(readFileSync(f, "utf8")))).toEqual([]);
  });

  // Form messages live in the shared schemas and are translated where they are shown.
  it("form messages and sign-up options are translated", () => {
    const shared = ["auth", "signup", "tenant-slug"].flatMap(
      (f) => scan(`../../packages/shared/src/${f}.ts`).bare,
    );
    const menu = Object.values(FEATURE_PAGES).map((p) => p.label);
    shared.push(...menu);
    // The leaked-password message is written by the BFF and translated where the form shows it.
    shared.push(...scan("../bff/src/breached.ts").bare.filter((b) => b.startsWith("Bu şifre")));
    expect(shared.length).toBeGreaterThan(menu.length);
    expect(shared.filter((k) => !(k in en))).toEqual([]);
  });

  const PLACES = /^(Adana|Bayburt|Erzincan|Karabük|Mardin|Tekirdağ),/;
  // Lists the shared package keeps in Turkish and the panel translates where it shows them.
  it.each(Object.entries({ en, de, fr, es }))("%s has every shared label", (_, catalog) => {
    const shared = [
      ...Object.values(PERMISSIONS).map((p) => p.label),
      ...[MODULE_LABELS, AUDIT_ACTIONS, AUDIT_TABLES].flatMap((o) => Object.values(o)),
      ...[SUPPORT_CATEGORIES, SUPPORT_PRIORITIES].flatMap((o) => Object.values(o)),
      ...Object.values(SUPPORT_STATUS).flatMap((s) => [s.firm, s.hq]),
      ...[COMPANY_TYPES, HAZARD_CLASSES, TENANT_PROFILE_LABELS].flatMap((o) => Object.values(o)),
      ...TENANT_PROFILE_SECTIONS.flatMap((s) => [s.title, s.note]),
      ...Object.values(SUBSCRIPTION_STATUS).map((s) => s.label),
      ...Object.values(FEATURES).flatMap((f) => [f.label, f.description]),
      ...PACKAGE_MODULES.map((m) => m.label),
      ...CORE_FEATURES,
      ...[PAY_TYPES, LEGAL_TEXT_LABELS].flatMap((o) => Object.values(o)),
      // Words that audit details are made of, and the form messages of the firm profile.
      ...["audit", "tenant-profile"].flatMap((f) => scan(`../../packages/shared/src/${f}.ts`).bare),
    ];
    // Province names are written the same in every language.
    const missing = [...new Set(shared)].filter((k) => !PLACES.test(k) && !(k in catalog));
    expect(missing).toEqual([]);
  });

  it("falls back to Turkish and fills placeholders", () => {
    loadCatalog("en", en);
    expect(t("Merhaba {name}", { name: "Ayşe" })).toBe("Hello Ayşe");
    expect(t("Henüz çevrilmemiş metin")).toBe("Henüz çevrilmemiş metin");
    loadCatalog("tr", {});
  });

  it("finds the Turkish words behind a shown label, for typed or imported text", () => {
    loadCatalog("de", de);
    expect(turkishOf(t("Kadın"))).toContain("Kadın");
    loadCatalog("tr", {});
  });
});
