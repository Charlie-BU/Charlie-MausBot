import { describe, expect, it } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { createGroupOrderRoutes } from "./group-order.ts";
import { callRoute } from "./call-route.ts";
import { PASS, type RouteHandler } from "./table.ts";

const auth: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };

describe("callRoute", () => {
  it("runs a real route with the given body and returns what it wrote", async () => {
    const groups = [{ id: "a" }, { id: "b" }];
    const route = createGroupOrderRoutes({
      store: { group: id => groups.find(group => group.id === id) as never, groups: groups as never, reorderGroups: (ids) => { groups.sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id)); return groups as never; } },
      visibleFor: () => ({ group: () => true }) as never,
    });
    expect(await callRoute(route, { method: "PUT", path: "/api/groups/order", body: { groupIds: ["b", "a"] }, auth })).toEqual({ status: 200, body: { groupIds: ["b", "a"] } });
    expect(groups.map((bot) => bot.id)).toEqual(["b", "a"]);
    expect(await callRoute(route, { method: "PUT", path: "/api/groups/order", body: { groupIds: [] }, auth })).toMatchObject({ status: 400 });
  });

  it("reports a route that declines or answers nothing", async () => {
    const declines: RouteHandler = async () => PASS;
    expect(await callRoute(declines, { method: "GET", path: "/api/nothing", auth })).toMatchObject({ status: 404 });
    const silent: RouteHandler = async () => undefined;
    expect(await callRoute(silent, { method: "GET", path: "/api/quiet?x=1", auth })).toMatchObject({ status: 500 });
  });
});
