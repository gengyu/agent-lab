-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Turn" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conversationId" TEXT NOT NULL,
    "idx" INTEGER NOT NULL,
    "userInput" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "superseded" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "Turn_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Turn" ("conversationId", "createdAt", "id", "idx", "userInput") SELECT "conversationId", "createdAt", "id", "idx", "userInput" FROM "Turn";
DROP TABLE "Turn";
ALTER TABLE "new_Turn" RENAME TO "Turn";
CREATE INDEX "Turn_conversationId_idx_idx" ON "Turn"("conversationId", "idx");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
