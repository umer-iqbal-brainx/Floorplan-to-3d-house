import { useEffect, useSyncExternalStore } from 'react';
import { type HaClient, type HaSnapshot, getHaClient } from './client';

/** Current HA connection and entities. Starts the shared client on first use. */
export function useHa(): HaSnapshot & { client: HaClient } {
  const client = getHaClient();
  const snapshot = useSyncExternalStore(client.subscribe, client.getSnapshot);
  useEffect(() => {
    void client.start();
  }, [client]);
  return { ...snapshot, client };
}
