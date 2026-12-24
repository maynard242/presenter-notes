#!/usr/bin/env node
import pg from "pg";

// Migration: Add user_id to legacy notes and backfill with owner
// Run from repo root with DATABASE_URL set

const args = process.argv.slice(2);
const userId = args[0];

if (!userId || typeof userId !== "string" || !/^user_[A-Za-z0-9]+$/.test(userId)) {
  console.error("Usage: node migrate-legacy-notes.mjs <clerk-user-id>");
  console.error("Example: node migrate-legacy-notes.mjs user_2abc123");
  console.error("Clerk user id must look like user_ followed by letters or digits.");
  console.error("");
  console.error("Find your Clerk user ID:");
  console.error("  1. Sign into your app");
  console.error("  2. In the browser DevTools Console, run window.Clerk?.user?.id");
  console.error("  3. Or copy it from Clerk Dashboard, Users");
  process.exit(1);
}

if (!process.env.DATABASE_URL) {
  console.error("Set DATABASE_URL in the environment");
  process.exit(1);
}

const pool = new pg.Pool({ 
  connectionString: process.env.DATABASE_URL, 
  max: 1, 
  connectionTimeoutMillis: 10000
  // Neon's SSL cert is verified via the sslmode=require in the connection string
});

let client;

try {
  client = await pool.connect();
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout = '10s'");
  await client.query("SET LOCAL statement_timeout = '60s'");
  
  console.log("Starting migration...");
  console.log(`Owner: ${userId}`);
  
  // Check current schema
  const { rows: hasUserId } = await client.query(`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns 
      WHERE table_name = 'notes' AND column_name = 'user_id'
    ) AS has_user_id
  `);
  
  const schemaHasUserId = hasUserId[0].has_user_id;
  console.log(`Schema has user_id: ${schemaHasUserId}`);
  
  if (!schemaHasUserId) {
    console.log("Adding user_id column...");
    await client.query("ALTER TABLE notes ADD COLUMN user_id text");
  }
  
  // Count NULL user_ids
  const { rows: nullCount } = await client.query(
    "SELECT count(*)::int AS n FROM notes WHERE user_id IS NULL"
  );
  const nullUserIds = Number(nullCount[0].n);
  console.log(`Notes with NULL user_id: ${nullUserIds}`);
  
  if (nullUserIds > 0) {
    console.log(`Backfilling ${nullUserIds} notes with owner ${userId}...`);
    await client.query(
      "UPDATE notes SET user_id = $1 WHERE user_id IS NULL",
      [userId]
    );
  }
  
  // Enforce NOT NULL
  const { rows: canSetNotNull } = await client.query(`
    SELECT count(*)::int AS n FROM notes WHERE user_id IS NULL
  `);
  const remainingNulls = Number(canSetNotNull[0].n);
  
  if (remainingNulls === 0) {
    console.log("Setting user_id NOT NULL...");
    await client.query("ALTER TABLE notes ALTER COLUMN user_id SET NOT NULL");
  } else {
    console.warn(`Warning: ${remainingNulls} notes still have NULL user_id`);
  }
  
  // Create owner indexes
  console.log("Creating owner indexes...");
  await client.query(`
    CREATE INDEX IF NOT EXISTS notes_owner_list_idx
      ON notes (user_id, event_date DESC, created_at DESC, id DESC)
  `);
  
  await client.query(`
    CREATE INDEX IF NOT EXISTS notes_owner_updated_idx
      ON notes (user_id, updated_at DESC, id DESC)
  `);
  
  // Verify
  const { rows: totalCount } = await client.query(
    "SELECT count(*)::int AS n FROM notes"
  );
  const { rows: distinctOwners } = await client.query(
    "SELECT count(DISTINCT user_id)::int AS n FROM notes"
  );
  const { rows: ownerCount } = await client.query(
    "SELECT count(*)::int AS n FROM notes WHERE user_id = $1",
    [userId]
  );
  
  await client.query("COMMIT");
  
  console.log("");
  console.log("Migration completed successfully!");
  console.log(JSON.stringify({
    totalNotes: Number(totalCount[0].n),
    notesOwnedByYou: Number(ownerCount[0].n),
    distinctOwners: Number(distinctOwners[0].n),
    owner: userId,
  }, null, 2));
  
} catch (error) {
  if (client) await client.query("ROLLBACK").catch(() => {});
  console.error("");
  // Never emit pg connection strings, statements, parameters, or note data.
  console.error(`Migration failed${/^[0-9A-Z]{5}$/.test(error?.code ?? "") ? ` (${error.code})` : ""}`);
  process.exitCode = 1;
} finally {
  client?.release();
  await pool.end();
}
