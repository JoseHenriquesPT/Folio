import { useId, useState } from "react";
import { useSupabaseEnv } from "../db/SupabaseProvider";
import { useToast } from "./ToastProvider";

export default function McpSetupGuide() {
  const { supabaseUrl, supabaseKey } = useSupabaseEnv();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [useCodex, setUseCodex] = useState(true);
  const guideId = useId();
  const serverPath = "/absolute/path/to/folio-mcp.cjs";
  const publicEnv = {
    FOLIO_SUPABASE_URL: supabaseUrl,
    FOLIO_SUPABASE_ANON_KEY: supabaseKey,
  };
  const codexConfig = [
    "[mcp_servers.folio]",
    'command = "node"',
    `args = [${JSON.stringify(serverPath)}]`,
    'env_vars = ["FOLIO_TOKEN"]',
    "",
    "[mcp_servers.folio.env]",
    ...Object.entries(publicEnv).map(
      ([name, value]) => `${name} = ${JSON.stringify(value)}`
    ),
  ].join("\n");
  const copilotConfig = JSON.stringify(
    {
      mcpServers: {
        folio: {
          type: "stdio",
          command: "node",
          args: [serverPath],
          env: {
            ...publicEnv,
            FOLIO_TOKEN: "${FOLIO_TOKEN}",
          },
        },
      },
    },
    null,
    2
  );
  const config = useCodex ? codexConfig : copilotConfig;

  async function copyConfig() {
    try {
      await navigator.clipboard.writeText(config);
      toast.push("MCP configuration copied.", "success");
    } catch {
      toast.push("Select the configuration below and copy it manually.", "error");
    }
  }

  return (
    <>
      <div className="external-access-heading">
        <h2 id="external-access-title">External access</h2>
        <button
          type="button"
          className="icon-button mcp-guide-toggle"
          aria-label="MCP connection guide"
          aria-expanded={open}
          aria-controls={guideId}
          onClick={() => setOpen(!open)}
        >
          <span aria-hidden="true">ⓘ</span>
        </button>
      </div>
      <div id={guideId} className="mcp-guide" hidden={!open}>
        <h3>Connect Folio to an MCP client</h3>
        <label className="mcp-guide-client">
          Client
          <select
            value={useCodex ? "codex" : "copilot"}
            onChange={(event) => setUseCodex(event.target.value === "codex")}
          >
            <option value="codex">Codex</option>
            <option value="copilot">VS Code Copilot</option>
          </select>
        </label>
        <ol>
          <li>
            Install <strong>Node.js 20 or newer</strong>. With the Folio repo
            dependencies installed, run <code>npm run build:mcp</code> to create{" "}
            <code>mcp/dist/folio-mcp.cjs</code>. You can also copy that file
            from a device where it was built.
          </li>
          <li>
            Select <strong>New token</strong> below and choose{" "}
            <strong>Read only</strong> for search and reading. Copy the token
            when it appears. On Windows, add <code>FOLIO_TOKEN</code> in your
            user Environment Variables. On macOS or Linux, export it in your
            shell and launch your client from that shell. Keep the token itself
            out of the config file.
          </li>
          <li>
            {useCodex ? (
              <>
                Add the snippet below to <code>~/.codex/config.toml</code>.
                Replace any existing <code>mcp_servers.folio</code> entry.
              </>
            ) : (
              <>
                Add the <code>folio</code> entry below to{" "}
                <code>~/.copilot/mcp-config.json</code> or a workspace-root{" "}
                <code>.mcp.json</code>.
              </>
            )}{" "}
            Use the full path to your server file in <code>args</code>.
            On Windows, use forward slashes in the path.
          </li>
          <li>
            Fully quit and reopen {useCodex ? "Codex" : "VS Code"}. In a new chat, ask{" "}
            <strong>“Use Folio to list my notebooks.”</strong> Check that{" "}
            <strong>Last used</strong> updates in the token list.
          </li>
        </ol>
        <button
          type="button"
          className="button small"
          onClick={() => void copyConfig()}
        >
          Copy MCP config
        </button>
        <pre>
          <code>{config}</code>
        </pre>
      </div>
    </>
  );
}
