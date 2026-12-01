import type { ActionType } from '@lifi/perps-types'

export const rejectedFailedErrorText = (
  action: ActionType,
  providerKey: string,
  code: number | undefined,
  httpStatus: number,
  venueMessage: string | undefined
): string =>
  `${providerKey} ${action} rejected (code ${code ?? httpStatus})${venueMessage ? `: ${venueMessage}` : ''}`
