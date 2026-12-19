import { useId, useState } from "react";
import { useSupabaseEnv } from "../db/SupabaseProvider";
import { useToast } from "./ToastProvider";

export default function McpSetupGuide() {
  const { supabaseUrl, supabaseKey } = useSupabaseEnv();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const guideId = useId();
  const config = JSON.stringify(
    {
      mcpServers: {
        folio: {
          type: "stdio",
          command: "node",
          args: ["/absolute/path/to/folio-mcp.cjs"],
          env: {
            FOLIO_SUPABASE_URL: supabaseUrl,
            FOLIO_SUPABASE_ANON_KEY: supabaseKey,
            FOLIO_TOKEN: "${FOLIO_TOKEN}",
          },
        },
      },
    },
    null,
    2
  );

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
        <h3>Connect Folio to VS Code Copilot</h3>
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
            shell and launch VS Code from that shell. Keep the token itself
            out of the config file.
          </li>
          <li>
            Add the <code>folio</code> entry below to{" "}
            <code>~/.copilot/mcp-config.json</code> or a workspace-root{" "}
            <code>.mcp.json</code>. Use the full path to your server file in{" "}
            <code>args</code>.
          </li>
          <li>
            Fully quit and reopen VS Code. In Copilot Chat, ask{" "}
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
