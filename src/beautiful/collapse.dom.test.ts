// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BuiCollapse } from "./display";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  host.remove();
});

describe("BuiCollapse", () => {
  it("lazily omits closed content until opened and unmounts cleanly on close in test DOM", async () => {
    await act(async () => {
      root.render(createElement(BuiCollapse, { open: false, lazy: true, id: "fold-1", children: "Hidden panel" }));
    });
    expect(host.querySelector("#fold-1")).toBeNull();

    await act(async () => {
      root.render(createElement(BuiCollapse, { open: true, lazy: true, id: "fold-1", children: "Hidden panel" }));
    });
    const el = host.querySelector<HTMLElement>("#fold-1")!;
    expect(el).not.toBeNull();
    expect(el.getAttribute("data-open")).toBe("true");
    expect(el.textContent).toBe("Hidden panel");

    await act(async () => {
      root.render(createElement(BuiCollapse, { open: false, lazy: true, id: "fold-1", children: "Hidden panel" }));
    });
    expect(host.querySelector("#fold-1")).toBeNull();
  });

  it("keeps non-lazy disclosures mounted with inert and data-open state", async () => {
    await act(async () => {
      root.render(createElement(BuiCollapse, { open: false, id: "disc-1", children: "Details" }));
    });
    const el = host.querySelector<HTMLElement>("#disc-1")!;
    expect(el).not.toBeNull();
    expect(el.getAttribute("data-open")).toBe("false");
    expect(el.hasAttribute("inert")).toBe(true);

    await act(async () => {
      root.render(createElement(BuiCollapse, { open: true, id: "disc-1", children: "Details" }));
    });
    expect(el.getAttribute("data-open")).toBe("true");
    expect(el.hasAttribute("inert")).toBe(false);
  });
});
