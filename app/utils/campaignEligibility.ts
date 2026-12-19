const NEW_ACCOUNT_GRACE_MS = 7 * 24 * 60 * 60 * 1000

export const isNewCampaignAccount = (createdAt?: string) =>
  Boolean(createdAt && Date.now() - new Date(createdAt).getTime() < NEW_ACCOUNT_GRACE_MS)
