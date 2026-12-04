import type { ConnectorCall } from "../shared/outbound.ts";
import type { ProactiveMatter, ProactiveWatch } from "../shared/proactive-v2.ts";
import type { FollowupObservation } from "./followup-observations.ts";
import { z } from "zod";

const run = z.object({
  repository: z.string(), workflow: z.string(), sha: z.string(), status: z.string(), conclusion: z.string().nullable(),
  attempts: z.array(z.object({
    attempt: z.number(), jobs: z.array(z.object({
      id: z.number(), name: z.string(), status: z.string(), conclusion: z.string().nullable(),
    }))
  })),
});
function readRun(text: string) {
  try { return run.parse(JSON.parse(text)); } catch { return undefined; }
}
const failed = (conclusion: string | null) => ["failure", "timed_out", "cancelled", "startup_failure"].includes(conclusion ?? "");
export const githubRerun = (call: ConnectorCall) => /^GITHUB_(?:RE_?RUN|RERUN)_/.test(call.slug);

/** Confirm the target of a known follow-up again at connector dispatch, after an approval may have waited. */
export async function checkFollowupRerun(call: ConnectorCall, matters: ProactiveMatter[],
  poll: (watch: ProactiveWatch, sha: string) => Promise<FollowupObservation[]>): Promise<string | undefined> {
  if (!githubRerun(call) || !matters.some(m => m.evidence.some(e => e.source === "github"))) return;
  const args = z.object({
    owner: z.string(), repo: z.string(), run_id: z.coerce.number().int().positive().optional(),
    job_id: z.coerce.number().int().positive().optional()
  }).safeParse(call.arguments);
  if (!args.success) return "Cannot verify the GitHub rerun target. Supply the owner, repository and run or job ID.";
  const { owner, repo, run_id, job_id } = args.data;
  for (const matter of matters) {
    for (const evidence of [...matter.evidence].reverse()) {
      if (evidence.source !== "github" || !evidence.url) continue;
      const match = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)$/i.exec(evidence.url);
      if (!match || match[1]!.toLowerCase() !== (owner + "/" + repo).toLowerCase() || (run_id && run_id !== Number(match[2]))) continue;
      const prior = readRun(evidence.text);
      if (!prior || !prior.attempts.length) {
        if (run_id) return "The original workflow evidence is incomplete. Refresh its state before rerunning.";
        continue;
      }
      const attempt = prior.attempts.reduce((a, b) => a.attempt > b.attempt ? a : b);
      if (job_id && !prior.attempts.some(a => a.jobs.some(job => job.id === job_id))) continue;
      if (job_id && !attempt.jobs.some(job => job.id === job_id)) return "This job belongs to an earlier workflow attempt.";
      if ((!run_id && !job_id) || matter.status !== "active") return "This follow-up no longer has an active, exact rerun target.";
      const watch = evidence.requires?.find(w => w.source === "github" && w.repository?.toLowerCase() === prior.repository.toLowerCase());
      if (!watch?.account || call.account !== watch.account) return "Use the same explicitly selected GitHub account as the follow-up.";
      const rows = await poll(watch, prior.sha);
      const current = rows.find(row => row.url === evidence.url && row.account === watch.account);
      const status = current && readRun(current.text);
      if (!status || status.sha !== prior.sha || status.workflow !== prior.workflow) return "Current GitHub state could not confirm the original target.";
      const latest = status.attempts.reduce<typeof attempt | undefined>((a, b) => !a || a.attempt < b.attempt ? b : a, undefined);
      const target = job_id ? latest?.jobs.find(job => job.id === job_id) : status;
      if (!job_id && latest?.jobs.some(job => job.conclusion === "success") && !call.slug.includes("FAILED_JOBS")) {
        return "This workflow includes successful jobs. Select the failed job by ID to preserve the scope of the follow-up.";
      }
      if (!latest || latest.attempt !== attempt.attempt || !target || target.status !== "completed" || !failed(target.conclusion)) {
        return "GitHub reports that the original run or job has changed or is no longer failed. Refresh the follow-up before taking action.";
      }
      if (rows.some(row => {
        const newer = row.object.match(/\/actions\/runs\/(\d+)$/);
        if (!newer || Number(newer[1]) <= Number(match[2]) || row.account !== watch.account) return false;
        const other = readRun(row.text);
        return other?.sha === prior.sha && other.workflow === prior.workflow;
      })) return "A newer workflow run already exists for this commit. Review its state before rerunning.";
      return;
    }
  }
}
