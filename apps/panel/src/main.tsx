import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Navigate, RouterProvider, createBrowserRouter } from "react-router";
import { App } from "./App";
import { ConfirmEmailPage, ResetPasswordPage } from "./pages/email-link";
import { ForgotPasswordPage } from "./pages/forgot-password";
import { LoginPage } from "./pages/login";
import { TenantHome } from "./pages/tenant-home";
import "./index.css";

// Slugless /dogrula and /sifre-yenile catch e-mail links whose redirect fell back to the site URL.
const router = createBrowserRouter([
  { path: "/", element: <App /> },
  { path: "/dogrula", element: <ConfirmEmailPage /> },
  { path: "/sifre-yenile", element: <ResetPasswordPage /> },
  { path: "/:slug", element: <TenantHome /> },
  { path: "/:slug/giris", element: <LoginPage /> },
  { path: "/:slug/sifremi-unuttum", element: <ForgotPasswordPage /> },
  { path: "/:slug/dogrula", element: <ConfirmEmailPage /> },
  { path: "/:slug/sifre-yenile", element: <ResetPasswordPage /> },
  { path: "*", element: <Navigate to="/" replace /> },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
