# Q-One Desktop — Project & Part Tree

[← Back to Q-One Documentation](../README.md) · [Repository README](../../../README.md)

The **Project** module is the foundation of every Q-One Desktop workspace. It manages your `.qone` project archive, security and locking, and the **Part Tree (Assembly BOM)** that organizes parts and their 2D engineering drawings.

---

## 1. `.qone` Project File Structure & Persistence

Every Q-One project is stored as a single, portable **`.qone`** file—a self-contained ZIP archive that bundles your engineering metadata alongside all attached drawings and figures.

### Inside a `.qone` Archive

| Entry | Contents |
| --- | --- |
| `project.json` | Structured project metadata: `parts`, `drawings`, `dimensions`, `pointGroups`, `measurements`, `metrologyDesigns`, `assets`, and `workspaceState` (so reopening restores your active module, part, drawing, zoom, and scroll position). |
| `drawings/` | Embedded PDF engineering drawing files attached to parts. |
| `assets/` | Embedded image assets (`PNG`, `JPEG`, `WebP`, `GIF`) imported or pasted into Metrology Design (MTD) figures. |

### Saving & Real-Time Auto-Save

- **Atomic Writes**: Saving writes to a temporary file and atomically replaces the target `.qone` archive so a crash or power loss cannot corrupt an existing file.
- **Real-Time Auto-Save**: Enabled by default in **File > Preferences… > Saving**. When enabled on an already-saved `.qone` file, edits are persisted automatically in real time.
- **Initial Save**: Brand-new unsaved projects require an initial **File > Save** (`⌘/Ctrl+S`) or **File > Save As…** to choose a `.qone` path on disk.

### Single-Writer Lock Protection

To prevent silent overwrites when the same `.qone` file is opened in two Q-One windows or across a synced folder:

- Opening a `.qone` file acquires an exclusive lock recording the user, computer, process ID, and timestamp.
- If another process holds the lock, Q-One shows the **Project File Is Locked** dialog with the holder's details.
- You can cancel or choose **Force Unlock & Open** to take over the lock (if the previous process is still running, its next save will be blocked and it must use **Save As…**).

### Optional Archive Encryption

You can password-protect sensitive `.qone` archives using **Argon2id** key derivation and **XChaCha20-Poly1305** authenticated encryption:

1. Open **File > Project Password…**.
2. Choose **Set Password**, **Change Password**, or **Remove Password**.
3. Encrypted `.qone` files display an **Encrypted** badge and prompt for the password whenever opened.

### Local Preferences vs. Project Data

Q-One strictly separates **user preferences** from **project data**:

- **Project Data (`.qone`)**: Parts, drawings, annotations, metrology designs, measurement datasets, and workspace view state.
- **User Preferences (`~/.config/qone/settings.json`)**: Interface language (`Auto` or explicit locale), Auto-Save toggle, Drawings list sort mode, PDF Display defaults (Light/Dark theme, line weight, high contrast, grid overlay), UI Zoom (`50%–200%`, `⌘/Ctrl + / - / 0`), MCP Server configuration, and Update Channel (`Stable` vs `Pre-release`).

### Opening & Remote Collaboration

- **Open Local Project**: Use **File > Open Project…** or drag and drop a `.qone` file directly onto the Q-One window.
- **Remote Server Projects**: Use **File > Q-One Server Manager** to connect to a self-hosted **Q-One Server** over end-to-end encrypted (`E2EE`) transport, collaborate with team members with part-level access control, and optionally **Export Offline `.qone`** copies.

---

## 2. Part Tree (Assembly BOM)

The **Project** canvas lets you build a visual **Assembly BOM** hierarchy where each node represents a part or sub-assembly.

### Creating & Editing Parts

1. On an empty project, click **Add First Part** (or click **Add Part** in the top toolbar).
2. **Edit In-Place**: Double-click any part card or click **Edit** to configure:
   - **Part Name** (e.g., `Metal C-Cover`)
   - **Part Number** (e.g., `M1292339`)
   - **Revision** (e.g., `Rev B`)
   - **Notes** (material, process, supplier notes)
   - **Drawings**: Click **Attach PDF** to attach one or more 2D PDF drawings directly to the part, click **Open in Drawing** to jump straight to a drawing, or remove a drawing.
3. Click **Done** to finish editing the card.

### Building Parent–Child Hierarchies

Every part card has a **left port** (parent connection) and a **right port** (sub-part connection):

- **Attach a Sub-Part**: Drag a wire from a parent card's **right port** onto another part card to make the target a sub-part.
- **Reparent or Promote to Root**: Drag a child card's **left port** onto a different parent card, or drop it onto empty canvas space to detach and promote it to a **Root Part**. You can also click **Unlink** on the card or click the connection wire to disconnect.
- **Deleting a Parent Part**: Deleting a part removes that part (and its attached drawings/dimensions after confirmation), while its direct child parts are **detached and promoted to Root Parts**—they are not deleted.

### Canvas Navigation

- Use the bottom-right controls to **Zoom Out**, **Zoom In**, or **Fit** the entire BOM tree into the viewport.
- Drag empty canvas space to pan around large assemblies.

### Activating Parts & Multi-Window Workflows

Modules such as **Drawing**, **Annotations**, **Metrology (MTD)**, and **Measurement** operate on the currently **Active** part:

- **Activate in This Window**: Click **Activate** on a part card to load that part across the main window's modules.
- **Activate in New Window / Focus Part Window**: From the card's activation options, open a part in its own independent window so you can inspect or edit multiple parts side by side.
- **Detachable Modules & Tabs**: For local projects, you can also open individual modules or tabs in separate windows (**Open in Separate Window** / **Dock Back to Main Window**); all edits synchronize live with the main project window.

---

**Next**: [Drawing & Annotations →](./drawing.md)
