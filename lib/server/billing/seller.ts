import "server-only";
// Who is selling. A real name, address and a way to reach them must be on the
// site before anyone can pay; until all are filled in, payments stay closed.
export type Seller = { name: string; email: string; address: string; phone: string; gstin: string };
export function seller(): Seller | null {
  const v = (k: string) => process.env[k]?.trim() ?? "", s = { name: v("SELLER_NAME"), email: v("SELLER_EMAIL"), address: v("SELLER_ADDRESS"), phone: v("SELLER_PHONE"), gstin: v("SELLER_GSTIN") };
  return s.name && s.email && s.address && s.phone ? s : null;
}
