/**
 * LI.FI bridge keys that no deposit plan route may use: `polymerStandard`
 * settles in about 18 minutes, too slow for a perps deposit.
 *
 * @public
 */
export const DEPOSIT_DENIED_BRIDGES: readonly string[] = Object.freeze([
  'polymerStandard',
])

const DENIED_KEYS = new Set(
  DEPOSIT_DENIED_BRIDGES.map((key) => key.toLowerCase())
)

interface RouteStepTool {
  tool: string
  toolDetails?: { key?: string }
}

interface RouteWithSteps {
  steps: readonly (RouteStepTool & {
    includedSteps?: readonly RouteStepTool[]
  })[]
}

const isDenied = (key: string | undefined): boolean =>
  key !== undefined && DENIED_KEYS.has(key.toLowerCase())

/**
 * The bridge key of the first step or included step of `route` that is in
 * {@link DEPOSIT_DENIED_BRIDGES}, else `undefined`. It reads both `tool` and
 * `toolDetails.key`, with no case difference.
 */
export function findDeniedBridge(route: RouteWithSteps): string | undefined {
  for (const step of route.steps) {
    for (const candidate of [step, ...(step.includedSteps ?? [])]) {
      if (isDenied(candidate.tool)) {
        return candidate.tool
      }
      if (isDenied(candidate.toolDetails?.key)) {
        return candidate.toolDetails?.key
      }
    }
  }
  return undefined
}
