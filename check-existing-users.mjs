#!/usr/bin/env node
import pg from "pg";

// List existing user IDs in the notes table

if (!process.env.DATABASE_URL) {
  console.error("Set DATABASE_URL in the environment");
  process.exit(1);
}

const pool = new pg.Pool({ 
  connectionString: process.env.DATABASE_URL, 
  max: 1, 
  connectionTimeoutMillis: 10000
});

let client;

try {
  client = await pool.connect();
  
  // Check if user_id column exists
  const { rows: hasUserId } = await client.query(`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns 
      WHERE table_name = 'notes' AND column_name = 'user_id'
    ) AS has_user_id
  `);
  
  if (!hasUserId[0].has_user_id) {
    console.log("The notes table does not have a user_id column yet.");
    console.log("All notes are currently unowned (legacy schema).");
    console.log("");
    console.log("To migrate, you need your Clerk user ID:");
    console.log("  1. Go to https://dashboard.clerk.com");
    console.log("  2. Select your application");
    console.log("  3. Click Users");
    console.log("  4. Copy the User ID (starts with 'user_')");
    process.exit(0);
  }
  
  // List distinct user IDs
  const { rows: users } = await client.query(`
    SELECT user_id, count(*)::int AS note_count
    FROM notes
    WHERE user_id IS NOT NULL
    GROUP BY user_id
    ORDER BY note_count DESC
  `);
  
  const { rows: nullCount } = await client.query(
    "SELECT count(*)::int AS n FROM notes WHERE user_id IS NULL"
  );
  
  const { rows: total } = await client.query(
    "SELECT count(*)::int AS n FROM notes"
  );
  
  console.log(`Total notes: ${Number(total[0].n)}`);
  console.log(`Notes with NULL user_id: ${Number(nullCount[0].n)}`);
  console.log("");
  
  if (users.length === 0) {
    console.log("No notes have been assigned to a user yet.");
  } else {
    console.log("Existing owners:");
    users.forEach(u => {
      console.log(`  ${u.user_id}: ${u.note_count} notes`);
    });
  }
  
} catch (error) {
  // Never emit connection strings, SQL, or note data.
  console.error(`Check failed${/^[0-9A-Z]{5}$/.test(error?.code ?? "") ? ` (${error.code})` : ""}`);
  process.exitCode = 1;
} finally {
  client?.release();
  await pool.end();
}
