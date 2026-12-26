// Catalogue drafts (staff): ISBN in, a draft out; file it into editions and copies, or set it aside.
import { createHash } from "node:crypto";
import { createRoute, z } from "@hono/zod-openapi";
import {
  createDraft,
  DomainError,
  discardDraft,
  exportMarc,
  fileDraft,
  importMarc,
  listDrafts,
  MARC_MAX_BYTES,
  requireStaff,
} from "@kosha/core";
import type { App } from "../context";
import {
  guardWrite,
  idempotent,
  rateLimit,
  requireActor,
  toJson,
} from "../guards";
import {
  AgeBandSchema,
  IdempotencyHeader,
  problemResponses,
  Uuid,
} from "../schemas";

const security = [{ session: [] }];
const Any = z.record(z.string(), z.unknown());
const ok = (description: string, name: string) => ({
  description,
  content: { "application/json": { schema: Any.openapi(name) } },
});
const body = <T extends z.ZodType>(schema: T) => ({
  required: true,
  content: { "application/json": { schema } },
});
const writeProblems = problemResponses(400, 401, 403, 404, 409, 422, 429);

const Edits = z
  .object({
    title: z.string().max(300),
    subtitle: z.string().max(300).nullable(),
    authors: z.array(z.string().max(120)).max(6),
    publisher: z.string().max(160).nullable(),
    year: z.number().int().min(1400).max(2100).nullable(),
    pages: z.number().int().min(1).max(20000).nullable(),
    subjects: z.array(z.string().max(80)).max(8),
    callNumberClass: z.string().max(24).nullable(),
    callNumberCutter: z.string().max(12).nullable(),
    ageBand: AgeBandSchema.nullable(),
  })
  .partial();

export function registerDrafts(app: App) {
  app.openapi(
    createRoute({
      method: "get",
      path: "/catalog/drafts",
      tags: ["Catalogue"],
      summary: "Staff: drafts waiting to be filed",
      security,
      responses: {
        200: ok("Drafts", "DraftList"),
        ...problemResponses(401, 403),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await rateLimit(c, "read", actor.userId);
      return c.json(
        toJson({ items: await listDrafts(c.get("deps").db, actor) }) as never,
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/catalog/drafts",
      tags: ["Catalogue"],
      summary:
        "Staff: draft a catalogue record for an ISBN (Open Library, then the Library of Congress, else by hand)",
      security,
      request: {
        headers: IdempotencyHeader,
        body: body(z.object({ isbn: z.string().min(10).max(20) })),
      },
      responses: { 201: ok("Draft", "Draft"), ...writeProblems },
    }),
    async (c) => {
      const actor = requireActor(c);
      requireStaff(actor);
      const { isbn } = c.req.valid("json");
      await guardWrite(c, actor);
      return idempotent(
        c,
        actor,
        { required: false, body: { isbn } },
        async () => {
          const d = await createDraft(c.get("deps").db, actor, {
            isbn,
            lookup: c.get("deps").isbnLookup ?? (async () => null),
            now: c.get("deps").now(),
          });
          return { status: 201, body: toJson(d) };
        },
      );
    },
  );

  // The body is a file, not JSON, so it is read and checked here rather than by a schema.
  app.post("/catalog/drafts/marc", async (c) => {
    const actor = requireActor(c);
    requireStaff(actor);
    // Refuse a declared size before reading; importMarc checks the real one.
    if (Number(c.req.header("content-length") ?? 0) > MARC_MAX_BYTES)
      throw new DomainError(
        "validation_failed",
        "Choose a MARC file of up to 1 MB.",
      );
    await guardWrite(c, actor);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    return idempotent(
      c,
      actor,
      { required: false, body: { sha256 } },
      async () => ({
        status: 201,
        body: toJson(
          await importMarc(c.get("deps").db, actor, {
            bytes,
            now: c.get("deps").now(),
          }),
        ),
      }),
    );
  });

  app.get("/catalog/export.mrc", async (c) => {
    const actor = requireActor(c);
    requireStaff(actor);
    await rateLimit(c, "write", actor.userId);
    const { bytes } = await exportMarc(c.get("deps").db, actor);
    return c.body(bytes, 200, {
      "content-type": "application/marc",
      "content-disposition": 'attachment; filename="kosha-catalogue.mrc"',
    });
  });

  app.openapi(
    createRoute({
      method: "post",
      path: "/catalog/drafts/{id}/file",
      tags: ["Catalogue"],
      summary:
        "Staff: file a draft — creates the edition and its copies, with subjects under their Library of Congress headings where they have one",
      security,
      request: {
        params: z.object({ id: Uuid }),
        headers: IdempotencyHeader,
        body: body(
          z.object({
            fields: Edits.optional(),
            copies: z.number().int().min(1).max(20),
            shelf: z.string().min(1).max(16),
          }),
        ),
      },
      responses: { 200: ok("Filed", "FiledDraft"), ...writeProblems },
    }),
    async (c) => {
      const actor = requireActor(c);
      const { id } = c.req.valid("param");
      const input = c.req.valid("json");
      await guardWrite(c, actor);
      return idempotent(
        c,
        actor,
        { required: false, body: { id, ...input } },
        async () => {
          const f = await fileDraft(c.get("deps").db, actor, {
            draftId: id,
            ...(input.fields ? { fields: input.fields } : {}),
            copies: input.copies,
            shelf: input.shelf,
            subjectLookup: c.get("deps").subjectLookup,
            now: c.get("deps").now(),
          });
          return { status: 200, body: toJson(f) };
        },
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/catalog/drafts/{id}/discard",
      tags: ["Catalogue"],
      summary: "Staff: set a draft aside without filing it",
      security,
      request: { params: z.object({ id: Uuid }), headers: IdempotencyHeader },
      responses: { 200: ok("Discarded", "DiscardedDraft"), ...writeProblems },
    }),
    async (c) => {
      const actor = requireActor(c);
      const { id } = c.req.valid("param");
      await guardWrite(c, actor);
      return idempotent(
        c,
        actor,
        { required: false, body: { id } },
        async () => ({
          status: 200,
          body: toJson(await discardDraft(c.get("deps").db, actor, id)),
        }),
      );
    },
  );
}
