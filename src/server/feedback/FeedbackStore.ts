import "server-only";

import { query, transaction } from "@/server/database/Postgres";
import type { FeedbackCategory, FeedbackFields, FeedbackPriority, FeedbackStatus } from "@/features/feedback/contracts";

export type FeedbackScope = { ownerId: string; admin: boolean };
type ReportRow = {
  id: string; category: FeedbackCategory; title: string; status: FeedbackStatus; priority: FeedbackPriority;
  duplicate_of: string | null; revision: number; created_at: Date; updated_at: Date; payload: FeedbackFields;
};
type EventRow = {
  created_at: Date; status: FeedbackStatus; previous_status: FeedbackStatus; priority: FeedbackPriority;
  reply: string; private_note: string; duplicate_of: string | null; actor_id: string | null;
};

function summary(row: ReportRow, admin: boolean) {
  return {
    id: row.id, category: row.category, title: row.title, status: row.status, revision: row.revision,
    createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(),
    ...(admin ? { priority: row.priority, duplicateOf: row.duplicate_of } : { canWithdraw: row.status === "received" }),
  };
}

export const FeedbackStore = {
  async list(scope: FeedbackScope, filters: { category: string; status: string; search: string; offset: number }) {
    const owner = scope.admin ? null : scope.ownerId;
    const items = await query<ReportRow>(
      `SELECT id, category, title, status, priority, duplicate_of, revision, created_at, updated_at FROM feedback_reports
       WHERE ($1::text IS NULL OR owner_id = $1) AND ($2 = '' OR category = $2) AND ($3 = '' OR status = $3)
         AND ($4 = '' OR strpos(lower(title), lower($4)) > 0)
       ORDER BY created_at DESC, id DESC LIMIT 26 OFFSET $5`,
      [owner, filters.category, filters.status, filters.search, filters.offset],
    );
    const counts = scope.admin ? (await query<{ category: FeedbackCategory; status: FeedbackStatus; count: number }>(
      "SELECT category, status, COUNT(*)::int AS count FROM feedback_reports GROUP BY category, status",
    )).rows : [];
    return { reports: items.rows.slice(0, 25).map((row) => summary(row, scope.admin)), hasMore: items.rows.length > 25, counts };
  },

  async detail(scope: FeedbackScope, id: string) {
    const report = (await query<ReportRow>("SELECT * FROM feedback_reports WHERE id = $1 AND ($2::text IS NULL OR owner_id = $2)", [id, scope.admin ? null : scope.ownerId])).rows[0];
    if (!report) return null;
    const events = await query<EventRow>(
      `SELECT created_at, status, previous_status, priority, reply, private_note, duplicate_of, actor_id FROM feedback_report_events
       WHERE report_id = $1 AND ($2::bool OR previous_status <> status OR reply <> '') ORDER BY id DESC`,
      [id, scope.admin],
    );
    return {
      ...summary(report, scope.admin), payload: report.payload,
      events: events.rows.map((row) => ({
        createdAt: row.created_at.toISOString(), status: row.status, reply: row.reply,
        ...(scope.admin ? { privateNote: row.private_note, actorId: row.actor_id, duplicateOf: row.duplicate_of, previousStatus: row.previous_status, priority: row.priority } : {}),
      })),
    };
  },

  async create(owner: string, id: string, category: FeedbackCategory, title: string, payload: FeedbackFields) {
    const values = [id, owner, category, title, JSON.stringify(payload)];
    const inserted = (await query<ReportRow>(
      "INSERT INTO feedback_reports (id, owner_id, category, title, payload) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING RETURNING *", values,
    )).rows[0];
    if (inserted) return { created: true, report: summary(inserted, false) };
    const prior = (await query<ReportRow>(
      "SELECT * FROM feedback_reports WHERE id = $1 AND owner_id = $2 AND category = $3 AND title = $4 AND payload = $5::jsonb", values,
    )).rows[0];
    return prior ? { created: false, report: summary(prior, false) } : null;
  },

  async withdraw(owner: string, id: string) {
    const result = await query("DELETE FROM feedback_reports WHERE id = $1 AND owner_id = $2 AND status = 'received' RETURNING id", [id, owner]);
    return Boolean(result.rowCount);
  },

  async update(actorId: string, id: string, update: {
    revision: number; status: FeedbackStatus; priority: FeedbackPriority; duplicateOf: string | null; reply: string; privateNote: string;
  }) {
    return transaction(async (client) => {
      const current = (await client.query<ReportRow>("SELECT * FROM feedback_reports WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!current) return "missing";
      if (current.revision !== update.revision) return "conflict";
      if (update.duplicateOf) {
        const target = await client.query("SELECT id FROM feedback_reports WHERE id = $1", [update.duplicateOf]);
        if (!target.rowCount || id === update.duplicateOf) return "invalid";
      }
      if (current.status === update.status && current.priority === update.priority && current.duplicate_of === update.duplicateOf && !update.reply && !update.privateNote) return "unchanged";
      await client.query(
        `UPDATE feedback_reports SET status = $2, priority = $3, duplicate_of = $4, revision = revision + 1, updated_at = NOW() WHERE id = $1`,
        [id, update.status, update.priority, update.duplicateOf],
      );
      await client.query(
        `INSERT INTO feedback_report_events (report_id, actor_id, previous_status, status, priority, duplicate_of, reply, private_note)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, actorId, current.status, update.status, update.priority, update.duplicateOf, update.reply, update.privateNote],
      );
      return "updated";
    });
  },
};
