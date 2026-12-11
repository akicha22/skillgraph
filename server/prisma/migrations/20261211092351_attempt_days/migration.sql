-- CreateTable
CREATE TABLE "AttemptDay" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "attemptId" TEXT NOT NULL,
    "dayNumber" INTEGER NOT NULL,
    "openedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" DATETIME,
    CONSTRAINT "AttemptDay_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "AssessmentAttempt" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "AttemptDay_attemptId_idx" ON "AttemptDay"("attemptId");

-- CreateIndex
CREATE UNIQUE INDEX "AttemptDay_attemptId_dayNumber_key" ON "AttemptDay"("attemptId", "dayNumber");
