import { t } from "@motivera/ui/i18n";
import { ApprovalsPage } from "./pages/approvals";
import { RequestsPage } from "./pages/requests";
import { ProfilePage } from "./pages/profile";
import { captureError, startErrorTracking } from "@motivera/ui/error-tracking";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  Navigate,
  RouterProvider,
  createBrowserRouter,
  useParams,
  useRouteError,
} from "react-router";
import { ConfirmEmailPage, ResetPasswordPage } from "./pages/email-link";
import { ForgotPasswordPage } from "./pages/forgot-password";
import { LoginPage } from "./pages/login";
import { PanelLayout, TenantHome } from "./pages/tenant-home";
import "./index.css";

// After a deploy an open tab still points at old chunk names, which no longer exist (the server answers with
// index.html). Reload once to pick up the new build; the flag stops a reload loop if the failure is something else.
window.addEventListener("vite:preloadError", (e) => {
  if (sessionStorage.getItem("chunk-reload")) return;
  sessionStorage.setItem("chunk-reload", "1");
  e.preventDefault();
  window.location.reload();
});
window.addEventListener("load", () =>
  setTimeout(() => sessionStorage.removeItem("chunk-reload"), 10_000),
);

// Slugless /dogrula and /sifre-yenile catch e-mail links whose redirect fell back to the site URL.
/** A page chunk that no longer exists (new deploy) reloads once; any other error gets a plain message. */
function RouteError() {
  const err = useRouteError();
  const stale =
    err instanceof TypeError &&
    /dynamically imported module|Importing a module script/i.test(err.message);
  if (stale && !sessionStorage.getItem("chunk-reload")) {
    sessionStorage.setItem("chunk-reload", "1");
    window.location.reload();
    return null;
  }
  return (
    <main className="mx-auto flex max-w-md flex-col gap-2 p-10">
      <h1 className="font-heading text-lg font-semibold">{t("Sayfa yüklenemedi")}</h1>
      <p className="text-sm text-foreground-muted">
        {t("Uygulama güncellenmiş olabilir. Sayfayı yenileyin; sorun sürerse bize bildirin.")}
      </p>
      <button className="self-start text-sm underline" onClick={() => window.location.reload()}>
        {t("Yenile")}
      </button>
    </main>
  );
}

/** Sign-in moved to the common page; sent e-mails and bookmarks still carry the old addresses. */
function OldLogin() {
  const { slug } = useParams();
  return <Navigate to="/" replace state={{ from: `/${slug}` }} />;
}

const router = createBrowserRouter([
  { path: "/", element: <LoginPage /> },
  { path: "/giris", element: <Navigate to="/" replace /> },
  { path: "/sifremi-unuttum", element: <ForgotPasswordPage /> },
  {
    path: "/kayit",
    errorElement: <RouteError />,
    lazy: async () => ({ Component: (await import("./pages/signup")).SignupPage }),
  },
  {
    path: "/davet",
    errorElement: <RouteError />,
    lazy: async () => ({ Component: (await import("./pages/tenant-invite")).TenantInvitePage }),
  },
  // "_": no firm address starts with it. Opened by HQ only (support session).
  {
    path: "/_destek",
    errorElement: <RouteError />,
    lazy: async () => ({ Component: (await import("./pages/support-entry")).SupportEntryPage }),
  },
  {
    path: "/_dogrulama",
    errorElement: <RouteError />,
    lazy: async () => ({ Component: (await import("./pages/two-factor")).TwoFactorPage }),
  },
  { path: "/dogrula", element: <ConfirmEmailPage /> },
  { path: "/sifre-yenile", element: <ResetPasswordPage /> },
  {
    path: "/:slug",
    element: <PanelLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <TenantHome /> },
      {
        path: "roller",
        lazy: async () => ({ Component: (await import("./pages/roles")).RolesPage }),
      },
      {
        path: "personel",
        lazy: async () => ({ Component: (await import("./pages/employees")).EmployeesPage }),
      },
      {
        path: "personel/yeni",
        lazy: async () => ({ Component: (await import("./pages/employee-card")).EmployeeCardPage }),
      },
      {
        path: "personel/:employeeId",
        lazy: async () => ({ Component: (await import("./pages/employee-card")).EmployeeCardPage }),
      },
      {
        path: "organizasyon",
        lazy: async () => ({ Component: (await import("./pages/organization")).OrganizationPage }),
      },
      {
        path: "abonelik",
        lazy: async () => ({ Component: (await import("./pages/billing")).BillingPage }),
      },
      {
        path: "veri-kopyasi",
        lazy: async () => ({
          Component: (await import("./pages/data-export-page")).DataExportPage,
        }),
      },
      { path: "profil", element: <ProfilePage /> },
      {
        path: "firma",
        lazy: async () => ({ Component: (await import("./pages/company-page")).CompanyPage }),
      },
      {
        path: "yasal-metinler",
        lazy: async () => ({ Component: (await import("./pages/legal-texts")).LegalTextsPage }),
      },
      {
        path: "yonetmelikler",
        lazy: async () => ({ Component: (await import("./pages/policies")).PoliciesPage }),
      },
      {
        path: "takvim",
        lazy: async () => ({ Component: (await import("./pages/calendars")).CalendarsPage }),
      },
      {
        path: "disiplin",
        lazy: async () => ({
          Component: (await import("./pages/discipline-cases")).DisciplinePage,
        }),
      },
      { path: "onaylar", element: <ApprovalsPage /> },
      {
        path: "performans",
        lazy: async () => ({
          Component: (await import("./pages/performance-page")).PerformancePage,
        }),
      },
      {
        path: "anketler",
        lazy: async () => ({ Component: (await import("./pages/surveys-page")).SurveysPage }),
      },
      {
        path: "egitimler",
        lazy: async () => ({ Component: (await import("./pages/training-page")).TrainingPage }),
      },
      {
        path: "duyurular",
        lazy: async () => ({
          Component: (await import("./pages/announcements-page")).AnnouncementsPage,
        }),
      },
      {
        path: "raporlar",
        lazy: async () => ({
          Component: (await import("./pages/reports-page")).ReportsPage,
        }),
      },
      {
        path: "denetim",
        lazy: async () => ({ Component: (await import("./pages/audit-page")).AuditPage }),
      },
      {
        path: "destek-erisimi",
        lazy: async () => ({
          Component: (await import("./pages/support-access-page")).SupportAccessPage,
        }),
      },
      ...["destek", "destek/:ticketId"].map((path) => ({
        path,
        lazy: async () => ({ Component: (await import("./pages/support-page")).SupportPage }),
      })),
      ...["sohbet", "sohbet/:conversationId"].map((path) => ({
        path,
        lazy: async () => ({ Component: (await import("./pages/chat-page")).ChatPage }),
      })),
      {
        path: "surecler",
        lazy: async () => ({
          Component: (await import("./pages/checklists-page")).ChecklistsPage,
        }),
      },
      {
        path: "evrak",
        lazy: async () => ({ Component: (await import("./pages/library-page")).LibraryPage }),
      },
      {
        path: "evrak/yeni",
        lazy: async () => ({
          Component: (await import("./pages/document-publish-page")).DocumentPublishPage,
        }),
      },
      {
        path: "evrak/:documentId/surum",
        lazy: async () => ({
          Component: (await import("./pages/document-publish-page")).DocumentPublishPage,
        }),
      },
      {
        path: "zimmet",
        lazy: async () => ({ Component: (await import("./pages/assets-page")).AssetsPage }),
      },
      {
        path: "avanslar",
        lazy: async () => ({ Component: (await import("./pages/advances-page")).AdvancesPage }),
      },
      {
        path: "izin-takvimi",
        lazy: async () => ({
          Component: (await import("./pages/leave-calendar-page")).LeaveCalendarPage,
        }),
      },
      { path: "talepler", element: <RequestsPage /> },
      {
        path: "akislar",
        lazy: async () => ({ Component: (await import("./pages/flow-editor/flows")).FlowsPage }),
      },
      {
        path: "akislar/:flowId",
        lazy: async () => ({
          Component: (await import("./pages/flow-editor/flow-editor")).FlowEditorPage,
        }),
      },
    ],
  },
  { path: "/:slug/giris", element: <OldLogin /> },
  { path: "/:slug/sifremi-unuttum", element: <Navigate to="/sifremi-unuttum" replace /> },
  { path: "/:slug/dogrula", element: <ConfirmEmailPage /> },
  { path: "/:slug/sifre-yenile", element: <ResetPasswordPage /> },
  // Dev-only design preview with sample data; the branch is dropped from production builds.
  ...(import.meta.env.DEV
    ? [
        {
          path: "/_onizleme",
          lazy: async () => ({ Component: (await import("./pages/dev-preview")).PreviewLayout }),
          children: [
            {
              index: true,
              lazy: async () => ({ Component: (await import("./pages/dev-preview")).PreviewHome }),
            },
            {
              path: "roller",
              lazy: async () => ({ Component: (await import("./pages/dev-preview")).PreviewRoles }),
            },
            {
              path: "organizasyon",
              lazy: async () => ({
                Component: (await import("./pages/dev-preview")).PreviewOrganization,
              }),
            },
            {
              path: "personel",
              lazy: async () => ({
                Component: (await import("./pages/dev-preview")).PreviewEmployees,
              }),
            },
            {
              path: "personel/yeni",
              lazy: async () => ({
                Component: (await import("./pages/dev-preview")).PreviewEmployeeCard,
              }),
            },
            {
              path: "personel/:employeeId",
              lazy: async () => ({
                Component: (await import("./pages/dev-preview")).PreviewEmployeeCard,
              }),
            },
            {
              path: "duyuru-editoru",
              lazy: async () => ({
                Component: (await import("./pages/dev-preview")).PreviewAnnouncementEditor,
              }),
            },
            {
              path: "yasal-metinler",
              lazy: async () => ({
                Component: (await import("./pages/dev-preview")).PreviewLegalTexts,
              }),
            },
            {
              path: "yonetmelikler",
              lazy: async () => ({
                Component: (await import("./pages/dev-preview")).PreviewPolicies,
              }),
            },
            {
              path: "akis-editoru",
              lazy: async () => ({
                Component: (await import("./pages/dev-preview")).PreviewFlowEditor,
              }),
            },
            {
              path: "profil",
              lazy: async () => ({
                Component: (await import("./pages/dev-preview")).PreviewProfile,
              }),
            },
            {
              path: "talepler",
              lazy: async () => ({ Component: (await import("./pages/requests")).RequestsPage }),
            },
            {
              path: "zimmet",
              lazy: async () => ({ Component: (await import("./pages/assets-page")).AssetsPage }),
            },
            {
              path: "evrak",
              lazy: async () => ({ Component: (await import("./pages/library-page")).LibraryPage }),
            },
            {
              path: "evrak/yeni",
              lazy: async () => ({
                Component: (await import("./pages/document-publish-page")).DocumentPublishPage,
              }),
            },
            {
              path: "evrak/:documentId/surum",
              lazy: async () => ({
                Component: (await import("./pages/document-publish-page")).DocumentPublishPage,
              }),
            },
            {
              path: "duyurular",
              lazy: async () => ({
                Component: (await import("./pages/announcements-page")).AnnouncementsPage,
              }),
            },
            {
              path: "veri-kopyasi",
              lazy: async () => ({
                Component: (await import("./pages/data-export-page")).DataExportPage,
              }),
            },
            {
              path: "bilesenler",
              lazy: async () => ({
                Component: (await import("./pages/dev-preview")).PreviewComponents,
              }),
            },
          ],
        },
      ]
    : []),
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
