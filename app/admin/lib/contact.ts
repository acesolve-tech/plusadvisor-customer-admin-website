import {
  deleteContactAction,
  getSettingsAction,
  listContactAction,
  saveSettingsAction,
} from "../server/data-actions";
import { liveList } from "./live-list";
import { unwrap } from "./result";
import { Timestamp } from "./timestamp";

export const CONTACT_SUBMISSIONS_COLLECTION = "contact-submissions";
export const CONTACT_SETTINGS_DOC = "settings/contact";

export type ContactSettings = {
  notifyTo: string;
};

export const DEFAULT_CONTACT_SETTINGS: ContactSettings = {
  notifyTo: "info@plusadvisor.co.id",
};

export async function getContactSettings(): Promise<ContactSettings> {
  const data = unwrap(await getSettingsAction("contact"));
  return {
    notifyTo:
      typeof data?.notifyTo === "string" && data.notifyTo
        ? data.notifyTo
        : DEFAULT_CONTACT_SETTINGS.notifyTo,
  };
}

export async function saveContactSettings(
  patch: Partial<ContactSettings>,
): Promise<void> {
  unwrap(await saveSettingsAction("contact", patch));
}

export type ContactSubmissionInput = {
  firstName: string;
  lastName: string;
  /** Convenience: `${firstName} ${lastName}` — kept for display and CSV export. */
  name: string;
  email: string;
  phoneCountryCode: string;
  phoneNumber: string;
  /** Convenience: `${countryCode} ${number}` — kept for display and CSV export. */
  phone: string;
  contactMethod: string;
  residences: string;
  assets: string;
  message: string;
  readyForAdvisor: boolean;
  preferConversation: boolean;
  locale: string;
};

export type ContactSubmission = ContactSubmissionInput & {
  id: string;
  submittedAt: Timestamp | null;
};

export async function submitContactForm(
  input: ContactSubmissionInput,
): Promise<void> {
  const res = await fetch("/api/contact", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error ?? "Failed to submit form");
  }
}

const submissions = liveList(async () =>
  unwrap(await listContactAction()).map(({ id, data }) => {
    const d = data as Partial<Record<keyof ContactSubmissionInput, unknown>> & { submittedAt?: unknown };
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    return {
      id,
      firstName: str(d.firstName),
      lastName: str(d.lastName),
      name: str(d.name),
      email: str(d.email),
      phoneCountryCode: str(d.phoneCountryCode),
      phoneNumber: str(d.phoneNumber),
      phone: str(d.phone),
      contactMethod: str(d.contactMethod),
      residences: str(d.residences),
      assets: str(d.assets),
      message: str(d.message),
      readyForAdvisor: Boolean(d.readyForAdvisor),
      preferConversation: Boolean(d.preferConversation),
      locale: str(d.locale),
      submittedAt: Timestamp.fromIso(d.submittedAt),
    } satisfies ContactSubmission;
  }),
);

/** Newest first. Refreshes after changes made in this tab. */
export function subscribeToContactSubmissions(
  onChange: (rows: ContactSubmission[]) => void,
  onError: (err: Error) => void,
): () => void {
  return submissions.subscribe(onChange, onError);
}

export async function deleteContactSubmission(id: string): Promise<void> {
  unwrap(await deleteContactAction(id));
  void submissions.refresh();
}
