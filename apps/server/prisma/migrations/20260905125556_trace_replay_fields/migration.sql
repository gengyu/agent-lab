-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Trace" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "turnId" TEXT NOT NULL,
    "idx" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL DEFAULT 0,
    "type" TEXT NOT NULL,
    "content" TEXT,
    "toolName" TEXT,
    "toolArgs" TEXT,
    "toolResult" TEXT,
    "latencyMs" INTEGER,
    "toolCallId" TEXT,
    "rawToolCalls" TEXT,
    "meta" TEXT,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Trace_turnId_fkey" FOREIGN KEY ("turnId") REFERENCES "Turn" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Trace" ("content", "id", "idx", "latencyMs", "timestamp", "toolArgs", "toolName", "toolResult", "turnId", "type") SELECT "content", "id", "idx", "latencyMs", "timestamp", "toolArgs", "toolName", "toolResult", "turnId", "type" FROM "Trace";
-- 回填：旧行按 (idx, timestamp, id) 排出 turn 内单调 seq，回放排序才可靠
UPDATE "new_Trace" SET "seq" = "sub"."rn" FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "turnId" ORDER BY "idx" ASC, "timestamp" ASC, "id" ASC) - 1 AS "rn"
  FROM "new_Trace"
) AS "sub" WHERE "new_Trace"."id" = "sub"."id";
DROP TABLE "Trace";
ALTER TABLE "new_Trace" RENAME TO "Trace";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
