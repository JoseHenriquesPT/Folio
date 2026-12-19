import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import McpSetupGuide from "./McpSetupGuide";
import { ToastProvider } from "./ToastProvider";

vi.mock("../db/SupabaseProvider", () => ({
  useSupabaseEnv: () => ({
    supabaseUrl: "https://example.supabase.co",
    supabaseKey: "sb_publishable_example",
  }),
}));

afterEach(() => vi.unstubAllGlobals());

it("opens and closes the guide and copies config with a token reference", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });

  render(
    <ToastProvider>
      <McpSetupGuide />
    </ToastProvider>
  );
  const toggle = screen.getByRole("button", { name: "MCP connection guide" });
  const copyButton = { name: "Copy MCP config" };
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", copyButton)).toBeNull();

  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByRole("button", copyButton));

  expect((await screen.findByRole("status")).textContent).toBe(
    "MCP configuration copied."
  );
  expect(writeText.mock.calls[0][0]).toBe(
    [
      "[mcp_servers.folio]",
      'command = "node"',
      'args = ["/absolute/path/to/folio-mcp.cjs"]',
      'env_vars = ["FOLIO_TOKEN"]',
      "",
      "[mcp_servers.folio.env]",
      'FOLIO_SUPABASE_URL = "https://example.supabase.co"',
      'FOLIO_SUPABASE_ANON_KEY = "sb_publishable_example"',
    ].join("\n")
  );
  expect(screen.getByText("~/.codex/config.toml")).toBeTruthy();

  fireEvent.change(screen.getByRole("combobox", { name: "Client" }), {
    target: { value: "copilot" },
  });
  fireEvent.click(screen.getByRole("button", copyButton));
  expect(JSON.parse(writeText.mock.calls[1][0])).toEqual({
    mcpServers: {
      folio: {
        type: "stdio",
        command: "node",
        args: ["/absolute/path/to/folio-mcp.cjs"],
        env: {
          FOLIO_SUPABASE_URL: "https://example.supabase.co",
          FOLIO_SUPABASE_ANON_KEY: "sb_publishable_example",
          FOLIO_TOKEN: "${FOLIO_TOKEN}",
        },
      },
    },
  });

  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", copyButton)).toBeNull();
});
