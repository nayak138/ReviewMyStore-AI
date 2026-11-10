import {
  getGetManagedBusinessAccessQueryKey,
  useGetManagedBusinessAccess,
} from "@workspace/api-client-react";

/** True when the signed-in non-Super-Admin user was granted the managed-business workspace. */
export function useManagedBusinessNavAccess(enabled: boolean): boolean {
  const { data } = useGetManagedBusinessAccess({
    query: { enabled, queryKey: getGetManagedBusinessAccessQueryKey() },
  });
  return enabled && !!data?.canManageBusinesses;
}
