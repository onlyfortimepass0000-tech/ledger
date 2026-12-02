// Cafe-wide constants shared by the counter UI and the API.

/** The cafe's day runs on Indian time: the serial number restarts at midnight IST. */
export const CAFE_TIMEZONE = "Asia/Kolkata";

/** Tables shown in the table picker (T-1 … T-N). Change this if the cafe has more or fewer. */
export const TABLE_COUNT = 8;

export function formatTable(n: number | null | undefined): string {
  return n ? `T-${n}` : "Counter";
}

/** Printed at the top of every invoice. Add address / phone / GSTIN lines here when the cafe has them. */
export const CAFE_NAME = "Baithak";
export const CAFE_HEADER_LINES: string[] = [];

/** Invoice number shown on the PDF, e.g. BTK-00012. */
export function formatInvoiceNo(billId: number): string {
  return `BTK-${String(billId).padStart(5, "0")}`;
}
