-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ModelRegistry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "encryptedApiKey" TEXT,
    "iv" TEXT,
    "tag" TEXT,
    "temperature" REAL NOT NULL DEFAULT 0.7,
    "maxTokens" INTEGER NOT NULL DEFAULT 4096,
    "thinkingMode" BOOLEAN NOT NULL DEFAULT false,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_ModelRegistry" ("baseUrl", "createdAt", "encryptedApiKey", "id", "isDefault", "iv", "maxTokens", "model", "name", "provider", "tag", "temperature", "updatedAt") SELECT "baseUrl", "createdAt", "encryptedApiKey", "id", "isDefault", "iv", "maxTokens", "model", "name", "provider", "tag", "temperature", "updatedAt" FROM "ModelRegistry";
DROP TABLE "ModelRegistry";
ALTER TABLE "new_ModelRegistry" RENAME TO "ModelRegistry";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
