import { PerpsClient, PerpsError, PerpsErrorCode } from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import { lighterRhProvider } from '@lifi/perps-sdk-provider-lighter'
import { isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const settings = { provider: 'lighter-rh' } as const

const privateKey = process.env.PRIVATE_KEY
if (!privateKey || !isHex(privateKey)) {
  throw new Error('Set PRIVATE_KEY in .env.')
}
const { address } = privateKeyToAccount(privateKey)
const storage = new LocalJSONFileAdapter(
  new URL('.perps-storage.json', import.meta.url)
)
const perps = new PerpsClient({ providers: [lighterRhProvider({ storage })] })

// This example handles errors from a read.
// Check the returned results separately when you submit an action.
try {
  console.log(await perps.getOrders({ ...settings, address }))
} catch (error) {
  if (!(error instanceof PerpsError)) {
    throw error
  }

  switch (error.code) {
    case PerpsErrorCode.AccountNotFound:
      console.error(
        'Check the address. Lighter RH creates the account after it indexes the first deposit.'
      )
      break
    case PerpsErrorCode.SetupRequired:
      console.error(
        'Complete onboarding. Account reads need a registered Lighter RH API key.'
      )
      break
    case PerpsErrorCode.Unauthorized:
      console.error(
        'Lighter RH rejected the credential. Run onboarding again to register a new API key.'
      )
      break
    case PerpsErrorCode.RateLimitExceeded:
      console.error(
        'Wait for the Lighter request hold to end before you repeat the read.'
      )
      break
    default:
      console.error(`Perps error ${error.code}: ${error.message}`)
  }
  process.exitCode = 1
}
