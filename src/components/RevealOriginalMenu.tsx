// Right-click on a file a bot attached shows the original it was copied from in Finder or the file manager, never the
// app's own copy: an original that moved or is gone says so. Only the desktop app on the computer that holds the file
// offers it; a phone, the web or a window connected to another computer gets no menu.
import { useRef, useState, type MouseEvent } from "react";
import { BuiButton, BuiContextMenu } from "@/beautiful";
import { FolderOpen } from "lucide-react";
import { t } from "@/lib/i18n";

const REVEALABLE_PATH = /^(?:\/(?!\/)|[a-zA-Z]:[\\/])/;

type Reveal = NonNullable<NonNullable<Window["ogb"]>["revealInFolder"]>;

function revealBridge(): Reveal | undefined {
  const ogb = typeof window === "undefined" ? undefined : window.ogb;
  return ogb?.remoteClient?.active ? undefined : ogb?.revealInFolder;
}

type OpenFolder = NonNullable<NonNullable<Window["ogb"]>["openFolder"]>;

/** Opens a linked folder in Finder or Explorer on the desktop app that holds it; false lets the caller fall back. */
export async function openLinkedFolder(folderPath: string, open: OpenFolder | undefined = openFolderBridge()): Promise<boolean> {
  if (!open || !REVEALABLE_PATH.test(folderPath)) return false;
  try {
    return await open(folderPath) === "opened";
  } catch {
    return false;
  }
}

function openFolderBridge(): OpenFolder | undefined {
  const ogb = typeof window === "undefined" ? undefined : window.ogb;
  return ogb?.remoteClient?.active ? undefined : ogb?.openFolder;
}

export function canRevealOriginal(source: string | undefined, reveal: Reveal | undefined = revealBridge()): source is string {
  return Boolean(reveal) && typeof source === "string" && REVEALABLE_PATH.test(source);
}

export function revealOriginalLabel(platform: string | undefined): string {
  return t(platform === "darwin" ? "attach.showInFinder" : "attach.showInFolder");
}

/** Empty when shown; otherwise what to tell the person. */
export async function revealOriginal(source: string, reveal: Reveal): Promise<string> {
  try {
    const result = await reveal(source);
    return result === "shown" ? "" : t(result === "missing" ? "attach.originalMissing" : "attach.revealFailed");
  } catch {
    return t("attach.revealFailed");
  }
}

export function useRevealOriginalMenu() {
  const [at, setAt] = useState<{ left: number; top: number; source: string; problem?: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Escape or a successful reveal removes the menu while its button has focus: give focus back to where it was.
  const returnFocus = useRef<HTMLElement | null>(null);
  const closeAndRestoreFocus = () => {
    setAt(null);
    const target = returnFocus.current;
    returnFocus.current = null;
    if (target?.isConnected) target.focus();
  };
  const reveal = revealBridge();
  const label = revealOriginalLabel(typeof window === "undefined" ? undefined : window.ogb?.platform);
  const show = async (source: string) => {
    const problem = reveal ? await revealOriginal(source, reveal) : t("attach.revealFailed");
    if (!problem && menuRef.current?.contains(document.activeElement)) return closeAndRestoreFocus();
    setAt((current) => current?.source !== source ? current : problem ? { ...current, problem } : null);
  };
  return {
    /** Spread onto the element that holds one attachment. */
    targetProps: (source: string | undefined) => !canRevealOriginal(source, reveal) ? {} : {
      onContextMenu: (event: MouseEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
        const active = document.activeElement;
        returnFocus.current = active instanceof HTMLElement && active !== document.body ? active : event.currentTarget;
        setAt({ left: event.clientX, top: event.clientY, source });
      },
    },
    menu: (
      <BuiContextMenu
        anchor={at ? { x: at.left, y: at.top } : null}
        onClose={() => setAt(null)}
        role="group"
        ariaLabel={label}
        width={260}
        menuRef={menuRef}
        returnFocusRef={returnFocus}
      >
        <BuiButton variant="ghost" data-glide-row="" onClick={() => { if (at) void show(at.source); }} title={at?.source} className="bui-menu-item">
          <FolderOpen size={15} className="shrink-0 text-bui-muted" />{label}
        </BuiButton>
        {at?.problem && <p role="alert" className="px-2 pb-1 text-[13px] leading-[18px] text-bui-danger">{at.problem}</p>}
      </BuiContextMenu>
    ),
  };
}
