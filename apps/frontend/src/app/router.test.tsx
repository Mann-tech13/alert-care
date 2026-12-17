import { cleanup, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { appRoutes } from "./router";
import { createQueryClient } from "./query";

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 401 })),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
function mount(routes: typeof appRoutes, entry: string) {
  const router = createMemoryRouter(routes, { initialEntries: [entry] });
  const client = createQueryClient();
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
it.each(["/workspaces/example/admin", "/parent/today", "/settings", "/invitations/accept"])(
  "keeps %s behind sign-in",
  async (entry) => {
    const router = mount(appRoutes, entry);
    await screen.findByRole("heading", { name: "Sign in" });
    expect(router.state.location.pathname).toBe("/sign-in");
    router.dispose();
  },
);
it("excludes the showcase route in production", async () => {
  vi.stubEnv("DEV", false);
  vi.resetModules();
  const { appRoutes: prod } = await import("./router");
  const router = mount(prod, "/__dev/design-system");
  await screen.findByRole("heading", { name: "Page not found" });
  router.dispose();
});
