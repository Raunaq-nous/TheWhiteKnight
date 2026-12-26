// Contact store — reads from in-memory cache, writes through to server.

import {
  getCache,
  wt_addContact,
  wt_updateContact,
  wt_deleteContact,
} from "./data-cache";
import type { Knows, Talk } from "./aim";
import { showToast } from "./toast";

export type ContactRole = "hiring_manager" | "referral_candidate" | "ceo" | "executive" | "recruiter" | "other";

export type Contact = {
  id: string;
  name: string;
  title?: string;
  company: string;
  companyId?: string;
  role: ContactRole;
  linkedinUrl?: string;
  email?: string;
  emailVerified?: boolean;
  phone?: string;
  location?: string;
  source: "exa" | "apollo" | "manual" | "rocketreach";
  notes?: string;
  tags: string[];
  createdAt: string;
  lastContactedAt?: string;
  /** What they can do for a search (lib/aim.ts). */
  knows?: Knows;
  /** Companies they said they can open a door to. */
  opens?: string[];
  introducedBy?: string;
  /** The next day to be in touch, YYYY-MM-DD. Without one a relation drifts. */
  nextTouch?: string;
  /** No more reminders for this person. */
  done?: boolean;
  talks?: Talk[];
  /** Whether they get the short note (lib/known.ts): only ever "yes" when they said so. */
  letter?: "asked" | "yes" | "no";
  /** The version of the list of companies they last saw. */
  sawList?: number;
  applicationSlugs: string[];
};

export function getContacts(): Contact[] {
  return getCache().contacts.sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
}

export function getContactsByCompany(company: string): Contact[] {
  const lower = company.toLowerCase();
  return getCache().contacts.filter(c =>
    c.company.toLowerCase().includes(lower) || lower.includes(c.company.toLowerCase())
  );
}

export function getContactsByApplication(slug: string): Contact[] {
  return getCache().contacts.filter(c => c.applicationSlugs.includes(slug));
}

export function searchContacts(query: string): Contact[] {
  if (!query) return getContacts();
  const q = query.toLowerCase();
  return getCache().contacts.filter(c =>
    c.name.toLowerCase().includes(q) ||
    c.company.toLowerCase().includes(q) ||
    (c.title?.toLowerCase().includes(q) ?? false) ||
    (c.email?.toLowerCase().includes(q) ?? false) ||
    c.tags.some(t => t.toLowerCase().includes(q))
  );
}

export function addContact(c: Omit<Contact, "id" | "createdAt" | "tags" | "applicationSlugs"> & { tags?: string[]; applicationSlugs?: string[] }): Promise<Contact> {
  return wt_addContact(c);
}

export async function updateContact(id: string, changes: Partial<Contact>): Promise<boolean> {
  try {
    await wt_updateContact(id, changes);
    return true;
  } catch (e: any) {
    console.error("[CareerOS] updateContact failed:", e);
    showToast(e?.message ?? "Failed to update contact", "error");
    return false;
  }
}

export async function deleteContact(id: string): Promise<boolean> {
  try {
    await wt_deleteContact(id);
    return true;
  } catch (e: any) {
    console.error("[CareerOS] deleteContact failed:", e);
    showToast(e?.message ?? "Failed to delete contact", "error");
    return false;
  }
}

export function markContacted(id: string): Promise<boolean> {
  return updateContact(id, { lastContactedAt: new Date().toISOString() });
}

export function attachContactToApplication(contactId: string, slug: string): Promise<boolean> {
  const c = getCache().contacts.find(x => x.id === contactId);
  if (!c || c.applicationSlugs.includes(slug)) return Promise.resolve(true);
  return updateContact(contactId, { applicationSlugs: [...c.applicationSlugs, slug] });
}
