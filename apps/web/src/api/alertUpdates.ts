import type { RiskLevel } from '@cleartrail/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUser } from '../auth/AuthProvider';
import { api } from './client';

const CHECK_EVERY_MS = 3000;

/** An open alert that was raised or got new evidence. The highest position is the newest. */
export interface AlertUpdate {
  id: string;
  customerName: string;
  level: RiskLevel;
  ruleCodes: string[];
  reported: boolean;
  lastActivityAt: string;
  version: number;
  position: number;
  /** This person has not opened the alert since, and has not seen it in the list. */
  unseen: boolean;
  /** The alert itself is new to this person, not only its latest activity. */
  isNew: boolean;
}

interface AlertUpdates {
  unseen: number;
  /** Newest first. */
  items: AlertUpdate[];
}

const updatesQuery = (userId: string) => ({
  queryKey: ['alert-updates', userId],
  queryFn: () => api<AlertUpdates>('/alerts/updates'),
  retry: false, // The next check comes soon enough.
});

/** Asks for updates every few seconds while the window is visible. Used once, by the bell. */
export function useAlertUpdates() {
  return useQuery({
    ...updatesQuery(useUser().id),
    refetchInterval: CHECK_EVERY_MS,
    refetchOnWindowFocus: true,
  });
}

/** What the bell last heard about each alert, without asking again. */
export function useKnownAlertUpdates(): AlertUpdate[] {
  const { data } = useQuery({ ...updatesQuery(useUser().id), enabled: false });
  return data?.items ?? [];
}

/** Marks updates as seen up to a position. The list changes at once, before the server answers. */
export function useMarkAlertsSeen() {
  const client = useQueryClient();
  const { queryKey } = updatesQuery(useUser().id);
  return useMutation({
    mutationFn: (position: number) =>
      api<void>('/alerts/updates/seen', { method: 'POST', body: { position } }),
    onMutate: async (position) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData<AlertUpdates>(queryKey, (current) => {
        if (!current) return current;
        const items = current.items.map((item) =>
          item.position <= position ? { ...item, unseen: false, isNew: false } : item,
        );
        return { unseen: items.filter((item) => item.unseen).length, items };
      });
    },
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
}
