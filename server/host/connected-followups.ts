// Normalize only stable object identities and provider revisions. Unknown shapes never advance a cursor.
import type { FollowupObservation, FollowupWindow } from "./bot-followups.ts";
import type { ConnectorToolListing } from "../composio.ts";

type Row = Record<string, unknown>;
type Call = (tool: string, args: Row) => Promise<unknown>;
const row = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
function body(data: unknown): Row {
  if (typeof data === "string") return row(JSON.parse(data));
  return row(data);
}
function objects(data: unknown, keys: string[]): Row[] {
  if (typeof data === "string") return objects(JSON.parse(data), keys);
  const value = row(data);
  for (const candidate of [data, ...keys.map(key => value[key])]) {
    if (Array.isArray(candidate)) return candidate.map(row);
    const edges = row(candidate).edges;
    if (Array.isArray(edges)) return edges.map(edge => row(row(edge).node));
  }
  if (value.data) return objects(value.data, keys);
  if (value.response_data) return objects(value.response_data, keys);
  throw new Error("Missing object collection");
}

const ghSearch = "GITHUB_SEARCH_ISSUES_AND_PULL_REQUESTS";
const ghGet = "GITHUB_GET_A_PULL_REQUEST";
const ghBranch = "GITHUB_GET_A_BRANCH";
const ghUser = "GITHUB_GET_THE_AUTHENTICATED_USER";
const ghRepository = "GITHUB_GET_A_REPOSITORY";
const ghRepos = "GITHUB_SEARCH_REPOSITORIES";
const branchObject = /^([\w.-]+)\/([\w.-]+)@refs\/heads\/(.+)$/;
const repoName = /^[\w.-]+\/[\w.-]+$/;

const rwList = "RAILWAY_LIST_DEPLOYMENTS";
const rwGet = "RAILWAY_GET_DEPLOYMENT";
function observation(app: string, raw: Row, object: string, url?: string): FollowupObservation {
  const at = Date.parse(String(raw.updated_at ?? raw.updatedAt ?? raw.last_modified_at ?? raw.updated ?? raw.lastModifiedDateTime ?? raw.receivedDateTime ?? raw.createdAt ?? raw.created_at ?? ""));
  if (!object || !Number.isFinite(at)) throw new Error("Missing stable object identity or revision");
  const values = [raw.title, raw.summary, raw.bodyPreview, raw.name, raw.subject, raw.state, raw.status, raw.merged === true || raw.merged_at ? "merged" : undefined];
  const text = [app, object, ...values.filter(v => typeof v === "string")].join(" · ").slice(0, 1500);
  return { id: JSON.stringify([object, at, text]), object, at, text, url, snapshot: true };
}

export function objectReader(app: string, tools: ConnectorToolListing[], permits: (tool: string) => boolean, call: Call, routedGitHub = false): {
  read?(since: number, window?: FollowupWindow): Promise<{ records: FollowupObservation[]; more?: boolean; next?: string }>;
  recheck?(object: string): Promise<FollowupObservation[]>;
  resolveBranch?(repository: string, branch: string): Promise<FollowupObservation>;
  needs: string[];
} {
  const offered = (slug: string) => permits(slug) && tools.some(t => t.name === slug);
  if (app === "github") {
    const get = async (object: string) => {
      const match = /^([\w.-]+)\/([\w.-]+)#([1-9]\d*)$/.exec(object);
      if (!match) throw new Error("Invalid PR identity");
      const [, owner, repo, number] = match;
      const answer = body(await call(ghGet, { owner, repo, pull_number: Number(number) }));
      const pr = body(answer.response_data ?? answer.data ?? answer);
      const url = `https://github.com/${owner}/${repo}/pull/${number}`;
      if (pr.html_url !== url || pr.number !== Number(number)) throw new Error("Unexpected PR");
      return observation(app, pr, object, url);
    };
    // Tool Router installations can advertise the dispatcher without listing its individual actions.
    const branchTool = (slug: string) => offered(slug) || (routedGitHub && permits(slug));
    const readBranch = async (object: string): Promise<FollowupObservation> => {
      const match = branchObject.exec(object);
      if (!match || !branchTool(ghBranch)) throw Error("Branch read unavailable");
      const [, owner, repo, branch] = match;
      const answer = body(await call(ghBranch, { owner, repo, branch }));
      const result = body(answer.response_data ?? answer.data ?? answer);
      const sha = row(result.commit).sha;
      if (result.name !== branch || typeof sha !== "string" || !/^[a-f0-9]{40}$/i.test(sha)) throw Error("Invalid branch head");
      const url = `https://github.com/${owner}/${repo}/commit/${sha}`;
      return { id: sha.toLowerCase(), object, at: 0, text: sha.toLowerCase(), url, snapshot: true };
    };
    const resolveBranch = async (repository: string, branch: string) => {
      if (!repoName.test(repository)) {
        if (!branchTool(ghRepos) || !/^[a-z0-9._ -]{1,100}$/i.test(repository)) throw Error("Repository lookup unavailable");
        const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
        const alias = normalize(repository);
        if (!alias) throw Error("Empty repository alias");
        const name = repository.trim().replace(/ +/g, "-");
        const q = name + " in:name";
        const answer = body(await call(ghRepos, { q, per_page: 100 }));
        const result = body(answer.response_data ?? answer.data ?? answer);
        if (result.incomplete_results || typeof result.total_count !== "number" || result.total_count > 100) throw Error("Repository lookup incomplete");
        const names = objects(result, ["items"]).flatMap(item =>
          typeof item.full_name === "string" && repoName.test(item.full_name) && normalize(item.full_name.split("/")[1]) === alias ? [item.full_name] : []);
        if (result.total_count === 0 && !names.length && branchTool(ghUser) && branchTool(ghRepository)) {
          const user = body(await call(ghUser, {}));
          const login = body(user.response_data ?? user.data ?? user).login;
          if (typeof login !== "string" || !/^[\w-]+$/.test(login)) throw Error("Unknown GitHub account");
          const answer = body(await call(ghRepository, { owner: login, repo: name }));
          const fullName = body(answer.response_data ?? answer.data ?? answer).full_name;
          if (typeof fullName !== "string" || !repoName.test(fullName) || fullName.toLowerCase() !== (login + "/" + name).toLowerCase()) throw Error("Unexpected repository");
          repository = fullName;
        } else {
          if (names.length !== 1) throw Error("Repository alias did not resolve uniquely");
          repository = names[0];
        }
      }
      return readBranch(repository.toLowerCase() + "@refs/heads/" + branch);
    };
    const search = [ghSearch, "GITHUB_SEARCH_ISSUES"].find(offered);
    return {
      read: search ? async (since: number, window?: FollowupWindow) => {
        const records = [];
        const until = Math.floor((window?.until ?? Date.now()) / 1000);
        let from = Math.floor(since / 1000), end = until, page = 1;
        if (window?.page?.includes("/")) [from, end, page] = window.page.split("/").map(Number);
        else page = Number(window?.page ?? 1);
        for (let request = 0; request < 10; request++) {
          const range = new Date(from * 1000).toISOString() + ".." + new Date(end * 1000).toISOString();
          const answer = body(await call(search, { q: "is:pr involves:@me updated:" + range, per_page: 30, page, sort: "updated", order: "asc", ...(search === ghSearch ? { response_detail: "full" } : {}) }));
          const result = body(answer.response_data ?? answer.data ?? answer);
          if (result.incomplete_results) throw Error("GitHub search incomplete");
          if (Number(result.total_count) > 1000) {
            if (from === end) throw Error("GitHub search limit exceeded within one second");
            end = Math.floor((from + end) / 2);
            page = 1;
            continue;
          }
          const rows = objects(result, ["items"]);
          for (const pr of rows) {
            const match = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)$/.exec(String(pr.html_url));
            if (match) {
              const object = match[1] + "#" + match[2];
              records.push(offered(ghGet) ? await get(object) : observation(app, pr, object, String(pr.html_url)));
            }
          }
          if (rows.length === 30) page++;
          else {
            if (end === until) return { records };
            from = end + 1;
            end = until;
            page = 1;
          }
        }
        const next = from === Math.floor(since / 1000) && end === until ? String(page) : [from, end, page].join("/");
        return { records, more: true, next };
      } : undefined,
      resolveBranch: branchTool(ghBranch) ? resolveBranch : undefined,
      recheck: branchTool(ghGet) || branchTool(ghBranch) ? async object => {
        if (branchObject.test(object)) return [await readBranch(object)];
        if (!branchTool(ghGet)) throw Error("PR read unavailable");
        return [await get(object)];
      } : undefined,
      needs: [ghSearch, ghGet],
    };
  }
  if (app === "railway") {
    const deploy = (raw: Row) => {
      if (typeof raw.id !== "string" || typeof raw.status !== "string") throw new Error("Incomplete deployment");
      const project = raw.projectId ?? raw.project_id, service = raw.serviceId ?? raw.service_id;
      const url = project && service ? `https://railway.com/project/${encodeURIComponent(String(project))}/service/${encodeURIComponent(String(service))}?id=${encodeURIComponent(raw.id)}` : undefined;
      return observation(app, raw, raw.id, url);
    };
    const projects = "RAILWAY_LIST_PROJECTS";
    const workspaces = ["RAILWAY_LIST_WORKSPACES", "RAILWAY_LIST_EXTERNAL_WORKSPACES"].find(offered);
    const needsWorkspace = tools.find(t => t.name === projects)?.required?.includes("workspace_id") ?? true;
    async function pages(tool: string, args: Row, key: string) {
      const all: Row[] = [];
      let cursor: string | undefined;
      const seen = new Set<string>();
      for (let i = 0; i < 20; i++) {
        const answer = await call(tool, { ...args, first: 30, ...(cursor ? { next_cursor: cursor } : {}) });
        const body = row(row(answer).data ?? answer);
        all.push(...objects(body, [key, "items"]));
        const page = row(row(body[key]).pageInfo ?? body.pageInfo);
        const next = body.next_cursor ?? (page.hasNextPage ? page.endCursor : undefined);
        if (!next) return all;
        if (typeof next !== "string" || seen.has(next)) throw new Error("Invalid Railway cursor");
        cursor = next;
        seen.add(next);
      }
      throw new Error("Railway pagination limit reached");
    }
    return {
      read: offered(rwList) && offered(projects) && (!needsWorkspace || workspaces) ? async (since: number) => {
        const scopes = needsWorkspace ? objects(await call(workspaces!, {}), ["workspaces", "externalWorkspaces", "items"])
          .map(w => { if (typeof w.id !== "string") throw new Error("Missing workspace ID"); return { workspace_id: w.id }; }) : [{}];
        const records = [];
        for (const scope of scopes) {
          for (const project of await pages(projects, scope, "projects")) {
            if (typeof project.id !== "string") throw new Error("Missing project ID");
            for (const raw of await pages(rwList, { project_id: project.id }, "deployments")) {
              const record = deploy({ ...raw, projectId: project.id });
              if (record.at >= since) records.push(record);
            }
          }
        }
        return { records };
      } : undefined,
      recheck: offered(rwGet) ? async (object: string) => {
        const data = body(await call(rwGet, { deployment_id: object }));
        const record = deploy(body(data.deployment ?? body(data.data).deployment ?? data.data ?? data));
        if (record.object !== object) throw new Error("Unexpected deployment");
        return [record];
      } : undefined,
      needs: [...(needsWorkspace ? [workspaces ?? "RAILWAY_LIST_WORKSPACES"] : []), projects, rwList, rwGet],
    };
  }
  if (app === "googlecalendar" || app === "outlook") {
    const calendar = app === "googlecalendar";
    const list = calendar ? "GOOGLECALENDAR_EVENTS_LIST" : "OUTLOOK_LIST_MESSAGES";
    const get = calendar ? "GOOGLECALENDAR_EVENTS_GET" : "OUTLOOK_GET_MESSAGE";
    const select = ["id", "subject", "receivedDateTime", "lastModifiedDateTime", "webLink", "bodyPreview"];
    function entry(data: Row) {
      if (typeof data.id !== "string") throw new Error("Missing event or message ID");
      const link = data.htmlLink ?? data.webLink;
      return observation(app, data, data.id, typeof link === "string" && link.startsWith("https://") ? link : undefined);
    }
    return {
      read: offered(list) ? async (since: number, window?: FollowupWindow) => {
        const after = new Date(since).toISOString();
        const args = calendar ? { calendarId: "primary", updatedMin: after, maxResults: 100, showDeleted: true }
          : { user_id: "me", folder: "inbox", received_date_time_ge: after, top: 100, select };
        const page = window?.page;
        const outer = body(await call(list, { ...args, ...(page ? { [calendar ? "pageToken" : "page_token"]: page } : {}) }));
        const data = body(outer.data ?? outer);
        const payload = body(data.response_data ?? data);
        const rows = objects(payload, calendar ? ["items", "events"] : ["value", "messages"]);
        const token = payload.next_page_token ?? payload.nextPageToken ?? data.next_page_token ?? outer.next_page_token ?? payload["@odata.nextLink"];
        const next = typeof token === "string" && token ? token : undefined;
        if (next && next === page) throw new Error("Repeated collection page");
        return { records: rows.map(entry), next };
      } : undefined,
      recheck: offered(get) ? async (object: string) => {
        const answer = row(await call(get, calendar ? { calendar_id: "primary", event_id: object } : { user_id: "me", message_id: object, select }));
        const record = entry(row(answer.data ?? answer));
        if (record.object !== object) throw new Error("Unexpected event or message ID");
        return [record];
      } : undefined,
      needs: [list, get],
    };
  }
  const prefix = app.toUpperCase() + "_";
  const collections = new Map<string, { list?: string; get?: string; key?: string }>();
  const names: Record<string, string> = { EVENTS: "EVENT", MESSAGES: "MESSAGE", ISSUES: "ISSUE", TASKS: "TASK", TICKETS: "TICKET", DOCUMENTS: "DOCUMENT", DEPLOYMENTS: "DEPLOYMENT" };
  // Extend to other object families only when the catalog describes a matching list and ID lookup.
  for (const tool of tools) {
    if (!tool.name.startsWith(prefix + "LIST_")) continue;
    const plural = tool.name.slice(prefix.length + 5);
    if (!/^[A-Z][A-Z_]*S$/.test(plural) || /SECRET|CREDENTIAL|PASSWORD|TOKEN|PRIVATE_KEY/.test(plural)) continue;
    const singular = plural.endsWith("IES") ? plural.slice(0, -3) + "Y" : plural.slice(0, -1);
    if (tools.some(t => t.name === prefix + "GET_" + singular)) names[plural] = singular;
  }
  for (const [plural, singular] of Object.entries(names)) {
    const list = tools.find(t => t.name === prefix + "LIST_" + plural && offered(t.name) && t.required?.length === 0);
    const get = tools.find(t => t.name === prefix + "GET_" + singular && offered(t.name) && t.required?.length === 1 &&
      ["id", singular.toLowerCase() + "_id"].includes(t.required[0]));
    if (list || get) collections.set(plural.toLowerCase(), { list: list?.name, get: get?.name, key: get?.required?.[0] });
  }
  function standard(collection: string, raw: Row) {
    if (typeof raw.id !== "string" && typeof raw.id !== "number") throw new Error("Missing object ID");
    const url = String(raw.html_url ?? raw.webUrl ?? raw.webLink ?? raw.htmlLink ?? raw.url ?? "");
    return observation(app, raw, collection + "/" + raw.id, url.startsWith("https://") ? url : undefined);
  }
  return {
    read: [...collections.values()].some(c => c.list) ? async (since: number) => {
      const records = [];
      for (const [collection, tools] of collections) {
        if (!tools.list) continue;
        const data = await call(tools.list, {});
        for (const raw of objects(data, [collection, "items", "results", "value"])) {
          const record = standard(collection, raw);
          if (record.at >= since) records.push(record);
        }
      }
      return { records };
    } : undefined,
    recheck: [...collections.values()].some(c => c.get) ? async (object: string) => {
      const slash = object.indexOf("/");
      const collection = object.slice(0, slash);
      const id = object.slice(slash + 1);
      const pair = collections.get(collection);
      if (!pair?.get || !pair.key || !id) return [];
      const data = row(await call(pair.get, { [pair.key]: id }));
      const record = standard(collection, row(data.data ?? data));
      if (record.object !== object) throw new Error("Unexpected object");
      return [record];
    } : undefined,
    needs: ["LIST collection with no required context", "GET object by stable ID"],
  };
}
