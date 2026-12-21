import { ChevronRight } from "lucide-react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

export interface TreeMenuItem {
  action: string;
  label: string;
  name?: string;
  disabled?: boolean;
  keys?: string;
  items?: readonly TreeMenuItem[];
  run?: () => void;
}

export function TreeMenu({
  label,
  x,
  y,
  items,
  close,
  anchor,
}: {
  label: string;
  x: number;
  y: number;
  items: readonly TreeMenuItem[];
  anchor?: HTMLElement;
  close: (restore: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const closing = useRef(close);
  closing.current = close;
  const [open, setOpen] = useState<string>();
  const focusSubmenu = useRef(false);
  const childCount = items.find((item) => item.action === open)?.items?.length;
  useLayoutEffect(() => {
    const node = menu.current;
    if (!node || !items.length) return;
    const rect = node.getBoundingClientRect();
    node.style.left = `${Math.max(0, Math.min(x, window.innerWidth - rect.width))}px`;
    node.style.top = `${Math.max(0, Math.min(y, window.innerHeight - rect.height))}px`;
  }, [x, y, items.length]);
  useLayoutEffect(() => {
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, []);
  useLayoutEffect(() => {
    if (open === undefined || childCount === undefined) return;
    const submenu = menu.current?.querySelector<HTMLElement>(`[data-submenu="${open}"]`);
    if (!submenu) return;
    submenu.style.top = "";
    delete submenu.dataset.side;
    const rect = submenu.getBoundingClientRect();
    if (rect.right > window.innerWidth) submenu.dataset.side = "left";
    if (rect.bottom > window.innerHeight) submenu.style.top = `${window.innerHeight - rect.bottom}px`;
    if (focusSubmenu.current) {
      focusSubmenu.current = false;
      submenu.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    }
  }, [open, childCount]);
  useEffect(() => {
    const press = (event: MouseEvent) => {
      if (
        !(
          event.target instanceof Node &&
          (menu.current?.contains(event.target) || anchor?.contains(event.target))
        )
      )
        closing.current(false);
    };
    const scroll = (event: Event) => {
      if (event.target instanceof Node && menu.current && event.target.contains(menu.current))
        closing.current(false);
    };
    const dismiss = () => closing.current(false);
    document.addEventListener("mousedown", press, true);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    return () => {
      document.removeEventListener("mousedown", press, true);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, [anchor]);
  const find = (action: string | undefined) =>
    [...items, ...items.flatMap((item) => item.items ?? [])].find((item) => item.action === action);
  const run = (item: TreeMenuItem) => {
    if (item.disabled) return;
    closing.current(true);
    item.run?.();
  };
  const openSubmenu = (item: TreeMenuItem, fromKeyboard: boolean) => {
    focusSubmenu.current = fromKeyboard && open !== item.action;
    if (open === item.action && fromKeyboard)
      menu.current?.querySelector<HTMLElement>(`[data-submenu="${item.action}"] [role="menuitem"]`)?.focus();
    setOpen(item.action);
  };
  const closeSubmenu = () => {
    const parent = open;
    setOpen(undefined);
    menu.current?.querySelector<HTMLElement>(`[data-menu-depth="0"][data-menu-action="${parent}"]`)?.focus();
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const owner = focused?.closest('[role="menu"]');
    const buttons = [...(owner?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])].filter(
      (button) => button.closest('[role="menu"]') === owner,
    );
    const index = focused ? buttons.indexOf(focused) : -1;
    const item = find(focused?.dataset.menuAction);
    const inSubmenu = owner !== menu.current;
    const focus = (target: number) => {
      event.preventDefault();
      buttons[(target + buttons.length) % buttons.length]?.focus();
    };
    if (event.key === "ArrowDown") focus(index + 1);
    else if (event.key === "ArrowUp") focus(index < 0 ? -1 : index - 1);
    else if (event.key === "Home") focus(0);
    else if (event.key === "End") focus(buttons.length - 1);
    else if (event.key === "ArrowRight" && item?.items) {
      event.preventDefault();
      openSubmenu(item, true);
    } else if (event.key === "ArrowLeft" && inSubmenu) {
      event.preventDefault();
      closeSubmenu();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (inSubmenu) closeSubmenu();
      else closing.current(true);
    } else if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      closing.current(true);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (item?.items) openSubmenu(item, true);
      else if (item) run(item);
    }
  };
  return (
    <div
      ref={menu}
      role="menu"
      aria-label={label}
      className="tree-menu"
      data-tree-menu
      style={{ left: x, top: y }}
      onKeyDown={onKey}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => (
        <div key={item.action} role="none" className="tree-menu-group">
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-menu-action={item.action}
            data-menu-depth="0"
            aria-label={item.name}
            aria-disabled={item.disabled ? "true" : undefined}
            aria-keyshortcuts={item.keys}
            aria-haspopup={item.items ? "menu" : undefined}
            aria-expanded={item.items ? open === item.action : undefined}
            onClick={() => (item.items ? openSubmenu(item, false) : run(item))}
            onMouseEnter={() => setOpen(item.items ? item.action : undefined)}
          >
            <span>{item.label}</span>
            {item.keys && (
              <span className="tree-menu-keys" aria-hidden="true">
                {item.keys.replace(/Control/g, "Ctrl")}
              </span>
            )}
            {item.items && <ChevronRight aria-hidden="true" />}
          </button>
          {item.items && open === item.action && (
            <div role="menu" aria-label={item.label} className="tree-submenu" data-submenu={item.action}>
              {item.items.map((child) => (
                <button
                  key={child.action}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  data-menu-action={child.action}
                  data-menu-depth="1"
                  aria-label={child.name}
                  onClick={() => run(child)}
                >
                  {child.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
