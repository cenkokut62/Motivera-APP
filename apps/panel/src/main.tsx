import { LegalTextsPage } from "./pages/legal-texts";
import { LeaveCalendarPage } from "./pages/leave-calendar-page";
import { ApprovalsPage } from "./pages/approvals";
import { FlowEditorPage } from "./pages/flow-editor/flow-editor";
import { FlowsPage } from "./pages/flow-editor/flows";
import { RequestsPage } from "./pages/requests";
import { CalendarsPage } from "./pages/calendars";
import { PoliciesPage } from "./pages/policies";
import { ProfilePage } from "./pages/profile";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Navigate, RouterProvider, createBrowserRouter } from "react-router";
import { App } from "./App";
import { BillingPage } from "./pages/billing";
import { EmployeeCardPage } from "./pages/employee-card";
import { ConfirmEmailPage, ResetPasswordPage } from "./pages/email-link";
import { EmployeesPage } from "./pages/employees";
import { ForgotPasswordPage } from "./pages/forgot-password";
import { LoginPage } from "./pages/login";
import { OrganizationPage } from "./pages/organization";
import { RolesPage } from "./pages/roles";
import { PanelLayout, TenantHome } from "./pages/tenant-home";
import "./index.css";

// Slugless /dogrula and /sifre-yenile catch e-mail links whose redirect fell back to the site URL.
const router = createBrowserRouter([
  { path: "/", element: <App /> },
  { path: "/dogrula", element: <ConfirmEmailPage /> },
  { path: "/sifre-yenile", element: <ResetPasswordPage /> },
  {
    path: "/:slug",
    element: <PanelLayout />,
    children: [
      { index: true, element: <TenantHome /> },
      { path: "roller", element: <RolesPage /> },
      { path: "personel", element: <EmployeesPage /> },
      { path: "personel/yeni", element: <EmployeeCardPage /> },
      { path: "personel/:employeeId", element: <EmployeeCardPage /> },
      { path: "organizasyon", element: <OrganizationPage /> },
      { path: "abonelik", element: <BillingPage /> },
      { path: "profil", element: <ProfilePage /> },
      { path: "yasal-metinler", element: <LegalTextsPage /> },
      { path: "yonetmelikler", element: <PoliciesPage /> },
      { path: "takvim", element: <CalendarsPage /> },
      { path: "onaylar", element: <ApprovalsPage /> },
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
        path: "zimmet",
        lazy: async () => ({ Component: (await import("./pages/assets-page")).AssetsPage }),
      },
      { path: "izin-takvimi", element: <LeaveCalendarPage /> },
      { path: "talepler", element: <RequestsPage /> },
      { path: "akislar", element: <FlowsPage /> },
      { path: "akislar/:flowId", element: <FlowEditorPage /> },
    ],
  },
  { path: "/:slug/giris", element: <LoginPage /> },
  { path: "/:slug/sifremi-unuttum", element: <ForgotPasswordPage /> },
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

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
