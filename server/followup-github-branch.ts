import { ShortenedAnswerError, ToolAnswerError } from "./connected-reads.ts";
import { GITHUB_TOOLS } from "./share-github-repo.ts";

export const GITHUB_COMPARE_TOOL = "GITHUB_COMPARE_TWO_COMMITS";
export const GITHUB_GET_COMMIT_TOOL = "GITHUB_GET_A_COMMIT";
export interface CommitBranch { branch?: string; baseline?: string }
type Row = Record<string, unknown>;
const row = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
const fullSha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{40}$/i.test(v);
const count = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const login = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,38}(?:\[bot\])?$/i.test(v);
function parentShas(value: Row): string[] | undefined {
  if (!Array.isArray(value.parents)) return;
  const shas = value.parents.map(parent => row(parent).sha);
  if (shas.every(fullSha)) return shas.map(sha => sha.toLowerCase());
}

function unwrap(value: unknown) {
  const data = row(value);
  return row(data.response_data ?? data.details ?? data.data ?? data);
}

export async function compareBranch(target: { owner: string; repo: string }, watch: CommitBranch,
  read: (slug: string, args: Record<string, string | number | boolean>) => Promise<unknown>, mayRead: (slug: string) => boolean) {
  const repository = target.owner + "/" + target.repo;
  const branch = watch.branch ?? unwrap(await read(GITHUB_TOOLS.repository, target)).default_branch;
  if (typeof branch !== "string" || !branch || branch.startsWith("-") || branch.endsWith(".") ||
      branch.includes("..") || branch.includes("@{") || /[\p{Cc}\s~^:?*[\\]/u.test(branch) ||
      branch.split("/").some(part => !part || part.startsWith(".") || part.endsWith(".lock"))) throw new Error("Invalid GitHub branch");
  const baseline = watch.baseline?.toLowerCase();
  if (baseline !== undefined && !/^[a-f0-9]{7,40}$/.test(baseline)) throw new Error("Invalid GitHub branch baseline");
  const ref = unwrap(await read(GITHUB_TOOLS.branch, { ...target, branch }));
  const sha = row(ref.commit).sha;
  if (ref.name !== branch || !fullSha(sha)) throw new Error("Invalid GitHub branch HEAD");
  const branchHead = sha.toLowerCase();
  const object = repository + "/branches/" + branch;
  const urlRoot = "https://github.com/" + repository;
  const snapshot = { object, branchName: branch, branchHead, branchBase: undefined, url: urlRoot + "/commit/" + branchHead,
    text: JSON.stringify({ repository, branch, head: branchHead }) };
  // Commit timestamps can predate the push by years. HEAD is the cursor.
  if (baseline === undefined || baseline === branchHead) return snapshot;
  const compareArgs = { ...target, basehead: baseline + "..." + branchHead };
  let comparison: Row;
  let metadataOnly = false;
  try {
    comparison = unwrap(await read(GITHUB_COMPARE_TOOL, { ...compareArgs, page: 1, per_page: 10 }));
  } catch (error) {
    if (!(error instanceof ShortenedAnswerError)) throw error;
    // GitHub includes all file patches on page one only. Later pages still
    // identify the immutable base and report totals, even for a large diff.
    comparison = unwrap(await read(GITHUB_COMPARE_TOOL, { ...compareArgs, page: 2, per_page: 1 }));
    metadataOnly = true;
  }
  const base = row(comparison.base_commit).sha;
  if (!fullSha(base) || !base.toLowerCase().startsWith(baseline)) throw new Error("Invalid GitHub comparison base");
  const branchBase = base.toLowerCase();
  if (branchBase === branchHead && comparison.status === "identical") return snapshot;
  const { status, ahead_by, behind_by, total_commits, commits, files } = comparison;
  if (branchBase === branchHead || !count(ahead_by) || !count(behind_by) || !count(total_commits) ||
      !(status === "ahead" && ahead_by > 0 && !behind_by || status === "behind" && behind_by > 0 && !ahead_by ||
        status === "diverged" && ahead_by > 0 && behind_by > 0) ||
      !Array.isArray(commits) || (metadataOnly ? commits.length !== (total_commits >= 2 ? 1 : 0) :
        !Array.isArray(files) || commits.length !== Math.min(total_commits, 10))) throw new Error("Incomplete GitHub branch comparison");
  const commitSample = commits.map(value => {
    const { sha, commit } = row(value);
    const message = row(commit).message;
    if (!fullSha(sha) || typeof message !== "string") throw new Error("Invalid GitHub comparison commit");
    return { sha, title: message.split("\n", 1)[0]!.slice(0, 240) };
  });
  if (!metadataOnly && total_commits > 0 && total_commits <= 10 && commitSample.at(-1)?.sha.toLowerCase() !== branchHead) throw new Error("Invalid GitHub comparison head");
  // The branch lookup already supplied the current head, including its title.
  const headMessage = row(row(ref.commit).commit).message;
  if (metadataOnly && ahead_by > 0 && typeof headMessage === "string" && !commitSample.some(c => c.sha === branchHead)) {
    commitSample.push({ sha: branchHead, title: headMessage.split("\n", 1)[0]!.slice(0, 240) });
  }
  async function supplement(slug: string, args: Record<string, string | number>): Promise<Row> {
    try {
      return unwrap(await read(slug, args));
    } catch (error) {
      if (!(error instanceof ShortenedAnswerError || error instanceof ToolAnswerError)) throw error;
      return {};
    }
  }
  const authorRows = new Map<string, Row>();
  function collect(batch: unknown[]) {
    for (const value of batch) {
      const commit = row(value);
      if (fullSha(commit.sha)) {
        const sha = commit.sha.toLowerCase();
        if (sha !== branchBase && (!authorRows.has(sha) || parentShas(commit) && (login(row(commit.author).login) || !parentShas(authorRows.get(sha)!)))) authorRows.set(sha, commit);
      }
    }
  }
  collect(commits);
  if (ahead_by > 0 && !authorRows.has(branchHead)) collect([ref.commit]);
  // shortcut: page through at most 32 commits and query ten missing authors; larger pushes report partial coverage.
  const authorPageSize = 2;
  for (let page = metadataOnly ? 2 : 6; page <= Math.min(16, Math.ceil(total_commits / authorPageSize)); page++) {
    const extra = await supplement(GITHUB_COMPARE_TOOL, { ...compareArgs, page, per_page: authorPageSize });
    if (row(extra.base_commit).sha === base && extra.total_commits === total_commits && extra.status === status &&
        Array.isArray(extra.commits) && extra.commits.length === Math.min(authorPageSize, total_commits - (page - 1) * authorPageSize)) collect(extra.commits);
  }
  if (authorRows.size > total_commits) authorRows.clear();
  if (metadataOnly && authorRows.size + 1 === total_commits) {
    // A parent of a compared commit is reachable from HEAD. A positive comparison against the base proves it is new.
    const parents = new Set([...authorRows.values()].flatMap(commit => parentShas(commit) ?? []));
    const candidates = [...parents].filter(sha => sha !== branchBase && !authorRows.has(sha)).slice(0, 10);
    for (const sha of candidates) {
      const membership = await supplement(GITHUB_COMPARE_TOOL, { ...target, basehead: branchBase + "..." + sha, page: 2, per_page: 1 });
      if (row(membership.base_commit).sha === base && (membership.status === "ahead" || membership.status === "diverged") &&
          count(membership.ahead_by) && membership.ahead_by > 0) {
        authorRows.set(sha, { sha });
        break;
      }
    }
  }
  const authors = new Map<string, string>();
  let verified = 0;
  let merges = 0;
  let unknownTypes = total_commits - authorRows.size;
  let lookups = 0;
  for (const [sha, commit] of authorRows) {
    let parents = parentShas(commit);
    let author = row(commit.author).login;
    if ((parents === undefined || parents.length <= 1 && !login(author)) && mayRead(GITHUB_GET_COMMIT_TOOL) && lookups < 10) {
      lookups++;
      const detail = await supplement(GITHUB_GET_COMMIT_TOOL, { ...target, ref: sha, page: 1, per_page: 1 });
      if (fullSha(detail.sha) && detail.sha.toLowerCase() === sha) {
        parents ??= parentShas(detail);
        if (!login(author)) author = row(detail.author).login;
      }
    }
    if (parents === undefined) {
      unknownTypes++;
      continue;
    }
    if (parents.length > 1) {
      merges++;
      continue;
    }
    if (login(author)) {
      const key = author.toLowerCase();
      if (!authors.has(key)) authors.set(key, author);
      verified++;
    }
  }
  const attribution = { total: total_commits - merges, verified, merges, unknownTypes, logins: [...authors.values()] };
  const fileSample = !metadataOnly && Array.isArray(files) ? files.slice(0, 15).map(value => {
    const { filename, status, additions, deletions } = row(value);
    if (typeof filename !== "string" || typeof status !== "string") throw new Error("Invalid GitHub comparison file");
    return { filename: filename.slice(0, 256), status, additions, deletions };
  }) : undefined;
  return { object, branchName: branch, branchHead, branchBase, url: urlRoot + "/compare/" + branchBase + "..." + branchHead,
    text: JSON.stringify({ repository, branch, base: branchBase, head: branchHead, status, ahead_by, behind_by,
      total_commits, attribution, commits: commitSample, files: fileSample, filesReturned: Array.isArray(files) && !metadataOnly ? files.length : undefined,
      ...(metadataOnly ? { fileDetailsUnavailable: "GitHub comparison exceeded connector response size" } : {}) }) };
}

export function branchAuthorLine(evidence: string | undefined): string {
  let attribution: Row;
  try {
    attribution = row(row(JSON.parse(evidence ?? "{}")).attribution);
  } catch {
    return "提交作者无法核实（核实范围未知）";
  }
  const { total, verified, merges, unknownTypes, logins } = attribution;
  if (!count(total) || !count(verified) || verified > total || !Array.isArray(logins) ||
      logins.length > verified || !logins.every(login) || Boolean(verified) !== Boolean(logins.length)) {
    return "提交作者无法核实（核实范围未知）";
  }
  if (!total) return count(merges) && merges > 0 ? "提交作者不适用（仅有合并提交）" : "提交作者不适用（无新增提交）";
  const unit = !count(merges) ? "条" : count(unknownTypes) && unknownTypes > 0 ? "条提交（含类型未核实）" : "条改动";
  if (!verified) return `提交作者无法核实（0/${total} ${unit}）`;
  const scope = verified === total ? `已核实 ${verified}/${total} ${unit}` : `仅核实 ${verified}/${total} ${unit}，其余无法核实`;
  const names = logins.join("、");
  return `提交作者（${scope}） ${names}`;
}
