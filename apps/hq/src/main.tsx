import { HolidaysPage } from "./pages/holidays";
import { TemplatesPage } from "./pages/templates";
import { MobilePage } from "./pages/mobile";
import { captureError, startErrorTracking } from "@motivera/ui/error-tracking";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Navigate, RouterProvider, createBrowserRouter } from "react-router";
import { Alert, Page } from "@motivera/ui";
import { AutomationEditorPage } from "./pages/automation-editor";
import { AutomationsPage } from "./pages/automations";
import { AcceptInvitePage, ResetPasswordPage } from "./pages/email-link";
import { FirmEmailTemplatesPage } from "./pages/firm-email-templates";
import { HqAuditPage } from "./pages/hq-audit";
import { HqLayout } from "./pages/layout";
import { ForgotPasswordPage, LoginPage } from "./pages/login";
import { OverviewPage } from "./pages/overview";
import { PaymentsPage } from "./pages/payments";
import { PlanEditorPage } from "./pages/plan-editor";
import { PlansPage } from "./pages/plans";
import { RolesPage } from "./pages/roles";
import { SecurityPage } from "./pages/security";
import { StaffPage } from "./pages/staff";
import { SupportPage } from "./pages/support";
import { SupportAutoMessagesPage } from "./pages/support-auto-messages";
import { SupportHelpPage } from "./pages/support-help";
import { SupportReportPage } from "./pages/support-report";
import { SupportTemplatesPage } from "./pages/support-templates";
import { SupportVisitsPage } from "./pages/support-visits";
import { SystemAnnouncementsPage } from "./pages/system-announcements";
import { SystemPage } from "./pages/system";
import { TenantAuditPage } from "./pages/tenant-audit";
import { TenantDetailPage } from "./pages/tenant-detail";
import { TenantsPage } from "./pages/tenants";
import { TwoFactorPage } from "./pages/two-factor";
import "./index.css";

// After a deploy an open tab still points at old chunk names (see apps/panel/src/main.tsx): reload once.
window.addEventListener("vite:preloadError", (e) => {
  if (sessionStorage.getItem("chunk-reload")) return;
  sessionStorage.setItem("chunk-reload", "1");
  e.preventDefault();
  window.location.reload();
});
window.addEventListener("load", () =>
  setTimeout(() => sessionStorage.removeItem("chunk-reload"), 10_000),
);

const router = createBrowserRouter([
  {
    path: "/",
    element: <HqLayout />,
    children: [
      { index: true, element: <OverviewPage /> },
      { path: "firmalar", element: <TenantsPage /> },
      { path: "firmalar/:tenantId", element: <TenantDetailPage /> },
      { path: "firmalar/:tenantId/denetim", element: <TenantAuditPage /> },
      { path: "destek", element: <SupportPage /> },
      { path: "destek/otomatik-mesajlar", element: <SupportAutoMessagesPage /> },
      { path: "destek/sablon-yanitlar", element: <SupportTemplatesPage /> },
      { path: "destek/rapor", element: <SupportReportPage /> },
      { path: "destek/yardim-yazilari", element: <SupportHelpPage /> },
      { path: "destek/firma-girisleri", element: <SupportVisitsPage /> },
      { path: "destek/:ticketId", element: <SupportPage /> },
      { path: "duyurular", element: <SystemAnnouncementsPage /> },
      { path: "otomasyon", element: <AutomationsPage /> },
      { path: "otomasyon/:ruleId", element: <AutomationEditorPage /> },
      { path: "eposta-sablonlari", element: <FirmEmailTemplatesPage /> },
      {
        path: "eposta-sablonlari/sistem/:key",
        // The code editor is large and only this page needs it.
        lazy: async () => ({
          Component: (await import("./pages/system-email-editor")).SystemEmailEditorPage,
        }),
        errorElement: (
          <Page title="Sistem e-postası">
            <Alert title="Sayfa yüklenemedi">
              Uygulama güncellenmiş olabilir. Sayfayı yenileyin.
            </Alert>
          </Page>
        ),
      },
      {
        path: "eposta-sablonlari/firma/:templateId",
        lazy: async () => ({
          Component: (await import("./pages/firm-email-editor")).FirmEmailEditorPage,
        }),
        errorElement: (
          <Page title="E-posta şablonu">
            <Alert title="Sayfa yüklenemedi">
              Uygulama güncellenmiş olabilir. Sayfayı yenileyin.
            </Alert>
          </Page>
        ),
      },
      { path: "odemeler", element: <PaymentsPage /> },
      { path: "paketler", element: <PlansPage /> },
      { path: "paketler/:planId", element: <PlanEditorPage /> },
      { path: "mobil", element: <MobilePage /> },
      { path: "tatiller", element: <HolidaysPage /> },
      { path: "sablonlar", element: <TemplatesPage /> },
      { path: "sistem", element: <SystemPage /> },
      { path: "guvenlik", element: <SecurityPage /> },
      { path: "ekip", element: <StaffPage /> },
      { path: "roller", element: <RolesPage /> },
      { path: "denetim", element: <HqAuditPage /> },
    ],
  },
  { path: "/giris", element: <LoginPage /> },
  { path: "/2fa", element: <TwoFactorPage /> },
  { path: "/sifremi-unuttum", element: <ForgotPasswordPage /> },
  { path: "/sifre-yenile", element: <ResetPasswordPage /> },
  { path: "/davet", element: <AcceptInvitePage /> },
  { path: "*", element: <Navigate to="/" replace /> },
]);

startErrorTracking({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  release: import.meta.env.VITE_RELEASE,
  route: () => router.state.matches.map((m) => m.route.path ?? "").join("/"),
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} onError={captureError} />
  </StrictMode>,
);
