/**
 * LI.FI bridge keys that no deposit plan route may use: `polymerStandard`
 * settles in about 18 minutes, too slow for a perps deposit.
 *
 * @public
 */
export const DEPOSIT_DENIED_BRIDGES: readonly string[] = ['polymerStandard']
