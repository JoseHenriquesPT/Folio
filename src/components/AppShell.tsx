import { useEffect, useMemo, useState } from "react";
import {
  Link,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useSession } from "../auth/session";
import type { NotebookRow } from "../db/database.types";
import { reorderNotebooks } from "../db/notebooks";
import { useSupabase } from "../db/SupabaseProvider";
import { useContextMenuSuppress } from "../hooks/useContextMenuSuppress";
import { useLastLocation } from "../hooks/useLastLocation";
import { useNotebookCollapse } from "../hooks/useNotebookCollapse";
import type { ActionAnchor } from "../lib/actionMenu";
import { toMessage } from "../lib/errors";
import {
  buildNotebookTree,
  notebookOrderMatches,
  visibleNotebookRows,
  type NotebookDropPlan,
} from "../lib/notebooks";
import {
  notebookMenuItems,
  type NotebookMenuAction,
} from "../lib/notebookMenu";
import { newNoteSearch } from "../lib/notesRoute";
import { useTheme } from "../lib/theme";
import { displayName, initials } from "../lib/user";
import ActionMenu from "./ActionMenu";
import Brand from "./Brand";
import { useCommandPalette } from "./CommandPaletteProvider";
import NavIcon, { type NavIconName } from "./NavIcon";
import NotebookDialog, { type NotebookDialogRequest } from "./NotebookDialog";
import NotebookTree from "./NotebookTree";
import { notebookBadges } from "../lib/notebookShares";
import { SidebarDrawerContext } from "./SidebarDrawerContext";
import TagDialog from "./TagDialog";
import ThemeMenu from "./ThemeMenu";
import { useToast } from "./ToastProvider";
import { useWorkspace } from "./WorkspaceProvider";

interface NavItem {
  to: string;
  label: string;
  icon: NavIconName;
  active: boolean;
}

export default function AppShell() {
  const session = useSession();
  const client = useSupabase();
  const navigate = useNavigate();
  const location = useLocation();
  const {
    notebooks,
    notebookShares,
    sharedOwnerNames,
    tags,
    loading,
    refreshNotebooks,
  } = useWorkspace();
  const { collapsed, toggle: toggleCollapsed } = useNotebookCollapse();
  useLastLocation(session.user.id);
  const toast = useToast();
  const { open: openPalette } = useCommandPalette();
  const { mode, palette, setMode, setPalette } = useTheme();
  const [signingOut, setSigningOut] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notebookDialog, setNotebookDialog] = useState<NotebookDialogRequest | null>(null);
  const closeNotebookDialog = () => setNotebookDialog(null);
  const [tagDialogOpen, setTagDialogOpen] = useState(false);
  const [movingNotebook, setMovingNotebook] = useState(false);
  const [notebookMenu, setNotebookMenu] = useState<{
    notebook: NotebookRow;
    anchor: ActionAnchor;
  } | null>(null);
  const notebookMenuRequest = useMemo(() => notebookMenu && ({
    label: notebookMenu.notebook.name,
    anchor: notebookMenu.anchor,
    items: notebookMenuItems(notebookMenu.notebook, session.user.id),
  }), [notebookMenu, session.user.id]);

  const name = displayName(session);
  const email = session.user.email ?? "";
  const showEmail = email.length > 0 && email !== name;

  const params = new URLSearchParams(location.search);
  const viewParam = params.get("view");
  const notebookParam = params.get("notebook");
  const tagParam = params.get("tag");
  const isNoteRoute = location.pathname.startsWith("/note/");
  const isListRoute =
    location.pathname === "/" || isNoteRoute;

  const navItems: NavItem[] = [
    {
      to: "/",
      label: "All notes",
      icon: "notes",
      active:
        isListRoute && !viewParam && !notebookParam && !tagParam,
    },
    {
      to: "/?view=pinned",
      label: "Pinned",
      icon: "pinned",
      active: viewParam === "pinned" && isListRoute,
    },
    {
      to: "/shared",
      label: "Shared with me",
      icon: "shared",
      active:
        location.pathname === "/shared" ||
        (isListRoute && viewParam === "shared"),
    },
    {
      to: "/archived",
      label: "Archived",
      icon: "archive",
      active:
        location.pathname === "/archived" ||
        (isListRoute && viewParam === "archived"),
    },
    {
      to: "/trash",
      label: "Trash",
      icon: "trash",
      active:
        location.pathname === "/trash" ||
        (isListRoute && viewParam === "trash"),
    },
  ];

  const notebookRows = visibleNotebookRows(
    buildNotebookTree(notebooks),
    collapsed
  );
  const notebookBadgeMap = notebookBadges(
    notebooks,
    notebookShares,
    session.user.id,
    sharedOwnerNames
  );
  const flushContent = isListRoute ||
    location.pathname === "/shared" ||
    location.pathname === "/archived" ||
    location.pathname === "/trash";

  const drawerValue = useMemo(
    () => ({ open: drawerOpen, setOpen: setDrawerOpen }),
    [drawerOpen]
  );

  useContextMenuSuppress();

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!drawerOpen || notebookMenu || notebookDialog) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen, notebookMenu, notebookDialog]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        navigate({
          pathname: "/note/new",
          search: newNoteSearch(location.search),
        });
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [location.search, navigate]);

  async function signOut() {
    setSigningOut(true);
    try {
      await client.auth.signOut();
    } finally {
      setSigningOut(false);
    }
  }

  function startNewNote() {
    navigate({
      pathname: "/note/new",
      search: newNoteSearch(location.search),
    });
  }

  async function moveNotebook(plan: NotebookDropPlan) {
    if (movingNotebook || notebookOrderMatches(notebooks, plan)) return;

    setMovingNotebook(true);
    try {
      await reorderNotebooks(client, plan.parentId, plan.orderedIds);
      await refreshNotebooks();
      toast.push(`Notebook moved ${plan.label}.`, "success");
    } catch (nextError) {
      toast.push(toMessage(nextError), "error");
    } finally {
      setMovingNotebook(false);
    }
  }

  function handleNotebookAction(action: NotebookMenuAction) {
    const target = notebookMenu?.notebook;
    if (target?.owner_id !== session.user.id) return;
    setDrawerOpen(false);
    setNotebookDialog({ action, target });
  }

  return (
    <div className="shell">
      <header className="mobile-bar">
        <button
          type="button"
          className="icon-button"
          aria-label="Open menu"
          aria-expanded={drawerOpen}
          aria-controls="app-sidebar"
          onClick={() => setDrawerOpen(true)}
        >
          <NavIcon name="menu" />
        </button>
        <Brand />
        <button
          type="button"
          className="icon-button"
          aria-label="Search notes"
          onClick={() => {
            setDrawerOpen(false);
            openPalette();
          }}
        >
          <NavIcon name="search" />
        </button>
      </header>

      {drawerOpen ? (
        <div
          className="drawer-backdrop"
          onMouseDown={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <aside
        id="app-sidebar"
        className={`sidebar${drawerOpen ? " open" : ""}`}
      >
        <div className="sidebar-head">
          <Brand />
          <button
            type="button"
            className="icon-button sidebar-close"
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
          >
            <NavIcon name="close" />
          </button>
        </div>

        <button
          type="button"
          className="button primary new-note-button"
          onClick={startNewNote}
        >
          <NavIcon name="plus" />
          New note
        </button>

        <button
          type="button"
          className="search-trigger"
          onClick={() => {
            setDrawerOpen(false);
            openPalette();
          }}
        >
          <NavIcon name="search" />
          <span>Search notes</span>
          <kbd>Ctrl K</kbd>
        </button>

        <nav className="nav" aria-label="Views">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={`nav-link${item.active ? " active" : ""}`}
              aria-current={item.active ? "page" : undefined}
              aria-label={item.label}
            >
              <NavIcon name={item.icon} />
              <span className="nav-label">{item.label}</span>
            </Link>
          ))}
        </nav>

        <div className="sidebar-section">
          <div className="sidebar-section-head">
            <span>Notebooks</span>
            <button
              type="button"
              className="icon-button"
              aria-label="New notebook"
              title="New notebook"
              onClick={() => {
                setDrawerOpen(false);
                setNotebookDialog({ action: "create", target: null });
              }}
            >
              <NavIcon name="plus" />
            </button>
          </div>

          <div className="sidebar-links">
            {loading && notebooks.length === 0 ? (
              <p className="sidebar-empty">Loading…</p>
            ) : (
              <NotebookTree
                notebooks={notebooks}
                rows={notebookRows}
                activeId={notebookParam}
                menuNotebookId={notebookMenu?.notebook.id}
                collapsed={collapsed}
                currentUserId={session.user.id}
                badges={notebookBadgeMap}
                onToggleCollapse={toggleCollapsed}
                onDrop={(plan) => void moveNotebook(plan)}
                onActions={(notebook, anchor) =>
                  setNotebookMenu({ notebook, anchor })
                }
              />
            )}
          </div>
        </div>

        <div className="sidebar-section">
          <div className="sidebar-section-head">
            <span>Tags</span>
            <button
              type="button"
              className="icon-button"
              aria-label="Manage tags"
              title="Manage tags"
              onClick={() => setTagDialogOpen(true)}
            >
              <NavIcon name="plus" />
            </button>
          </div>

          <div className="sidebar-links">
            {loading && tags.length === 0 ? (
              <p className="sidebar-empty">Loading…</p>
            ) : tags.length === 0 ? (
              <p className="sidebar-empty">No tags yet</p>
            ) : (
              tags.map((tag) => (
                <Link
                  key={tag.id}
                  to={`/?tag=${tag.id}`}
                  className={`sidebar-link${tagParam === tag.id ? " active" : ""}`}
                  aria-current={tagParam === tag.id ? "page" : undefined}
                  data-drop-kind="tag"
                  data-drop-id={tag.id}
                  data-drop-label={tag.name}
                >
                  <NavIcon name="tag" />
                  <span>{tag.name}</span>
                  <span className="sidebar-count">{tag.note_count}</span>
                </Link>
              ))
            )}
          </div>
        </div>

        <div className="sidebar-foot">
          <ThemeMenu
            mode={mode}
            palette={palette}
            onModeChange={setMode}
            onPaletteChange={setPalette}
          />
          <Link
            to="/settings"
            className={`nav-link${location.pathname === "/settings" ? " active" : ""}`}
          >
            <NavIcon name="settings" />
            <span className="nav-label">Settings</span>
          </Link>

          <div className="account">
            <span className="avatar" aria-hidden="true">
              {initials(name)}
            </span>
            <span className="account-copy">
              <span className="account-name">{name}</span>
              {showEmail ? <span className="account-email">{email}</span> : null}
            </span>
          </div>
          <button
            type="button"
            className="button ghost small"
            onClick={() => void signOut()}
            disabled={signingOut}
          >
            {signingOut ? "Signing out..." : "Sign out"}
          </button>
        </div>
      </aside>

      <main className={`content${flushContent ? " content--flush" : ""}`}>
        <SidebarDrawerContext.Provider value={drawerValue}>
          <Outlet />
        </SidebarDrawerContext.Provider>
      </main>

      <ActionMenu<NotebookMenuAction>
        request={notebookMenuRequest}
        onSelect={handleNotebookAction}
        onClose={() => setNotebookMenu(null)}
      />
      {notebookDialog ? (
        <NotebookDialog
          request={notebookDialog}
          onClose={closeNotebookDialog}
          onCreated={(notebook) => {
            if (notebook.parent_id && collapsed.has(notebook.parent_id)) {
              toggleCollapsed(notebook.parent_id);
            }
            navigate(`/?notebook=${notebook.id}`);
          }}
          onMoved={(parentId) => {
            if (parentId && collapsed.has(parentId)) toggleCollapsed(parentId);
          }}
          onDeleted={(id) => {
            if (notebookParam === id) {
              params.delete("notebook");
              navigate({ pathname: location.pathname, search: params.toString() }, { replace: true });
            }
          }}
        />
      ) : null}
      <TagDialog open={tagDialogOpen} onClose={() => setTagDialogOpen(false)} />
    </div>
  );
}
