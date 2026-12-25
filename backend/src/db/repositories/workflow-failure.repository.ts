/**
 * Workflow Failure Data Access Repository.
 * Stores individual CI build/job failure records and sanitized log snippets.
 */

import { DatabaseExecutor, getDatabaseExecutor } from '../client.js';
import { CreateWorkflowFailureInput, WorkflowFailure } from '../types.js';

export class WorkflowFailureRepository {
  constructor(private executor?: DatabaseExecutor) {}

  private get db(): DatabaseExecutor {
    return this.executor || getDatabaseExecutor();
  }

  async findById(id: string): Promise<WorkflowFailure | null> {
    const res = await this.db.query<WorkflowFailure>(
      'SELECT * FROM workflow_failures WHERE id = $1 LIMIT 1',
      [id]
    );
    return res.rows[0] || null;
  }

  async findByJobId(githubJobId: number): Promise<WorkflowFailure | null> {
    const res = await this.db.query<WorkflowFailure>(
      'SELECT * FROM workflow_failures WHERE github_job_id = $1 LIMIT 1',
      [githubJobId]
    );
    return res.rows[0] || null;
  }

  async create(input: CreateWorkflowFailureInput): Promise<WorkflowFailure> {
    const sql = `
      INSERT INTO workflow_failures (
        repo_id,
        signature_id,
        github_run_id,
        github_job_id,
        github_run_attempt,
        workflow_name,
        job_name,
        failed_step_name,
        commit_sha,
        branch,
        pr_number,
        actor_login,
        exit_code,
        duration_ms,
        sanitized_log_snippet
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      ON CONFLICT (github_job_id)
      DO UPDATE SET
        signature_id = EXCLUDED.signature_id,
        github_run_attempt = EXCLUDED.github_run_attempt,
        exit_code = EXCLUDED.exit_code,
        duration_ms = EXCLUDED.duration_ms,
        sanitized_log_snippet = EXCLUDED.sanitized_log_snippet
      RETURNING *;
    `;

    const res = await this.db.query<WorkflowFailure>(sql, [
      input.repoId,
      input.signatureId || null,
      input.githubRunId,
      input.githubJobId,
      input.githubRunAttempt || 1,
      input.workflowName,
      input.jobName,
      input.failedStepName || null,
      input.commitSha,
      input.branch,
      input.prNumber || null,
      input.actorLogin || null,
      input.exitCode ?? null,
      input.durationMs ?? null,
      input.sanitizedLogSnippet,
    ]);

    return res.rows[0];
  }

  async findByCommitSha(repoId: string, commitSha: string): Promise<WorkflowFailure[]> {
    const res = await this.db.query<WorkflowFailure>(
      'SELECT * FROM workflow_failures WHERE repo_id = $1 AND commit_sha = $2 ORDER BY failed_at DESC',
      [repoId, commitSha]
    );
    return res.rows;
  }

  async listRecentByRepo(repoId: string, limit = 20): Promise<WorkflowFailure[]> {
    const res = await this.db.query<WorkflowFailure>(
      'SELECT * FROM workflow_failures WHERE repo_id = $1 ORDER BY failed_at DESC LIMIT $2',
      [repoId, limit]
    );
    return res.rows;
  }

  async findFailuresBySignatureId(signatureId: string, limit = 20): Promise<WorkflowFailure[]> {
    const res = await this.db.query<WorkflowFailure>(
      'SELECT * FROM workflow_failures WHERE signature_id = $1 ORDER BY failed_at DESC LIMIT $2',
      [signatureId, limit]
    );
    return res.rows;
  }

  /** Returns per-run failure observations inside a real caller-supplied window. */
  async findRecentFailuresBySignatureId(
    repoId: string,
    signatureId: string,
    since: Date,
    limit = 100
  ): Promise<WorkflowFailure[]> {
    const res = await this.db.query<WorkflowFailure>(
      `SELECT * FROM workflow_failures
       WHERE repo_id = $1 AND signature_id = $2 AND failed_at >= $3
       ORDER BY failed_at DESC LIMIT $4`,
      [repoId, signatureId, since.toISOString(), Math.max(1, Math.min(limit, 500))]
    );
    return res.rows;
  }

  async listByRepoId(repoId: string, limit = 20, offset = 0): Promise<WorkflowFailure[]> {
    const safeLimit = Math.max(1, Math.min(limit, 200));
    const safeOffset = Math.max(0, offset);
    const res = await this.db.query<WorkflowFailure>(
      'SELECT * FROM workflow_failures WHERE repo_id = $1 ORDER BY failed_at DESC LIMIT $2 OFFSET $3',
      [repoId, safeLimit, safeOffset]
    );
    return res.rows;
  }

  async countByRepoId(repoId: string): Promise<number> {
    const res = await this.db.query<{ total: string }>(
      'SELECT COUNT(*)::text AS total FROM workflow_failures WHERE repo_id = $1',
      [repoId]
    );
    return Number(res.rows[0]?.total || 0);
  }

  async listByWorkspaceId(
    workspaceId: string,
    limit = 100,
    offset = 0
  ): Promise<Array<WorkflowFailure & { repo_full_name: string }>> {
    const safeLimit = Math.max(1, Math.min(limit, 200));
    const safeOffset = Math.max(0, offset);
    const res = await this.db.query<WorkflowFailure & { repo_full_name: string }>(
      `SELECT wf.*, r.full_name AS repo_full_name
       FROM workflow_failures wf
       JOIN repositories r ON wf.repo_id = r.id
       LEFT JOIN organizations o ON r.org_id = o.id
       WHERE COALESCE(r.workspace_id, o.workspace_id) = $1
       ORDER BY wf.failed_at DESC
       LIMIT $2 OFFSET $3`,
      [workspaceId, safeLimit, safeOffset]
    );
    return res.rows;
  }

  async countByWorkspaceId(workspaceId: string): Promise<number> {
    const res = await this.db.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM workflow_failures wf
       JOIN repositories r ON wf.repo_id = r.id
       LEFT JOIN organizations o ON r.org_id = o.id
       WHERE COALESCE(r.workspace_id, o.workspace_id) = $1`,
      [workspaceId]
    );
    return Number(res.rows[0]?.total || 0);
  }
}
