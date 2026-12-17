import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { appRoutes } from "./router";

beforeEach(() => vi.spyOn(window, "scrollTo").mockImplementation(() => undefined));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it.each(["/workspaces/example/admin", "/parent/today", "/settings", "/invitations/accept"])(
  "keeps %s behind sign-in",
  async (entry) => {
    const router = createMemoryRouter(appRoutes, { initialEntries: [entry] });
    render(<RouterProvider router={router} />);
    await screen.findByRole("heading", { name: "Sign in" });
    expect(router.state.location.pathname).toBe("/sign-in");
    router.dispose();
  },
);
it("excludes the showcase route in production", async () => {
  vi.stubEnv("DEV", false);
  vi.resetModules();
  const { appRoutes: prod } = await import("./router");
  const router = createMemoryRouter(prod, { initialEntries: ["/__dev/design-system"] });
  render(<RouterProvider router={router} />);
  await screen.findByRole("heading", { name: "Page not found" });
  router.dispose();
});
