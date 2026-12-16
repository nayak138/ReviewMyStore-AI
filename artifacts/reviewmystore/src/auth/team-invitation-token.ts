const TEAM_INVITATION_TOKEN_STORAGE_KEY =
  "reviewmystore.teamInvitationToken";

type TeamInvitationTokenStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

export function storeTeamInvitationToken(
  token: string,
  storage: TeamInvitationTokenStorage,
) {
  const trimmedToken = token.trim();
  if (trimmedToken) {
    storage.setItem(TEAM_INVITATION_TOKEN_STORAGE_KEY, trimmedToken);
  }
  return trimmedToken;
}

export function resolveTeamInvitationToken(
  search: string,
  storage: TeamInvitationTokenStorage,
): string {
  const token = new URLSearchParams(search).get("teamInvite")?.trim() ?? "";
  if (token) {
    return storeTeamInvitationToken(token, storage);
  }
  return storage.getItem(TEAM_INVITATION_TOKEN_STORAGE_KEY)?.trim() ?? "";
}

export function clearTeamInvitationToken(storage: TeamInvitationTokenStorage) {
  storage.removeItem(TEAM_INVITATION_TOKEN_STORAGE_KEY);
}

const CAFE_INVITATION_TOKEN_STORAGE_KEY =
  "reviewmystore.cafeInvitationToken";

export function resolveCafeInvitationToken(
  search: string,
  storage: TeamInvitationTokenStorage,
): string {
  const token = new URLSearchParams(search).get("cafe_invite")?.trim() ?? "";
  if (token) {
    storage.setItem(CAFE_INVITATION_TOKEN_STORAGE_KEY, token);
    return token;
  }
  return storage.getItem(CAFE_INVITATION_TOKEN_STORAGE_KEY)?.trim() ?? "";
}

export function clearCafeInvitationToken(storage: TeamInvitationTokenStorage) {
  storage.removeItem(CAFE_INVITATION_TOKEN_STORAGE_KEY);
}