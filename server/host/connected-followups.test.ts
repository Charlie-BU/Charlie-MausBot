import { expect, it, vi } from "vitest";
import { objectReader } from "./connected-followups.ts";

it.each([
  ["googlecalendar", "GOOGLECALENDAR_EVENTS_LIST", "GOOGLECALENDAR_EVENTS_GET", "items", "event_id"],
  ["outlook", "OUTLOOK_LIST_MESSAGES", "OUTLOOK_GET_MESSAGE", "value", "message_id"],
  ["newapp", "NEWAPP_LIST_STORIES", "NEWAPP_GET_STORY", "stories", "story_id"],
])("discovers and rechecks one %s object using only granted tools", async (app, list, get, collection, id) => {
  const raw = { id: "one", title: "Initial report", updated: new Date().toISOString() };
  const tools = [{ name: list, required: [] }, { name: get, required: [id] }];
  const call = vi.fn(async (tool: string, args: Record<string, unknown>) => {
    if (tool === list) return { [collection]: [raw] };
    expect(args[id]).toBe(raw.id);
    return raw;
  });
  const adapter = objectReader(app, tools, () => true, call);
  const { records } = await adapter.read!(0);
  expect(records).toHaveLength(1);
  expect(await adapter.recheck!(records[0].object)).toEqual(records);
  expect(objectReader(app, tools, slug => slug === list, call).recheck).toBeUndefined();
  expect(objectReader(app, tools, slug => slug === get, call).read).toBeUndefined();
});

it("can discover a GitHub PR with search alone and refuses an unrelated detail response", async () => {
  const pr = { number: 7, html_url: "https://github.com/acme/site/pull/7", updated_at: new Date().toISOString(), title: "Preview" };
  const tools = ["GITHUB_SEARCH_ISSUES", "GITHUB_GET_A_PULL_REQUEST"].map(name => ({ name }));
  const search = objectReader("github", tools, slug => slug === tools[0].name, async () => ({ items: [pr] }));
  expect((await search.read!(0)).records[0]).toMatchObject({ object: "acme/site#7", url: pr.html_url });
  const byId = objectReader("github", tools, () => true, async () => pr);
  await expect(byId.recheck!("acme/site#8")).rejects.toThrow("Unexpected PR");
});

it("resumes GitHub page eleven in the same update window", async () => {
  const queries = new Set();
  const adapter = objectReader("github", [{ name: "GITHUB_SEARCH_ISSUES" }], () => true, async (_, args) => {
    queries.add(args.q);
    return { items: Array.from({ length: args.page === 11 ? 1 : 30 }, (_, i) => ({
      html_url: "https://github.com/a/b/pull/" + (Number(args.page) * 30 + i), updated_at: new Date(500).toISOString(),
    })) };
  });
  const first = await adapter.read!(0, { until: 1000 });
  expect(first.next).toBe("11");
  const last = await adapter.read!(0, { until: 1000, page: first.next });
  expect(last.records).toHaveLength(1);
  expect(queries.size).toBe(1);
});

it("partitions a capped search and refuses an incomplete one-second interval", async () => {
  const search = vi.fn().mockResolvedValueOnce({ items: [], total_count: 1200 })
    .mockResolvedValue({ items: [], total_count: 0 });
  const adapter = objectReader("github", [{ name: "GITHUB_SEARCH_ISSUES" }], () => true, search);
  await adapter.read!(0, { until: 3000 });
  expect(search.mock.calls.map(call => call[1].q.split("updated:")[1])).toEqual([
    "1970-01-01T00:00:00.000Z..1970-01-01T00:00:03.000Z",
    "1970-01-01T00:00:00.000Z..1970-01-01T00:00:01.000Z",
    "1970-01-01T00:00:02.000Z..1970-01-01T00:00:03.000Z",
  ]);
  search.mockResolvedValue({ items: [], total_count: 1200 });
  await expect(adapter.read!(0, { until: 999 })).rejects.toThrow("one second");
});

it.each([
  ["googlecalendar", "GOOGLECALENDAR_EVENTS_LIST", "items", "nextPageToken", "pageToken"],
  ["outlook", "OUTLOOK_LIST_MESSAGES", "value", "next_page_token", "page_token"],
])("resumes a wrapped %s response with its opaque continuation", async (app, tool, collection, output, input) => {
  const adapter = objectReader(app, [{ name: tool }], () => true, async (_, args) => {
    const last = args[input] === "page two";
    return { data: { response_data: { [collection]: [{ id: last ? "two" : "one", updated: new Date(500).toISOString() }],
      ...(last ? {} : { [output]: "page two" }) } } };
  });
  const first = await adapter.read!(0, { until: 1000 });
  expect(first.next).toBe("page two");
  const last = await adapter.read!(0, { until: 1000, page: first.next });
  expect(last.records.map(record => record.object)).toEqual(["two"]);
  expect(last.next).toBeUndefined();
});

it("resolves an exact repository alias and reads the full branch ref under the read grant", async () => {
  const get = "GITHUB_GET_A_BRANCH", search = "GITHUB_SEARCH_REPOSITORIES";
  const sha = "a".repeat(40);
  let allowed = true, ambiguous = false;
  const call = vi.fn(async (tool: string, args: Record<string, unknown>) => {
    if (tool === search) {
      expect(args.q).toBe("Acme-Portal in:name");
      return {
        total_count: ambiguous ? 2 : 1,
        items: ambiguous ? [{ full_name: "acme/acme-portal" }, { full_name: "other/acme-portal" }] : [{ full_name: "acme/acme-portal" }],
      };
    }
    expect(tool).toBe(get);
    expect(args).toEqual({ owner: "acme", repo: "acme-portal", branch: "release/stable" });
    return { name: "release/stable", commit: { sha } };
  });
  const reader = objectReader("github", [{ name: get }, { name: search }], () => allowed, call);
  const head = await reader.resolveBranch!("Acme Portal", "release/stable");
  expect(head).toMatchObject({ object: "acme/acme-portal@refs/heads/release/stable", id: sha });
  expect(await reader.recheck!(head.object)).toEqual([head]);
  ambiguous = true;
  await expect(reader.resolveBranch!("Acme Portal", "release/stable")).rejects.toThrow("did not resolve uniquely");
  allowed = false;
  await expect(reader.recheck!(head.object)).rejects.toThrow("Branch read unavailable");
});
