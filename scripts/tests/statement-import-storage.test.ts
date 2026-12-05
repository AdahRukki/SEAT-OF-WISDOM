import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { drizzle } from "drizzle-orm/pglite";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getTableConfig, PgDialect } from "drizzle-orm/pg-core";
import { SQL } from "drizzle-orm";
import * as schema from "../../shared/schema";
import { creditDateKey, planStatementImport } from "../../server/statement-import-dedupe";
import { detectBankFormat, extractTextFromPDF, parseTransactions } from "../../server/pdf-parser";

const schoolId = "00000000-0000-4000-8000-000000000001";
const otherSchoolId = "00000000-0000-4000-8000-000000000002";
const adminId = "00000000-0000-4000-8000-000000000003";
const narration = "CIP CR/ OLUCHUKWU AMANDA JAMES/Transfer from OLUCHUKWU AMANDA JAMES";
const repeatNarration = "CIP CR/ REPEATED PARENT/Transfer from REPEATED PARENT";

async function createFixture() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  const dialect = new PgDialect();
  for (const table of [schema.bankStatements, schema.bankTransactions, schema.schoolBankAccounts]) {
    const config = getTableConfig(table);
    const columns = config.columns.map(column => {
      const defaultValue = column.default === undefined
        ? ""
        : ` DEFAULT ${column.default instanceof SQL
          ? dialect.sqlToQuery(column.default).sql
          : typeof column.default === "string"
            ? `'${column.default.replaceAll("'", "''")}'`
            : String(column.default)}`;
      return `"${column.name}" ${column.getSQLType()}${column.notNull ? " NOT NULL" : ""}${column.primary ? " PRIMARY KEY" : ""}${defaultValue}`;
    });
    await pg.exec(`CREATE TABLE "${config.name}" (${columns.join(",")})`);
  }
  await pg.exec("CREATE UNIQUE INDEX bank_transactions_fingerprint_unique ON bank_transactions(fingerprint)");

  const db = drizzle(pg);
  const source = fs.readFileSync(new URL("../../server/storage.ts", import.meta.url), "utf8");
  const ast = ts.createSourceFile("storage.ts", source, ts.ScriptTarget.Latest, true);
  const storageClass = ast.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === "DatabaseStorage");
  assert.ok(storageClass);
  const method = storageClass.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(ast) === "importStatementWithoutDuplicates");
  assert.ok(method);
  const emitted = ts.transpileModule(`class Storage { ${method.getText(ast)} }`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const Storage = new Function(
    "db", "bankTransactions", "bankStatements", "schoolBankAccounts",
    "eq", "isNull", "and", "sql", "planStatementImport", "creditDateKey",
    `${emitted}; return Storage;`,
  )(
    db, schema.bankTransactions, schema.bankStatements, schema.schoolBankAccounts,
    eq, isNull, and, sql, planStatementImport, creditDateKey,
  ) as new () => {
    importStatementWithoutDuplicates(data: {
      fileName: string; fileType: string; bankFormat?: string;
      uploadedBy: string; schoolId?: string; transactions: Array<{
        date: string; credit: number; rawDescription: string; fingerprint: string;
      }>;
    }): Promise<{
      statement: { totalTransactions: number | null; newTransactions: number | null; duplicatesSkipped: number | null };
      summary: { totalTransactions: number; newTransactions: number; duplicatesSkipped: number };
      skipped: Array<{ existingTransactionId: string; reason: string }>;
    }>;
  };
  const storage = new Storage();

  async function seedCredit(input: {
    id: string; school: string; amount: string; description: string; fingerprint: string;
    source: string; bankFormat?: string; emailFrom?: string; date?: string; status?: string;
  }) {
    let statementId: string | null = null;
    if (input.source === "statement") {
      const [statement] = await db.insert(schema.bankStatements).values({
        fileName: `existing-${input.id}.pdf`, fileType: "pdf", bankFormat: input.bankFormat,
        uploadedBy: adminId, schoolId: input.school,
      }).returning();
      statementId = statement.id;
    }
    await db.insert(schema.bankTransactions).values({
      id: input.id,
      statementId,
      schoolId: input.school,
      transactionDate: new Date(`${input.date ?? "2026-11-19"}T00:00:00.000Z`),
      amount: input.amount,
      transactionType: "credit",
      rawDescription: input.description,
      fingerprint: input.fingerprint,
      source: input.source,
      emailFrom: input.emailFrom,
      status: input.status ?? "unmatched",
    });
  }

  return { pg, db, storage, seedCredit };
}

test("statement storage import atomically skips only one-to-one, same-bank same-school credits", async () => {
  const { pg, db, storage, seedCredit } = await createFixture();
  try {
    await seedCredit({
      id: "00000000-0000-4000-8000-000000000011", school: schoolId,
      amount: "9500.00", description: narration, fingerprint: "email-fingerprint",
      source: "email", emailFrom: "transaction-alert@zenithbank.com", status: "confirmed",
    });
    await seedCredit({
      id: "00000000-0000-4000-8000-000000000012", school: schoolId,
      amount: "1200.00", description: repeatNarration, fingerprint: "older-statement-fingerprint",
      source: "statement", bankFormat: "zenith",
    });
    await seedCredit({
      id: "00000000-0000-4000-8000-000000000013", school: schoolId,
      amount: "2000.00", description: "CIP CR/ ACCESS PARENT/Transfer from ACCESS PARENT",
      fingerprint: "access-fingerprint", source: "email", emailFrom: "alerts@accessbankplc.com",
    });
    await seedCredit({
      id: "00000000-0000-4000-8000-000000000014", school: otherSchoolId,
      amount: "3000.00", description: "CIP CR/ OTHER SCHOOL/Transfer from OTHER SCHOOL",
      fingerprint: "other-school-fingerprint", source: "email", emailFrom: "transaction-alert@zenithbank.com",
    });

    const incoming = [
      { date: "19/11/2026", credit: 9500, rawDescription: narration, fingerprint: "incoming-email-match" },
      { date: "19/11/2026", credit: 9500, rawDescription: "CIP CR/ AMANDA OTHER/Transfer from AMANDA OTHER", fingerprint: "same-day-different-narration" },
      { date: "19/11/2026", credit: 1200, rawDescription: repeatNarration, fingerprint: "repeat-a" },
      { date: "19/11/2026", credit: 1200, rawDescription: repeatNarration, fingerprint: "repeat-b" },
      { date: "19/11/2026", credit: 2000, rawDescription: "CIP CR/ ACCESS PARENT/Transfer from ACCESS PARENT", fingerprint: "different-bank" },
      { date: "19/11/2026", credit: 3000, rawDescription: "CIP CR/ OTHER SCHOOL/Transfer from OTHER SCHOOL", fingerprint: "different-school" },
    ];

    const result = await storage.importStatementWithoutDuplicates({
      fileName: "sample-statement.pdf", fileType: "pdf", bankFormat: "zenith",
      uploadedBy: adminId, schoolId, transactions: incoming,
    });

    assert.deepEqual(result.summary, {
      totalTransactions: 6, newTransactions: 4, duplicatesSkipped: 2, possibleDuplicatesFlagged: 0,
    });
    assert.equal(result.statement.totalTransactions, 6);
    assert.equal(result.statement.newTransactions, 4);
    assert.equal(result.statement.duplicatesSkipped, 2);
    assert.deepEqual(result.skipped.map(row => row.existingTransactionId), [
      "00000000-0000-4000-8000-000000000011",
      "00000000-0000-4000-8000-000000000012",
    ]);

    const stored = await db.select().from(schema.bankTransactions);
    assert.equal(stored.length, 8);
    const originalEmail = stored.find(row => row.id === "00000000-0000-4000-8000-000000000011");
    assert.equal(originalEmail?.status, "confirmed");
    assert.equal(originalEmail?.fingerprint, "email-fingerprint");

    const replay = await storage.importStatementWithoutDuplicates({
      fileName: "sample-statement-again.pdf", fileType: "pdf", bankFormat: "zenith",
      uploadedBy: adminId, schoolId, transactions: incoming,
    });
    assert.equal(replay.summary.newTransactions, 0);
    assert.equal(replay.summary.duplicatesSkipped, 6);
    assert.equal((await db.select().from(schema.bankTransactions)).length, 8);
  } finally {
    await pg.close();
  }
});

test("invalid statement dates are rejected before creating an upload record", async () => {
  const { pg, db, storage } = await createFixture();
  try {
    await assert.rejects(storage.importStatementWithoutDuplicates({
      fileName: "invalid.pdf", fileType: "pdf", bankFormat: "zenith",
      uploadedBy: adminId, schoolId,
      transactions: [{ date: "not-a-date", credit: 900, rawDescription: narration, fingerprint: "bad-date" }],
    }), /invalid transaction date/);
    assert.equal((await db.select().from(schema.bankStatements)).length, 0);
  } finally {
    await pg.close();
  }
});

test("a real Zenith PDF parses and imports through storage while skipping an existing matching alert", async () => {
  const { pg, db, storage, seedCredit } = await createFixture();
  try {
    const fileName = "ZEN_20260426_20260427_385_AAAAA_209_1446692595_1777321293647_1777327116248.pdf";
    const buffer = fs.readFileSync(new URL(`../../attached_assets/${fileName}`, import.meta.url));
    const text = await extractTextFromPDF(buffer);
    const bankFormat = detectBankFormat(text);
    const transactions = parseTransactions(text);
    assert.equal(bankFormat, "zenith");
    assert.equal(transactions.length, 11);
    assert.equal(transactions.reduce((sum, row) => sum + row.credit, 0), 576500);

    const matched = transactions[0];
    await seedCredit({
      id: "00000000-0000-4000-8000-000000000021", school: schoolId,
      date: creditDateKey(matched.date), amount: matched.credit.toFixed(2),
      description: matched.rawDescription, fingerprint: "email-alert-fingerprint",
      source: "email", emailFrom: "transaction-alert@zenithbank.com", status: "confirmed",
    });

    const result = await storage.importStatementWithoutDuplicates({
      fileName, fileType: "pdf", bankFormat, uploadedBy: adminId, schoolId, transactions,
    });
    assert.equal(result.summary.totalTransactions, 11);
    assert.equal(result.summary.newTransactions, 10);
    assert.equal(result.summary.duplicatesSkipped, 1);
    assert.equal(result.skipped[0].existingTransactionId, "00000000-0000-4000-8000-000000000021");
    const imported = await db.select().from(schema.bankTransactions);
    assert.equal(imported.length, 11);
    assert.equal(imported.filter(row => row.statementId === result.statement.id).length, 10);
    assert.equal(imported.find(row => row.id === "00000000-0000-4000-8000-000000000021")?.status, "confirmed");
  } finally {
    await pg.close();
  }
});
