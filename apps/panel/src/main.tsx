import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Navigate, RouterProvider, createBrowserRouter } from "react-router";
import { App } from "./App";
import { BillingPage } from "./pages/billing";
import { EmployeeCardPage } from "./pages/employee-card";
import {
  AcceptInvitePage,
  JoinTenantPage,
  ConfirmEmailPage,
  ResetPasswordPage,
} from "./pages/email-link";
import { EmployeesPage } from "./pages/employees";
import { ForgotPasswordPage } from "./pages/forgot-password";
import { LoginPage } from "./pages/login";
import { MembersPage } from "./pages/members";
import { OrganizationPage } from "./pages/organization";
import { RolesPage } from "./pages/roles";
import { PanelLayout, TenantHome } from "./pages/tenant-home";
import "./index.css";

// Slugless /dogrula, /sifre-yenile and /davet catch e-mail links whose redirect fell back to the site URL.
const router = createBrowserRouter([
  { path: "/", element: <App /> },
  { path: "/dogrula", element: <ConfirmEmailPage /> },
  { path: "/sifre-yenile", element: <ResetPasswordPage /> },
  { path: "/davet", element: <AcceptInvitePage /> },
  {
    path: "/:slug",
    element: <PanelLayout />,
    children: [
      { index: true, element: <TenantHome /> },
      { path: "yetkililer", element: <MembersPage /> },
      { path: "roller", element: <RolesPage /> },
      { path: "personel", element: <EmployeesPage /> },
      { path: "personel/yeni", element: <EmployeeCardPage /> },
      { path: "personel/:employeeId", element: <EmployeeCardPage /> },
      { path: "organizasyon", element: <OrganizationPage /> },
      { path: "abonelik", element: <BillingPage /> },
    ],
  },
  { path: "/:slug/giris", element: <LoginPage /> },
  { path: "/:slug/sifremi-unuttum", element: <ForgotPasswordPage /> },
  { path: "/:slug/dogrula", element: <ConfirmEmailPage /> },
  { path: "/:slug/sifre-yenile", element: <ResetPasswordPage /> },
  { path: "/:slug/davet", element: <AcceptInvitePage /> },
  { path: "/:slug/katil", element: <JoinTenantPage /> },
  // Dev-only design preview with sample data; the branch is dropped from production builds.
  ...(import.meta.env.DEV
    ? [
        {
          path: "/_onizleme",
          lazy: async () => ({ Component: (await import("./pages/dev-preview")).PreviewLayout }),
          children: [
            { index: true, element: <TenantHome /> },
            {
              path: "yetkililer",
              lazy: async () => ({
                Component: (await import("./pages/dev-preview")).PreviewMembers,
              }),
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
