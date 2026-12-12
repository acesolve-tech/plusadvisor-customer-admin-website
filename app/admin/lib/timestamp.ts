// Small stand-in for Firestore's Timestamp, so admin pages keep using
// .toDate() / .toMillis(). The server sends dates as ISO strings.
export class Timestamp {
  private constructor(private readonly ms: number) {}

  static fromDate(date: Date): Timestamp {
    return new Timestamp(date.getTime());
  }

  static fromMillis(ms: number): Timestamp {
    return new Timestamp(ms);
  }

  /** null for a missing or unreadable date. */
  static fromIso(value: unknown): Timestamp | null {
    if (typeof value !== "string" || !value) return null;
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : new Timestamp(ms);
  }

  toDate(): Date {
    return new Date(this.ms);
  }

  toMillis(): number {
    return this.ms;
  }

  toIso(): string {
    return new Date(this.ms).toISOString();
  }
}

export const toIso = (ts: Timestamp | null | undefined): string | null => (ts ? ts.toIso() : null);
