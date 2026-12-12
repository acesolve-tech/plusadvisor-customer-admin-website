"use server";

import { getPool } from "./db";

export async function incrementJournalView(id: string): Promise<void> {
  if (!id) return;
  try {
    await getPool().query("UPDATE journals SET views = views + 1 WHERE id = $1", [id]);
  } catch (err) {
    console.error("incrementJournalView failed", err);
  }
}
