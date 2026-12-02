import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AnalyticsPeriod, Bill, KitchenResponse } from "../../shared/types";
import {
  getAnalytics,
  getBillById,
  getBillForTable,
  getInventory,
  getKitchen,
  getMenu,
  getOrderMeta,
  getTables,
  postInventoryAdjust,
  postOrder,
  postServed,
  postSettle,
} from "./api";

export function useMenu() {
  return useQuery({ queryKey: ["menu"], queryFn: getMenu, staleTime: 5 * 60 * 1000 });
}

/** Always fresh when the screen opens or the window regains focus; no polling timer. */
export function useInventory() {
  return useQuery({
    queryKey: ["inventory"],
    queryFn: getInventory,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
}

/** Today's date label and the serial number the next entry will get. */
export function useOrderMeta() {
  return useQuery({
    queryKey: ["orderMeta"],
    queryFn: getOrderMeta,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
}

export function useAnalytics(period: AnalyticsPeriod) {
  return useQuery({ queryKey: ["analytics", period], queryFn: () => getAnalytics(period) });
}

export function useCreateOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: postOrder,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      queryClient.invalidateQueries({ queryKey: ["orderMeta"] });
      queryClient.invalidateQueries({ queryKey: ["tables"] });
      queryClient.invalidateQueries({ queryKey: ["bill"] });
    },
  });
}

export function useAdjustInventory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: postInventoryAdjust,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
    },
  });
}

/** Tables with a running bill, plus the latest paid bills. Fresh whenever the screen opens. */
export function useTables() {
  return useQuery({
    queryKey: ["tables"],
    queryFn: getTables,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
}

/** One table's open bill (null when the table is free). */
export function useBillForTable(table: number | null) {
  return useQuery({
    queryKey: ["bill", "table", table],
    queryFn: () => getBillForTable(table as number),
    enabled: table !== null,
    staleTime: 0,
    refetchOnMount: "always",
  });
}

export function useSettleBill() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: postSettle,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tables"] });
      queryClient.invalidateQueries({ queryKey: ["bill"] });
    },
  });
}

/** Builds the PDF for a bill we already have and downloads it. The PDF code loads on first use only. */
export async function downloadBillPdf(bill: Bill): Promise<void> {
  const { downloadInvoice } = await import("./invoice");
  await downloadInvoice(bill);
}

/** Fetches the latest version of a bill by id and downloads its PDF. */
export function useInvoiceDownload() {
  return useMutation({
    mutationFn: async (billId: number) => {
      const { bill } = await getBillById(billId);
      if (!bill) throw new Error("Bill not found");
      await downloadBillPdf(bill);
      return bill;
    },
  });
}

/** Downloads the PDF of a bill that is already on screen (no extra server call). */
export function useBillPdf() {
  return useMutation({ mutationFn: downloadBillPdf });
}

/**
 * Kitchen screen feed. Checks every few seconds while the tab is visible
 * (React Query pauses it when the tab is hidden) so new orders show up on their own.
 */
export const KITCHEN_POLL_MS = 5000;

export function useKitchen() {
  return useQuery({
    queryKey: ["kitchen"],
    queryFn: getKitchen,
    staleTime: 0,
    refetchInterval: KITCHEN_POLL_MS,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
}

export function useServeOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: postServed,
    // Flip the card immediately; the server answer (or a failure) settles it right after.
    onMutate: async ({ orderId, served }) => {
      await queryClient.cancelQueries({ queryKey: ["kitchen"] });
      const previous = queryClient.getQueryData<KitchenResponse>(["kitchen"]);
      if (previous) {
        const orders = previous.orders.map((o) =>
          o.orderId === orderId ? { ...o, servedAt: served ? new Date().toISOString() : null } : o,
        );
        queryClient.setQueryData<KitchenResponse>(["kitchen"], {
          orders,
          pendingCount: orders.filter((o) => o.servedAt === null).length,
        });
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(["kitchen"], ctx.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["kitchen"] }),
  });
}
