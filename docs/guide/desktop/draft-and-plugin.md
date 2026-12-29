# Q-One Desktop — Draft Drawings & Q-One-Plugin

[← Back to Q-One Documentation](../README.md)

**Draft Drawings** provide an isolated staging workspace inside your `.qone` project where engineers and AI CAD assistants can iterate on parametric source files, 3D `.step` models, and 2D `.pdf`/`.dxf` drawings without altering released **Official** drawings, `Latest` designations, or downstream **Annotsets**, **MTD**, and **Measurement** datasets.

Paired with **Q-One-Plugin** (`https://github.com/ashton2914/Q-One-Plugin`), **Claude Code**, **Antigravity**, **GitHub Copilot**, and **OpenAI Codex** can generate, validate, and push parametric 3D/2D designs straight into Q-One Desktop over its built-in **MCP** server.

---

## 1. Draft Drawing Lifecycle in Q-One Desktop

Every drawing version in the **Drawings** sidebar has a status of either **Official** or **Draft** (marked with an amber `DRAFT` badge in the sidebar and window breadcrumb).

### Creating a Blank Draft

1. Open the **Drawings** sidebar in the **Drawing** module and select the active part.
2. Open the **`+`** menu and choose **New Draft Drawing**.
3. Q-One creates a blank Draft (`Draft A`, `Draft B`, …) and displays the **Blank Draft 2D Workspace** / **Blank Draft 3D Workspace** card showing:
   - **Draft ID** (with a one-click copy button so you can target a specific draft from an AI prompt)
   - **MCP Endpoint** status indicator (`127.0.0.1:47891/mcp`)
   - Manual **Attach 2D PDF** / **Attach 3D Model** buttons if you want to upload files directly.

### Cloning an Official Drawing to a Draft

To iterate on an existing released drawing without touching the official baseline:

1. In the **Drawings** sidebar, open the `⋯` menu on an **Official** drawing version.
2. Choose **Create Draft Copy**.
3. Q-One clones the 2D PDF, 3D model attachment, and any existing parametric draft workspace into a new editable `DRAFT` entry while stripping all annotsets so the Official revision remains untouched.

### Draft Guardrails

While a drawing is in **Draft** status:

- **No Annotsets**: Annotset creation and pasting are disabled (`Draft — promote to Official to create Annotsets`).
- **Never `Latest`**: Drafts never alter the part's `Latest` Official drawing pointer.
- **Downstream Isolation**: **Metrology Design (MTD)** and **Measurement** datasets only bind to locked Annotsets on Official drawings.
- **Live Sync**: Whenever an external client updates a Draft's 3D model, 2D PDF, or source files via MCP, Q-One Desktop reloads the 2D/3D viewports automatically.

### Promoting a Draft to Official

When the design is ready for ballooning and inspection:

1. Ensure the Draft has a **2D PDF** attached with at least one page (`pageCount >= 1`). (3D-only or blank drafts cannot be promoted until a 2D PDF is attached.)
2. Open the Draft's `⋯` menu in the **Drawings** sidebar and choose **Promote to Official...**.
3. Confirm **Promote Draft to Official**.

Promotion is **one-way**:

- The drawing's status changes from `Draft` to `Official`.
- Its `draftWorkspace` (parametric sources and build metadata) is frozen as **read-only** for traceability.
- Q-One initializes **`Annotset 1`** so you can immediately begin ballooning and annotation review.

---

## 2. Enabling Q-One Desktop Built-In MCP

Q-One Desktop embeds a local Streamable HTTP **Model Context Protocol (MCP)** listener so companion tools can inspect open projects and push Draft updates in real time.

1. Open **File > Preferences… > MCP** to view the **MCP Server** panel.
2. Ensure **Enable MCP Server** is toggled on. By default, Q-One listens on:
   - **Listen Host**: `127.0.0.1`
   - **Port**: `47891`
   - **Endpoint URL**: `http://127.0.0.1:47891/mcp`
3. *(Optional)* Set an **Access Key** (click **Generate** or enter your own secret). When configured, clients must pass `Authorization: Bearer <key>` or `X-API-Key: <key>`. Setting an Access Key is strongly recommended before binding to any non-loopback host.
4. If you change the host, port, or Access Key, click **Apply & Restart** to restart the listener immediately.
5. Check the top-right status badge (`Running` in emerald) and use **Copy URL** or **Copy Config** if needed.

### Draft MCP Capabilities Exposed by Q-One Desktop

- **Discovery**: `list_open_projects`, `list_drafts`, `get_draft_workspace`
- **Draft Creation & Sources**: `create_draft_drawing`, `read_draft_source`, `write_draft_source`, `delete_draft_source`
- **Artifact Updates**: `update_draft_model3d` (`.step`/`.stp`/`.iges`/`.igs`/`.brep`/`.stl`/`.obj`/`.glb`/`.gltf`/`.3mf`), `update_draft_drawing2d` (`.pdf` + optional `.dxf`)
- **Viewport Verification**: `capture_draft_viewport` (`3d` or `2d` PNG snapshot)

---

## 3. Installing & Verifying `Q-One-Plugin`

[**Q-One-Plugin**](https://github.com/ashton2914/Q-One-Plugin) is an MIT-licensed companion stdio MCP server (`qone-plugin`), engineering adapter suite, and single-source skill pack for Q-One Desktop Draft Drawings. It provides open-source MCAD (`Build123d`, `CadQuery`, `FreeCAD`, `OpenSCAD`, `ezdxf`), parametric COTS hardware, read-only B-Rep SQLite inspection (`qone_query_model_db`), neutral STEP checking (`qone_check_step`), and optional commercial MCAD/ECAD/CAE adapters.

### Prerequisites

- **Q-One Desktop** running with **Enable MCP Server** turned on (`http://127.0.0.1:47891/mcp`).
- **`uv` / `uvx`** installed (`https://docs.astral.sh/uv/`).
- **Python 3** (`python3` or `python`) for the automated installer's JSON/TOML merging.

By default, all four supported clients run the server directly via `uvx`:

```bash
uvx --from git+https://github.com/ashton2914/Q-One-Plugin qone-plugin
```

### Automated Installer (Recommended)

Clone the repository and run the cross-platform installer:

```bash
git clone https://github.com/ashton2914/Q-One-Plugin.git
cd Q-One-Plugin
```

Preview planned file changes without writing anything:

```bash
# macOS / Linux
./scripts/install.sh --client all --dry-run
```

```powershell
# Windows PowerShell
.\scripts\install.ps1 -Client all -DryRun
```

Install for all four clients (or pick a single client):

```bash
# macOS / Linux
./scripts/install.sh --client all
./scripts/install.sh --client claude
./scripts/install.sh --client antigravity
./scripts/install.sh --client copilot --project-dir /path/to/your/repo
./scripts/install.sh --client codex
```

```powershell
# Windows PowerShell
.\scripts\install.ps1 -Client all
.\scripts\install.ps1 -Client claude
.\scripts\install.ps1 -Client antigravity
.\scripts\install.ps1 -Client copilot -ProjectDir C:\path\to\your\repo
.\scripts\install.ps1 -Client codex
```

Pass `--local` (`-Local` in PowerShell) to point client configs at your local checkout (`uv --directory /path/to/Q-One-Plugin run qone-plugin`) instead of `uvx --from git+...`.

---

### Client-Specific Configuration

#### 1. Claude Code

- **Installer flag**: `--client claude` (`-Client claude`)
- **Installed paths**:
  - Plugin & MCP manifest: `~/.claude/plugins/qone-plugin/.claude-plugin/plugin.json` and `~/.claude/plugins/qone-plugin/.mcp.json`
  - Skills: `~/.claude/skills/` (and `~/.claude/plugins/qone-plugin/skills/`)
- **Manual `.mcp.json` entry**:

```json
{
  "mcpServers": {
    "qone-plugin": {
      "command": "uvx",
      "args": [
        "--from",
        "git+https://github.com/ashton2914/Q-One-Plugin",
        "qone-plugin"
      ],
      "env": {
        "QONE_MCP_URL": "http://127.0.0.1:47891/mcp"
      }
    }
  }
}
```

#### 2. Antigravity

- **Installer flag**: `--client antigravity` (`-Client antigravity`)
- **Installed plugin bundle**: `~/.gemini/config/plugins/qone-plugin/` (`plugin.json`, `mcp_config.json`, `README.md`, and `skills/`)
- **Manual `~/.gemini/config/plugins/qone-plugin/mcp_config.json` entry**:

```json
{
  "mcpServers": {
    "qone-plugin": {
      "command": "uvx",
      "args": [
        "--from",
        "git+https://github.com/ashton2914/Q-One-Plugin",
        "qone-plugin"
      ],
      "env": {
        "QONE_MCP_URL": "http://127.0.0.1:47891/mcp"
      }
    }
  }
}
```

#### 3. GitHub Copilot

- **Installer flag**: `--client copilot --project-dir /path/to/your/repo` (`-Client copilot -ProjectDir ...`)
- **Installed paths** (workspace-scoped):
  - MCP config: `<project>/.vscode/mcp.json`
  - Workspace instructions: `<project>/.github/copilot-instructions.md`
  - Skills: `<project>/.github/skills/`
- **Manual `<project>/.vscode/mcp.json` entry** (note VS Code / Copilot uses `"servers"` and `"type": "stdio"`):

```json
{
  "servers": {
    "qone-plugin": {
      "type": "stdio",
      "command": "uvx",
      "args": [
        "--from",
        "git+https://github.com/ashton2914/Q-One-Plugin",
        "qone-plugin"
      ],
      "env": {
        "QONE_MCP_URL": "http://127.0.0.1:47891/mcp"
      }
    }
  }
}
```

#### 4. OpenAI Codex

- **Installer flag**: `--client codex` (`-Client codex`)
- **Installed paths**:
  - MCP config: `~/.codex/config.toml`
  - Skills: `~/.codex/skills/`
- **Manual `~/.codex/config.toml` entry**:

```toml
[mcp_servers.qone-plugin]
command = "uvx"
args = ["--from", "git+https://github.com/ashton2914/Q-One-Plugin", "qone-plugin"]

[mcp_servers.qone-plugin.env]
QONE_MCP_URL = "http://127.0.0.1:47891/mcp"
```

---

### Offline / Corporate Network Zero-Dependency Mode (`--local`)

`Q-One-Plugin` has **zero mandatory third-party PyPI runtime dependencies** — its stdio MCP server and Q-One HTTP bridge run purely on the Python (>= 3.10) standard library. In restricted enterprise networks where `files.pythonhosted.org` is blocked, clone the repository once and pass `--local` (`-Local` on Windows), or replace `uvx` with:

```json
{
  "command": "python3",
  "args": ["-m", "qone_plugin.server"],
  "env": {
    "PYTHONPATH": "/ABSOLUTE/PATH/TO/Q-One-Plugin/src",
    "QONE_MCP_URL": "http://127.0.0.1:47891/mcp"
  }
}
```

Or in `~/.codex/config.toml` for OpenAI Codex:

```toml
[mcp_servers.qone-plugin]
command = "uv"
args = ["--directory", "/ABSOLUTE/PATH/TO/Q-One-Plugin", "run", "qone-plugin"]

[mcp_servers.qone-plugin.env]
QONE_MCP_URL = "http://127.0.0.1:47891/mcp"
```

If you set an **Access Key** in Q-One Desktop (**File > Preferences… > MCP**), either add `"QONE_MCP_API_KEY": "<your-key>"` to the MCP server `env` block or store it in your OS keyring under service `qone-plugin`, key `QONE_MCP_API_KEY`.

Optional environment variables:

- `QONE_MCP_URL` — Override the Q-One Desktop MCP URL (default: `http://127.0.0.1:47891/mcp`).
- `QONE_COTS_LIBRARY_DIR` — Local directory of `.step`/`.stp` hardware models for `cots_generate_or_fetch`.
- `QONE_COMMERCIAL_MCAD_URL`, `QONE_ECAD_BRIDGE_URL`, `QONE_CAE_BRIDGE_URL` — Optional bridge endpoints for external commercial MCAD, ECAD, and CAE suites.

### Verifying the Connection

1. Open a `.qone` project in **Q-One Desktop** and create a Draft drawing (or open an existing one).
2. Restart or reload MCP servers in your AI client so it picks up `qone-plugin` and the six installed skills (`qone-draft-authoring`, `qone-mcad-opensource`, `qone-cots`, `qone-mcad-commercial`, `qone-ecad`, `qone-simulation`).
3. Ask your AI client to run `qone_status()` and `qone_discover_capabilities()`, then list your open Q-One Desktop projects and drafts.
4. Once your client confirms `Q-One Desktop` is reachable, prompt it to author a parametric part, validate the `.step` output with `qone_check_step`, push the 3D model and 2D PDF to your Draft ID, and inspect the live viewport render.

---

**Previous**: [← Drawing & Annotations](./drawing.md) · **Next**: [Metrology Design (MTD) →](./metrology.md)
